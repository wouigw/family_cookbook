import fs from 'node:fs';
import path from 'node:path';
import { tx } from './db.js';
import { HttpError } from './errors.js';
import { normalizeRecipe } from './validate.js';
import { deleteUploadIfOwned, imageToDataUrl, resolveRecipeImage, uploadsDir } from './images.js';
import {
  genId,
  getBootstrap,
  getBoughtMap,
  getIncludeSeasonings,
  getMenuIds,
  insertRecipeRow,
  listManualItems,
  listRecipes
} from './repo.js';

/** 导出完整备份：菜谱（图片内嵌为 data URL）+ 菜单 + 买菜清单 + 设置 */
export function exportBackup(db, { dataDir, publicDir }) {
  const recipes = listRecipes(db).map((r) => ({
    ...r,
    image: imageToDataUrl(dataDir, publicDir, r.image)
  }));
  return {
    app: 'family-cookbook',
    version: 2,
    exportedAt: new Date().toISOString(),
    recipes,
    todayMenuIds: getMenuIds(db),
    boughtMap: getBoughtMap(db),
    manualItems: listManualItems(db),
    includeSeasonings: getIncludeSeasonings(db)
  };
}

/**
 * 从备份恢复（整体覆盖）：先完成全部校验与图片落盘，再在单个事务里替换数据。
 * 兼容旧版（v1）浏览器端导出的 JSON：字段结构一致。
 */
export function importBackup(db, payload, { dataDir, publicDir }) {
  if (!payload || typeof payload !== 'object') throw new HttpError(400, '备份文件格式不正确');
  if (!Array.isArray(payload.recipes)) throw new HttpError(400, '备份文件缺少 recipes 菜谱数据');
  if (payload.recipes.length > 500) throw new HttpError(400, '备份中菜谱数量过多（上限 500 道）');

  // 1) 校验菜谱并规范化
  const prepared = [];
  const usedIds = new Set();
  payload.recipes.forEach((raw, idx) => {
    let recipe;
    try {
      recipe = normalizeRecipe(raw, { defaultNameLabel: `第 ${idx + 1} 道菜谱` });
    } catch (err) {
      throw new HttpError(400, `第 ${idx + 1} 道菜谱数据有误：${err.message}`);
    }
    const rawId = raw && typeof raw.id === 'string' ? raw.id.trim().slice(0, 64) : '';
    const id = rawId && !usedIds.has(rawId) ? rawId : genId('r');
    usedIds.add(id);
    prepared.push({ id, recipe, isPreset: Boolean(raw && raw.isPreset), index: idx });
  });

  // 2) 图片落盘（新写入的 uploads 文件记录下来，失败时回滚清理）
  const newFiles = new Set();
  const referencedFiles = new Set();
  const now = Date.now();
  try {
    for (const item of prepared) {
      const wasData = item.recipe.image.startsWith('data:');
      item.recipe.image = resolveRecipeImage(dataDir, item.recipe.image);
      if (wasData) newFiles.add(path.basename(item.recipe.image));
      if (item.recipe.image.startsWith('/uploads/')) referencedFiles.add(path.basename(item.recipe.image));
    }
  } catch (err) {
    for (const f of newFiles) deleteUploadIfOwned(dataDir, `/uploads/${f}`);
    throw err;
  }

  // 3) 规范化其它状态
  const manualItems = [];
  const rawManual = Array.isArray(payload.manualItems) ? payload.manualItems.slice(0, 300) : [];
  for (const m of rawManual) {
    if (!m || typeof m !== 'object') continue;
    const name = typeof m.name === 'string' ? m.name.trim().slice(0, 40) : '';
    if (!name) continue;
    const qty = typeof m.qty === 'string' ? m.qty.trim().slice(0, 20) : '';
    manualItems.push({
      id: typeof m.id === 'string' && m.id ? m.id.slice(0, 64) : genId('m'),
      name,
      qty,
      bought: Boolean(m.bought)
    });
  }

  const checkKeys = [];
  if (payload.boughtMap && typeof payload.boughtMap === 'object') {
    for (const [k, v] of Object.entries(payload.boughtMap)) {
      if (v && typeof k === 'string' && k.length <= 60 && (k.startsWith('ing:') || k.startsWith('sea:'))) checkKeys.push(k);
    }
  }

  const menuIds = [];
  if (Array.isArray(payload.todayMenuIds)) {
    for (const id of payload.todayMenuIds) {
      if (typeof id === 'string' && usedIds.has(id) && !menuIds.includes(id)) menuIds.push(id);
    }
  }

  const includeSeasonings = Boolean(payload.includeSeasonings);

  // 4) 单事务替换
  try {
    tx(db, () => {
      db.prepare('DELETE FROM recipes').run();
      db.prepare('DELETE FROM shopping_checks').run();
      db.prepare('DELETE FROM manual_items').run();

      prepared.forEach((item) => {
        // index 越小 created_at 越新，保证恢复后的展示顺序与备份一致
        const createdAt = new Date(now - item.index * 1000).toISOString();
        insertRecipeRow(db, item.recipe, { id: item.id, createdAt, isPreset: item.isPreset });
      });

      const insMenu = db.prepare('INSERT OR IGNORE INTO menu_items (recipe_id, added_at) VALUES (?, ?)');
      menuIds.forEach((rid, i) => insMenu.run(rid, new Date(now + i).toISOString()));

      const insCheck = db.prepare('INSERT OR IGNORE INTO shopping_checks (item_key, bought_at) VALUES (?, ?)');
      checkKeys.forEach((k) => insCheck.run(k, new Date(now).toISOString()));

      const insManual = db.prepare('INSERT INTO manual_items (id, name, qty, bought, created_at) VALUES (?, ?, ?, ?, ?)');
      manualItems.forEach((m, i) => insManual.run(m.id, m.name, m.qty, m.bought ? 1 : 0, new Date(now - i * 1000).toISOString()));

      db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('include_seasonings', ?)").run(includeSeasonings ? '1' : '0');
      db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('seeded', '1')").run();
    });
  } catch (err) {
    for (const f of newFiles) deleteUploadIfOwned(dataDir, `/uploads/${f}`);
    throw err;
  }

  // 5) 清理不再被引用的旧上传文件
  const dir = uploadsDir(dataDir);
  if (fs.existsSync(dir)) {
    for (const f of fs.readdirSync(dir)) {
      if (!referencedFiles.has(f)) {
        try {
          fs.unlinkSync(path.join(dir, f));
        } catch (e) {
          /* ignore */
        }
      }
    }
  }

  return getBootstrap(db);
}
