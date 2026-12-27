import { HttpError } from './errors.js';

export const CATEGORIES = ['荤菜', '素菜', '汤羹', '主食', '凉菜/快手菜'];
export const DIFFICULTIES = ['简单', '中等', '较难'];

function str(value, max, label) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw new HttpError(400, `${label} 格式不正确`);
  const trimmed = value.trim();
  if (trimmed.length > max) throw new HttpError(400, `${label} 过长（最多 ${max} 个字符）`);
  return trimmed;
}

function listOfItems(value, label) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new HttpError(400, `${label} 格式不正确`);
  if (value.length > 40) throw new HttpError(400, `${label} 最多 40 条`);
  const out = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue;
    const name = str(raw.name, 30, `${label}名称`);
    if (!name) continue;
    const amount = str(raw.amount, 30, `${label}用量`) || '适量';
    out.push({ name, amount });
  }
  return out;
}

/**
 * 校验并规范化菜谱输入（创建 / 更新 / 备份恢复共用）
 * 返回的 image 仍是原始字符串（可能是 data URL 或 URL），由调用方决定如何落盘
 */
export function normalizeRecipe(raw, { defaultNameLabel = '菜谱' } = {}) {
  if (!raw || typeof raw !== 'object') throw new HttpError(400, '菜谱数据格式不正确');

  const name = str(raw.name, 60, '菜名');
  if (!name) throw new HttpError(400, `${defaultNameLabel}缺少菜名`);

  const categoryRaw = str(raw.category, 20, '分类');
  const category = categoryRaw || CATEGORIES[0];

  const timeNum = Number(raw.time);
  const time = Number.isFinite(timeNum) ? Math.min(600, Math.max(1, Math.round(timeNum))) : 15;

  const difficultyRaw = str(raw.difficulty, 10, '难度');
  const difficulty = DIFFICULTIES.includes(difficultyRaw) ? difficultyRaw : '简单';

  let tags = [];
  if (raw.tags !== undefined && raw.tags !== null) {
    if (!Array.isArray(raw.tags)) throw new HttpError(400, '标签格式不正确');
    tags = [...new Set(raw.tags.map((t) => str(t, 20, '标签')).filter(Boolean))].slice(0, 12);
  }

  const desc = str(raw.desc, 300, '简介');

  const image = str(raw.image, 8 * 1024 * 1024, '图片');

  const ingredients = listOfItems(raw.ingredients, '食材');
  const seasonings = listOfItems(raw.seasonings, '调料');

  let steps = [];
  if (raw.steps !== undefined && raw.steps !== null) {
    if (!Array.isArray(raw.steps)) throw new HttpError(400, '步骤格式不正确');
    if (raw.steps.length > 40) throw new HttpError(400, '步骤最多 40 步');
    steps = raw.steps.map((s) => str(s, 600, '步骤')).filter(Boolean);
  }
  if (steps.length === 0) steps = ['准备好食材与调料，按家常做法烹制即可。'];

  return { name, category, time, difficulty, tags, desc, image, ingredients, seasonings, steps };
}

export function normalizeId(rawId, label = '菜谱 ID') {
  const id = str(rawId, 64, label);
  if (!id) throw new HttpError(400, `${label} 不能为空`);
  return id;
}

export function normalizeManualItem(raw) {
  if (!raw || typeof raw !== 'object') throw new HttpError(400, '参数格式不正确');
  const name = str(raw.name, 40, '物品名称');
  if (!name) throw new HttpError(400, '请填写要买的物品名称');
  const qty = str(raw.qty, 20, '数量');
  return { name, qty };
}

export function normalizeCheckKey(rawKey) {
  const key = str(rawKey, 60, '清单项');
  if (!key || !(key.startsWith('ing:') || key.startsWith('sea:'))) {
    throw new HttpError(400, '清单项标识不正确');
  }
  return key;
}
