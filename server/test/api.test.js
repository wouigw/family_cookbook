import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 3199;
const BASE = `http://127.0.0.1:${PORT}`;

// 1x1 红色 PNG
const TINY_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cookbook-test-'));
let child;

async function api(method, urlPath, body) {
  const res = await fetch(BASE + urlPath, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch (e) {
    json = null;
  }
  return { status: res.status, json, text, headers: res.headers };
}

async function waitForServer() {
  for (let i = 0; i < 50; i++) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return;
    } catch (e) {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('服务启动超时');
}

test.before(async () => {
  child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'src/index.js'], {
    cwd: serverRoot,
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d));
  try {
    await waitForServer();
  } catch (e) {
    throw new Error(`服务启动失败: ${e.message}\n${stderr}`);
  }
});

test.after(async () => {
  if (child) {
    child.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 300));
  }
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('首次启动：12 道预置菜谱 + 默认菜单', async () => {
  const r = await api('GET', '/api/bootstrap');
  assert.equal(r.status, 200);
  assert.equal(r.json.recipes.length, 12);
  assert.equal(r.json.recipes[0].name, '可乐鸡翅');
  assert.equal(r.json.recipes[11].name, '番茄炒蛋');
  assert.deepEqual(r.json.todayMenuIds, ['r1', 'r5', 'r8']);
  assert.equal(r.json.recipes[0].image, '/images/presets/r1.jpg');
  assert.ok(r.json.recipes[0].ingredients.length > 0);
  assert.ok(r.json.recipes[0].steps.length > 0);
  assert.equal(r.json.recipes[0].time, 25);
});

test('预置图片可访问', async () => {
  const r = await fetch(`${BASE}/images/presets/r1.jpg`);
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /image\/jpeg/);
});

test('新建菜谱（含 base64 图片落盘）', async () => {
  const r = await api('POST', '/api/recipes', {
    name: '测试番茄牛腩',
    category: '荤菜',
    time: 60,
    difficulty: '中等',
    tags: ['测试', '测试'],
    desc: '单元测试用',
    image: TINY_PNG,
    ingredients: [{ name: '牛腩', amount: '500g' }, { name: '', amount: '' }],
    seasonings: [{ name: '盐', amount: '' }],
    steps: ['切块', '炖煮']
  });
  assert.equal(r.status, 201);
  assert.match(r.json.id, /^r_/);
  assert.equal(r.json.name, '测试番茄牛腩');
  assert.deepEqual(r.json.tags, ['测试']); // 去重
  assert.equal(r.json.ingredients.length, 1); // 空行被过滤
  assert.equal(r.json.seasonings[0].amount, '适量'); // 默认用量
  assert.match(r.json.image, /^\/uploads\/[a-z0-9_]+\.png$/);

  // 图片真实可访问
  const img = await fetch(BASE + r.json.image);
  assert.equal(img.status, 200);
  assert.equal(img.headers.get('content-type'), 'image/png');

  // 新菜排在预置菜之前
  const b = await api('GET', '/api/bootstrap');
  assert.equal(b.json.recipes[0].id, r.json.id);
  assert.equal(b.json.recipes.length, 13);
});

