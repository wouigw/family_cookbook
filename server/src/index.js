import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';

import { openDatabase } from './db.js';
import { HttpError } from './errors.js';
import { clearUploads, deleteUploadIfOwned, resolveRecipeImage, uploadsDir } from './images.js';
import { normalizeCheckKey, normalizeId, normalizeManualItem, normalizeRecipe } from './validate.js';
import {
  addManualItem,
  addMenuIds,
  clearChecks,
  clearManualItems,
  clearMenu,
  createRecipe,
  deleteManualItem,
  deleteRecipe,
  getBootstrap,
  getIncludeSeasonings,
  isSeeded,
  listManualItems,
  removeMenuId,
  restorePresets,
  seedInitialData,
  setCheck,
  setIncludeSeasonings,
  setManualItemBought,
  updateRecipe
} from './repo.js';
import { exportBackup, importBackup } from './backup.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(__dirname, '..');
const projectRoot = path.resolve(serverRoot, '..');

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(projectRoot, 'data');
// 本地开发：public 在仓库根目录（projectRoot/public）；容器内：public 与 src 同级（/app/public）
const PUBLIC_DIR = [path.join(projectRoot, 'public'), path.join(serverRoot, 'public')].find((dir) =>
  fs.existsSync(path.join(dir, 'index.html'))
) || path.join(projectRoot, 'public');

// ---------- 数据库初始化 ----------
const db = openDatabase(DATA_DIR);
if (!isSeeded(db)) {
  seedInitialData(db);
  console.log('[db] 首次启动：已写入 12 道预置菜谱与初始今日菜单');
}
console.log(`[db] SQLite: ${path.join(DATA_DIR, 'cookbook.db')}`);

// ---------- Express 应用 ----------
const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '8mb' }));

// 基础安全响应头
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; " +
      "img-src 'self' data: blob: https: http:; connect-src 'self'; font-src 'self' data:; " +
      "object-src 'none'; base-uri 'self'; frame-ancestors 'self'"
  );
  next();
});

// ---------- API ----------
const api = express.Router();

api.get('/health', (req, res) => {
  res.json({ ok: true, time: new Date().toISOString() });
});

api.get('/bootstrap', (req, res) => {
  res.json(getBootstrap(db));
});

// --- 菜谱 ---
api.post('/recipes', (req, res) => {
  const recipe = normalizeRecipe(req.body);
  const hadDataUrl = recipe.image.startsWith('data:');
  recipe.image = resolveRecipeImage(DATA_DIR, recipe.image);
  try {
    const created = createRecipe(db, recipe);
    res.status(201).json(created);
  } catch (err) {
    if (hadDataUrl) deleteUploadIfOwned(DATA_DIR, recipe.image);
    throw err;
  }
});

api.put('/recipes/:id', (req, res) => {
  const id = normalizeId(req.params.id);
  const recipe = normalizeRecipe(req.body);
  const hadDataUrl = recipe.image.startsWith('data:');
  recipe.image = resolveRecipeImage(DATA_DIR, recipe.image);
  let result;
  try {
    result = updateRecipe(db, id, recipe);
  } catch (err) {
    if (hadDataUrl) deleteUploadIfOwned(DATA_DIR, recipe.image);
    throw err;
  }
  if (result.previousImage && result.previousImage !== result.recipe.image) {
    deleteUploadIfOwned(DATA_DIR, result.previousImage);
  }
  res.json(result.recipe);
});

api.delete('/recipes/:id', (req, res) => {
  const id = normalizeId(req.params.id);
  const image = deleteRecipe(db, id);
  deleteUploadIfOwned(DATA_DIR, image);
  res.status(204).end();
});

api.post('/recipes/restore-presets', (req, res) => {
  restorePresets(db);
  clearUploads(DATA_DIR);
  res.json(getBootstrap(db));
});

// --- 今日菜单 ---
api.post('/menu', (req, res) => {
  const body = req.body || {};
  const rawIds = Array.isArray(body.recipeIds) ? body.recipeIds : [body.recipeId];
  const ids = rawIds.filter((x) => typeof x === 'string' && x.trim()).map((x) => normalizeId(x));
  if (ids.length === 0) throw new HttpError(400, '缺少要加入的菜谱 ID');
  res.json({ todayMenuIds: addMenuIds(db, ids) });
});

