import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { tx } from './db.js';
import { HttpError } from './errors.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PRESETS = JSON.parse(fs.readFileSync(path.join(__dirname, 'presets.json'), 'utf8'));

// 预置菜谱的 created_at 基准时间：r1 最大、r12 最小，使 ORDER BY created_at DESC 输出 r1..r12
const PRESET_BASE_MS = Date.parse('2024-01-01T00:00:00.000Z');
export const DEFAULT_MENU_IDS = ['r1', 'r5', 'r8'];

export function genId(prefix) {
  return `${prefix}_${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}`;
}

// ---------- 菜谱 ----------

function rowToRecipe(row) {
  let tags = [];
  try {
    const parsed = JSON.parse(row.tags || '[]');
    if (Array.isArray(parsed)) tags = parsed;
  } catch (e) {
    tags = [];
  }
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    time: row.time_min,
    difficulty: row.difficulty,
    tags,
    desc: row.description,
    image: row.image,
    isPreset: Boolean(row.is_preset),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function hydrateRecipes(db, rows) {
  if (rows.length === 0) return [];
  const ingRows = db
    .prepare('SELECT recipe_id, kind, name, amount FROM recipe_ingredients ORDER BY recipe_id, position, id')
    .all();
  const stepRows = db.prepare('SELECT recipe_id, content FROM recipe_steps ORDER BY recipe_id, position, id').all();

  const ingMap = new Map();
  for (const r of ingRows) {
    if (!ingMap.has(r.recipe_id)) ingMap.set(r.recipe_id, { ingredient: [], seasoning: [] });
    ingMap.get(r.recipe_id)[r.kind === 'seasoning' ? 'seasoning' : 'ingredient'].push({ name: r.name, amount: r.amount });
  }
  const stepMap = new Map();
  for (const r of stepRows) {
    if (!stepMap.has(r.recipe_id)) stepMap.set(r.recipe_id, []);
    stepMap.get(r.recipe_id).push(r.content);
  }

  return rows.map((row) => {
    const recipe = rowToRecipe(row);
    const ings = ingMap.get(row.id) || { ingredient: [], seasoning: [] };
    recipe.ingredients = ings.ingredient;
    recipe.seasonings = ings.seasoning;
    recipe.steps = stepMap.get(row.id) || [];
    return recipe;
  });
}

export function listRecipes(db) {
  const rows = db.prepare('SELECT * FROM recipes ORDER BY created_at DESC, id DESC').all();
  return hydrateRecipes(db, rows);
}

export function getRecipe(db, id) {
  const row = db.prepare('SELECT * FROM recipes WHERE id = ?').get(id);
  if (!row) return null;
  return hydrateRecipes(db, [row])[0];
}

function insertChildren(db, recipeId, recipe) {
  const insIng = db.prepare('INSERT INTO recipe_ingredients (recipe_id, kind, name, amount, position) VALUES (?, ?, ?, ?, ?)');
  recipe.ingredients.forEach((item, idx) => insIng.run(recipeId, 'ingredient', item.name, item.amount, idx));
  recipe.seasonings.forEach((item, idx) => insIng.run(recipeId, 'seasoning', item.name, item.amount, idx));
  const insStep = db.prepare('INSERT INTO recipe_steps (recipe_id, position, content) VALUES (?, ?, ?)');
  recipe.steps.forEach((content, idx) => insStep.run(recipeId, idx, content));
}

/** 插入一条已校验、图片已解析的菜谱（不开启事务，调用方负责） */
export function insertRecipeRow(db, recipe, { id, createdAt, isPreset = false }) {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO recipes (id, name, category, time_min, difficulty, tags, description, image, is_preset, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    recipe.name,
    recipe.category,
    recipe.time,
    recipe.difficulty,
    JSON.stringify(recipe.tags),
    recipe.desc,
    recipe.image,
    isPreset ? 1 : 0,
    createdAt,
    now
  );
  insertChildren(db, id, recipe);
  return id;
}

export function createRecipe(db, recipe) {
  return tx(db, () => {
    const id = genId('r');
    insertRecipeRow(db, recipe, { id, createdAt: new Date().toISOString() });
    return getRecipe(db, id);
  });
}

/** 更新菜谱，返回 { recipe, previousImage } */
export function updateRecipe(db, id, recipe) {
  return tx(db, () => {
    const existing = db.prepare('SELECT id, image FROM recipes WHERE id = ?').get(id);
    if (!existing) throw new HttpError(404, '菜谱不存在或已被删除');
    db.prepare(
      `UPDATE recipes SET name = ?, category = ?, time_min = ?, difficulty = ?, tags = ?, description = ?, image = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      recipe.name,
      recipe.category,
      recipe.time,
      recipe.difficulty,
      JSON.stringify(recipe.tags),
      recipe.desc,
      recipe.image,
      new Date().toISOString(),
      id
    );
    db.prepare('DELETE FROM recipe_ingredients WHERE recipe_id = ?').run(id);
    db.prepare('DELETE FROM recipe_steps WHERE recipe_id = ?').run(id);
    insertChildren(db, id, recipe);
    return { recipe: getRecipe(db, id), previousImage: existing.image };
  });
}

/** 删除菜谱，返回被删菜谱的 image（用于清理上传文件） */
export function deleteRecipe(db, id) {
  return tx(db, () => {
    const existing = db.prepare('SELECT id, image FROM recipes WHERE id = ?').get(id);
    if (!existing) throw new HttpError(404, '菜谱不存在或已被删除');
    db.prepare('DELETE FROM recipes WHERE id = ?').run(id); // 级联删除配料、步骤、今日菜单项
    return existing.image;
  });
}

// ---------- 初始化 / 预置菜谱 ----------

export function isSeeded(db) {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'seeded'").get();
  return Boolean(row && row.value === '1');
}

function seedPresetsInTx(db) {
  PRESETS.forEach((p, idx) => {
    const createdAt = new Date(PRESET_BASE_MS - idx * 1000).toISOString();
    insertRecipeRow(db, p, { id: p.id, createdAt, isPreset: true });
  });
}

/** 首次启动：写入 12 道预置菜谱 + 初始今日菜单 */
export function seedInitialData(db) {
  tx(db, () => {
    seedPresetsInTx(db);
    const insMenu = db.prepare('INSERT OR IGNORE INTO menu_items (recipe_id, added_at) VALUES (?, ?)');
    DEFAULT_MENU_IDS.forEach((rid, idx) => insMenu.run(rid, new Date(Date.now() + idx).toISOString()));
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('seeded', '1')").run();
  });
}

/** 恢复默认：清空全部菜谱与已买勾选，重新写入预置菜谱，并把今日菜单重置为初始 3 道 */
export function restorePresets(db) {
  tx(db, () => {
    db.prepare('DELETE FROM recipes').run();
    db.prepare('DELETE FROM shopping_checks').run();
    seedPresetsInTx(db);
    const insMenu = db.prepare('INSERT OR IGNORE INTO menu_items (recipe_id, added_at) VALUES (?, ?)');
    DEFAULT_MENU_IDS.forEach((rid, idx) => insMenu.run(rid, new Date(Date.now() + idx).toISOString()));
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('seeded', '1')").run();
  });
}

// ---------- 今日菜单 ----------

export function getMenuIds(db) {
  return db.prepare('SELECT recipe_id FROM menu_items ORDER BY added_at ASC, rowid ASC').all().map((r) => r.recipe_id);
}

export function addMenuIds(db, recipeIds) {
  tx(db, () => {
    const exists = db.prepare('SELECT 1 AS ok FROM recipes WHERE id = ?');
    const ins = db.prepare('INSERT OR IGNORE INTO menu_items (recipe_id, added_at) VALUES (?, ?)');
    const base = Date.now();
    recipeIds.forEach((rid, idx) => {
      if (!exists.get(rid)) throw new HttpError(404, `菜谱不存在：${rid}`);
      ins.run(rid, new Date(base + idx).toISOString());
    });
  });
  return getMenuIds(db);
}

export function removeMenuId(db, recipeId) {
  db.prepare('DELETE FROM menu_items WHERE recipe_id = ?').run(recipeId);
  return getMenuIds(db);
}

export function clearMenu(db) {
  db.prepare('DELETE FROM menu_items').run();
}

// ---------- 买菜清单 ----------

export function getBoughtMap(db) {
  const map = {};
  for (const row of db.prepare('SELECT item_key FROM shopping_checks').all()) map[row.item_key] = true;
  return map;
}

export function setCheck(db, key, bought) {
  if (bought) {
    db.prepare('INSERT OR REPLACE INTO shopping_checks (item_key, bought_at) VALUES (?, ?)').run(key, new Date().toISOString());
  } else {
    db.prepare('DELETE FROM shopping_checks WHERE item_key = ?').run(key);
  }
  return getBoughtMap(db);
}

export function clearChecks(db) {
  db.prepare('DELETE FROM shopping_checks').run();
  db.prepare('UPDATE manual_items SET bought = 0').run();
}

export function listManualItems(db) {
  return db
    .prepare('SELECT id, name, qty, bought FROM manual_items ORDER BY created_at DESC, rowid DESC')
    .all()
    .map((r) => ({ id: r.id, name: r.name, qty: r.qty, bought: Boolean(r.bought) }));
}

export function addManualItem(db, { name, qty }) {
  const id = genId('m');
  db.prepare('INSERT INTO manual_items (id, name, qty, bought, created_at) VALUES (?, ?, ?, 0, ?)').run(
    id,
    name,
    qty,
    new Date().toISOString()
  );
  return { id, name, qty, bought: false };
}

export function setManualItemBought(db, id, bought) {
  const res = db.prepare('UPDATE manual_items SET bought = ? WHERE id = ?').run(bought ? 1 : 0, id);
  if (res.changes === 0) throw new HttpError(404, '该临时物品不存在');
}

export function deleteManualItem(db, id) {
  const res = db.prepare('DELETE FROM manual_items WHERE id = ?').run(id);
  if (res.changes === 0) throw new HttpError(404, '该临时物品不存在');
}

export function clearManualItems(db) {
  db.prepare('DELETE FROM manual_items').run();
}

// ---------- 设置 ----------

export function getIncludeSeasonings(db) {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'include_seasonings'").get();
  return Boolean(row && row.value === '1');
}

export function setIncludeSeasonings(db, value) {
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('include_seasonings', ?)").run(value ? '1' : '0');
}

// ---------- 聚合状态 ----------

export function getBootstrap(db) {
  return {
    recipes: listRecipes(db),
    todayMenuIds: getMenuIds(db),
    boughtMap: getBoughtMap(db),
    manualItems: listManualItems(db),
    includeSeasonings: getIncludeSeasonings(db)
  };
}