test('新建菜谱校验：缺菜名 / 伪造图片 / 非 JSON', async () => {
  assert.equal((await api('POST', '/api/recipes', { name: '  ' })).status, 400);
  const bad = await api('POST', '/api/recipes', {
    name: '坏图',
    image: 'data:image/png;base64,' + Buffer.from('<script>alert(1)</script>').toString('base64')
  });
  assert.equal(bad.status, 400);
  const svg = await api('POST', '/api/recipes', {
    name: 'svg',
    image: 'data:image/svg+xml;base64,' + Buffer.from('<svg></svg>').toString('base64')
  });
  assert.equal(svg.status, 400);

  const raw = await fetch(`${BASE}/api/recipes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{bad json'
  });
  assert.equal(raw.status, 400);
  assert.match((await raw.json()).error, /JSON/);
});

test('编辑菜谱：替换图片会清理旧文件，不存在的菜谱 404', async () => {
  const created = await api('POST', '/api/recipes', { name: '待编辑', image: TINY_PNG });
  const oldImage = created.json.image;
  const oldFile = path.join(dataDir, 'uploads', path.basename(oldImage));
  assert.ok(fs.existsSync(oldFile));

  const upd = await api('PUT', `/api/recipes/${created.json.id}`, {
    name: '已编辑',
    category: '素菜',
    time: 5,
    difficulty: '简单',
    tags: [],
    desc: '',
    image: TINY_PNG,
    ingredients: [{ name: '土豆', amount: '1个' }],
    seasonings: [],
    steps: ['炒']
  });
  assert.equal(upd.status, 200);
  assert.equal(upd.json.name, '已编辑');
  assert.equal(upd.json.time, 5);
  assert.notEqual(upd.json.image, oldImage);
  assert.equal(fs.existsSync(oldFile), false); // 旧图已删
  assert.ok(fs.existsSync(path.join(dataDir, 'uploads', path.basename(upd.json.image))));

  const missing = await api('PUT', '/api/recipes/r_404', { name: '不存在' });
  assert.equal(missing.status, 404);
});

test('今日菜单：加入、批量加入、移除、清空', async () => {
  let r = await api('POST', '/api/menu', { recipeId: 'r2' });
  assert.ok(r.json.todayMenuIds.includes('r2'));
  r = await api('POST', '/api/menu', { recipeIds: ['r3', 'r4', 'r2'] });
  assert.ok(r.json.todayMenuIds.includes('r3'));
  assert.equal(r.json.todayMenuIds.filter((x) => x === 'r2').length, 1); // 幂等
  r = await api('DELETE', '/api/menu/r3');
  assert.ok(!r.json.todayMenuIds.includes('r3'));
  r = await api('DELETE', '/api/menu/r_not_exist');
  assert.equal(r.status, 200); // 幂等
  assert.equal((await api('POST', '/api/menu', { recipeId: 'r_404' })).status, 404);
  assert.equal((await api('POST', '/api/menu', {})).status, 400);
  r = await api('DELETE', '/api/menu');
  assert.deepEqual(r.json.todayMenuIds, []);
});

test('买菜清单：勾选 / 取消 / 重置 / 临时加买', async () => {
  let r = await api('PUT', '/api/shopping/checks', { key: 'ing:鸡蛋', bought: true });
  assert.equal(r.json.boughtMap['ing:鸡蛋'], true);
  r = await api('PUT', '/api/shopping/checks', { key: 'ing:鸡蛋', bought: false });
  assert.equal(r.json.boughtMap['ing:鸡蛋'], undefined);
  assert.equal((await api('PUT', '/api/shopping/checks', { key: 'bad:key', bought: true })).status, 400);

  r = await api('POST', '/api/manual-items', { name: '洗洁精', qty: '1瓶' });
  assert.equal(r.status, 201);
  const mid = r.json.id;
  assert.equal((await api('POST', '/api/manual-items', { name: '' })).status, 400);

  r = await api('PATCH', `/api/manual-items/${mid}`, { bought: true });
  assert.equal(r.json.manualItems[0].bought, true);

  await api('PUT', '/api/shopping/checks', { key: 'ing:鸡蛋', bought: true });
  r = await api('DELETE', '/api/shopping/checks');
  assert.deepEqual(r.json.boughtMap, {});
  assert.equal(r.json.manualItems[0].bought, false); // 重置同时清掉临时项已买状态

  r = await api('DELETE', `/api/manual-items/${mid}`);
  assert.equal(r.json.manualItems.length, 0);
  assert.equal((await api('DELETE', `/api/manual-items/${mid}`)).status, 404);

  await api('POST', '/api/manual-items', { name: '垃圾袋' });
  r = await api('DELETE', '/api/manual-items');
  assert.equal(r.json.manualItems.length, 0);
});

test('设置：includeSeasonings 持久化', async () => {
  let r = await api('PUT', '/api/settings', { includeSeasonings: true });
  assert.equal(r.json.includeSeasonings, true);
  r = await api('GET', '/api/bootstrap');
  assert.equal(r.json.includeSeasonings, true);
  assert.equal((await api('PUT', '/api/settings', { includeSeasonings: 'yes' })).status, 400);
  await api('PUT', '/api/settings', { includeSeasonings: false });
});

test('备份导出（图片内嵌）与恢复（覆盖式）', async () => {
  const created = await api('POST', '/api/recipes', { name: '备份菜', image: TINY_PNG });
  await api('POST', '/api/menu', { recipeId: created.json.id });
  await api('PUT', '/api/shopping/checks', { key: 'sea:生抽', bought: true });
  await api('POST', '/api/manual-items', { name: '葱', qty: '1把' });

  const exp = await api('GET', '/api/backup');
  assert.equal(exp.status, 200);
  assert.equal(exp.json.version, 2);
  const backupRecipe = exp.json.recipes.find((x) => x.name === '备份菜');
  assert.match(backupRecipe.image, /^data:image\/png;base64,/);
  const presetRecipe = exp.json.recipes.find((x) => x.id === 'r1');
  assert.match(presetRecipe.image, /^data:image\/jpeg;base64,/);
  assert.ok(exp.json.todayMenuIds.includes(created.json.id));

  // 恢复前先把数据改乱
  await api('DELETE', '/api/menu');
  await api('POST', '/api/recipes', { name: '会被覆盖的菜' });
  await api('DELETE', '/api/shopping/checks');
  await api('DELETE', '/api/manual-items');

  const beforeCount = exp.json.recipes.length;
  const restored = await api('POST', '/api/backup/restore', exp.json);
  assert.equal(restored.status, 200);
  assert.equal(restored.json.recipes.length, beforeCount);
  assert.ok(restored.json.recipes.some((x) => x.name === '备份菜'));
  assert.ok(!restored.json.recipes.some((x) => x.name === '会被覆盖的菜'));
  assert.ok(restored.json.todayMenuIds.includes(created.json.id));
  assert.equal(restored.json.boughtMap['sea:生抽'], true);
  assert.equal(restored.json.manualItems[0].name, '葱');

  // 恢复后的上传图片仍然可访问（且指向新文件）
  const restoredRecipe = restored.json.recipes.find((x) => x.name === '备份菜');
  assert.match(restoredRecipe.image, /^\/uploads\//);
  assert.equal((await fetch(BASE + restoredRecipe.image)).status, 200);

  // 非法备份
  assert.equal((await api('POST', '/api/backup/restore', {})).status, 400);
  assert.equal((await api('POST', '/api/backup/restore', { recipes: [{ desc: '没有名字' }] })).status, 400);
});

test('删除菜谱会级联移出菜单并删除上传图片', async () => {
  const created = await api('POST', '/api/recipes', { name: '待删除', image: TINY_PNG });
  await api('POST', '/api/menu', { recipeId: created.json.id });
  const file = path.join(dataDir, 'uploads', path.basename(created.json.image));
  assert.ok(fs.existsSync(file));

  const del = await api('DELETE', `/api/recipes/${created.json.id}`);
  assert.equal(del.status, 204);
  assert.equal(fs.existsSync(file), false);
  const b = await api('GET', '/api/bootstrap');
  assert.ok(!b.json.todayMenuIds.includes(created.json.id));
  assert.equal((await api('DELETE', `/api/recipes/${created.json.id}`)).status, 404);
});

test('恢复默认菜谱：重置为 12 道 + 初始菜单', async () => {
  const r = await api('POST', '/api/recipes/restore-presets');
  assert.equal(r.status, 200);
  assert.equal(r.json.recipes.length, 12);
  assert.equal(r.json.recipes[0].id, 'r1');
  assert.deepEqual(r.json.todayMenuIds, ['r1', 'r5', 'r8']);
  assert.deepEqual(r.json.boughtMap, {});
  // uploads 目录被清空
  const leftover = fs.readdirSync(path.join(dataDir, 'uploads'));
  assert.equal(leftover.length, 0);
});

test('未知接口返回 JSON 404，静态入口返回 index.html', async () => {
  const r = await api('GET', '/api/not-exist');
  assert.equal(r.status, 404);
  assert.equal(r.json.error, '接口不存在');
  const html = await fetch(`${BASE}/`);
  assert.equal(html.status, 200);
  assert.match(html.headers.get('content-type'), /text\/html/);
  assert.match(html.headers.get('cache-control'), /no-cache/);
  const css = await fetch(`${BASE}/assets/app.css`);
  assert.equal(css.status, 200);
  assert.match(css.headers.get('cache-control'), /no-cache/);
});