api.delete('/menu/:recipeId', (req, res) => {
  const id = normalizeId(req.params.recipeId);
  res.json({ todayMenuIds: removeMenuId(db, id) });
});

api.delete('/menu', (req, res) => {
  clearMenu(db);
  res.json({ todayMenuIds: [] });
});

// --- 买菜清单勾选 ---
api.put('/shopping/checks', (req, res) => {
  const body = req.body || {};
  const key = normalizeCheckKey(body.key);
  const bought = Boolean(body.bought);
  res.json({ boughtMap: setCheck(db, key, bought) });
});

api.delete('/shopping/checks', (req, res) => {
  clearChecks(db);
  res.json({ boughtMap: {}, manualItems: listManualItems(db) });
});

// --- 临时加买 ---
api.post('/manual-items', (req, res) => {
  const item = normalizeManualItem(req.body);
  res.status(201).json(addManualItem(db, item));
});

api.patch('/manual-items/:id', (req, res) => {
  const id = normalizeId(req.params.id, '物品 ID');
  setManualItemBought(db, id, Boolean(req.body && req.body.bought));
  res.json({ manualItems: listManualItems(db) });
});

api.delete('/manual-items/:id', (req, res) => {
  const id = normalizeId(req.params.id, '物品 ID');
  deleteManualItem(db, id);
  res.json({ manualItems: listManualItems(db) });
});

api.delete('/manual-items', (req, res) => {
  clearManualItems(db);
  res.json({ manualItems: [] });
});

// --- 设置 ---
api.put('/settings', (req, res) => {
  const body = req.body || {};
  if (typeof body.includeSeasonings !== 'boolean') throw new HttpError(400, 'includeSeasonings 必须为布尔值');
  setIncludeSeasonings(db, body.includeSeasonings);
  res.json({ includeSeasonings: getIncludeSeasonings(db) });
});

// --- 备份与恢复 ---
api.get('/backup', (req, res) => {
  const data = exportBackup(db, { dataDir: DATA_DIR, publicDir: PUBLIC_DIR });
  const d = new Date();
  const ds = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  res.setHeader('Content-Disposition', `attachment; filename="family-cookbook-backup-${ds}.json"`);
  res.json(data);
});

api.post('/backup/restore', (req, res) => {
  const bootstrap = importBackup(db, req.body, { dataDir: DATA_DIR, publicDir: PUBLIC_DIR });
  res.json(bootstrap);
});

api.use((req, res) => {
  res.status(404).json({ error: '接口不存在' });
});

app.use('/api', api);

// ---------- 静态资源 ----------
app.use(
  '/uploads',
  express.static(uploadsDir(DATA_DIR), {
    index: false,
    dotfiles: 'deny',
    setHeaders(res) {
      res.setHeader('Cache-Control', 'public, max-age=2592000, immutable');
    }
  })
);

app.use(
  express.static(PUBLIC_DIR, {
    index: 'index.html',
    dotfiles: 'deny',
    setHeaders(res, filePath) {
      const rel = path.relative(PUBLIC_DIR, filePath).replace(/\\/g, '/');
      if (rel === 'index.html') {
        res.setHeader('Cache-Control', 'no-cache');
      } else if (rel.startsWith('images/')) {
        res.setHeader('Cache-Control', 'public, max-age=604800');
      } else if (rel.startsWith('assets/')) {
        // 样式与脚本文件名固定，使用 ETag 协商缓存避免升级后 24h 内拿到旧 CSS
        res.setHeader('Cache-Control', 'no-cache');
      }
    }
  })
);

// ---------- 错误处理 ----------
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);

  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message });
  }
  // body-parser 抛出的错误
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({ error: '请求内容过大（上限 8MB）' });
  }
  if (err && (err.type === 'entity.parse.failed' || err instanceof SyntaxError)) {
    return res.status(400).json({ error: '请求 JSON 格式不正确' });
  }
  if (err && err.status === 404) {
    return res.status(404).json({ error: '资源不存在' });
  }

  console.error('[error]', err);
  return res.status(500).json({ error: '服务器内部错误，请稍后重试' });
});

// ---------- 启动 ----------
const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`[server] 暖心家厨已启动: http://localhost:${PORT}  (数据目录: ${DATA_DIR})`);
});

function shutdown(signal) {
  console.log(`\n[server] 收到 ${signal}，正在关闭...`);
  server.close(() => {
    try {
      db.close();
    } catch (e) {
      /* ignore */
    }
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
