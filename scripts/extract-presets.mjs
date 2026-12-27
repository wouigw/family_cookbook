// 一次性脚本：从旧的单文件版 family_cookbook.html 中抽取 12 道预置菜谱与内嵌图片
// 用法：node scripts/extract-presets.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const htmlPath = path.join(root, 'family_cookbook.html');
const html = fs.readFileSync(htmlPath, 'utf8');

const startMarker = 'const PRESET_RECIPES = [';
const start = html.indexOf(startMarker);
if (start === -1) throw new Error('未找到 PRESET_RECIPES');
const endMarker = '\n      ];';
const end = html.indexOf(endMarker, start);
if (end === -1) throw new Error('未找到 PRESET_RECIPES 结束位置');

const arrayText = html.slice(start + 'const PRESET_RECIPES = '.length, end + '\n      ]'.length);
const presets = new Function(`"use strict"; return ${arrayText};`)();

if (!Array.isArray(presets) || presets.length === 0) throw new Error('解析结果为空');

const imgDir = path.join(root, 'public', 'images', 'presets');
fs.mkdirSync(imgDir, { recursive: true });

let imageCount = 0;
const cleaned = presets.map((r) => {
  const { image, ...rest } = r;
  let imageUrl = '';
  if (typeof image === 'string' && image.startsWith('data:image/')) {
    const m = image.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/);
    if (!m) throw new Error(`菜谱 ${r.id} 图片格式无法识别`);
    const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
    const buf = Buffer.from(m[2], 'base64');
    const file = `${r.id}.${ext}`;
    fs.writeFileSync(path.join(imgDir, file), buf);
    imageUrl = `/images/presets/${file}`;
    imageCount++;
  } else if (typeof image === 'string' && image) {
    imageUrl = image;
  }
  return {
    id: rest.id,
    name: rest.name,
    category: rest.category,
    time: rest.time,
    difficulty: rest.difficulty,
    tags: rest.tags || [],
    desc: rest.desc || '',
    image: imageUrl,
    ingredients: rest.ingredients || [],
    seasonings: rest.seasonings || [],
    steps: rest.steps || [],
    isPreset: true
  };
});

const outPath = path.join(root, 'server', 'src', 'presets.json');
fs.writeFileSync(outPath, JSON.stringify(cleaned, null, 2) + '\n', 'utf8');

const totalImg = fs.readdirSync(imgDir).reduce((acc, f) => acc + fs.statSync(path.join(imgDir, f)).size, 0);
console.log(`已抽取 ${cleaned.length} 道预置菜谱 -> ${path.relative(root, outPath)}`);
console.log(`已导出 ${imageCount} 张图片 -> ${path.relative(root, imgDir)} (${(totalImg / 1024).toFixed(0)} KB)`);
console.log(cleaned.map((r) => `${r.id} ${r.name} [${r.category}] ${r.time}min img=${r.image}`).join('\n'));
