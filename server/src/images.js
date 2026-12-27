import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { HttpError } from './errors.js';

export const MAX_IMAGE_BYTES = 4 * 1024 * 1024; // 4MB

// 仅允许位图格式（明确不支持 SVG，避免脚本注入）
const MIME_EXT = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif'
};

const EXT_MIME = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml'
};

function sniff(buf) {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length >= 6 && (buf.subarray(0, 6).toString('ascii') === 'GIF87a' || buf.subarray(0, 6).toString('ascii') === 'GIF89a')) return 'image/gif';
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  return null;
}

export function uploadsDir(dataDir) {
  return path.join(dataDir, 'uploads');
}

/** 将 data:image/...;base64 落盘到 uploads 目录，返回可访问的 URL 路径 */
export function saveDataUrlImage(dataDir, dataUrl) {
  const m = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl);
  if (!m) throw new HttpError(400, '图片格式无法识别，请重新选择图片');
  const declared = m[1].toLowerCase();
  if (!MIME_EXT[declared]) throw new HttpError(400, '仅支持 JPG / PNG / WebP / GIF 图片');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length === 0) throw new HttpError(400, '图片内容为空');
  if (buf.length > MAX_IMAGE_BYTES) throw new HttpError(413, '图片过大（上限 4MB），请压缩后再上传');
  const actual = sniff(buf);
  if (!actual || actual !== declared) throw new HttpError(400, '图片内容与格式不符，请重新选择图片');

  const filename = `${Date.now().toString(36)}_${crypto.randomBytes(6).toString('hex')}.${MIME_EXT[actual]}`;
  const dir = uploadsDir(dataDir);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, filename), buf);
  return `/uploads/${filename}`;
}

/** 解析菜谱 image 字段：data URL 落盘，站内路径/外链原样保留，空串返回 '' */
export function resolveRecipeImage(dataDir, image) {
  if (!image) return '';
  if (image.startsWith('data:')) return saveDataUrlImage(dataDir, image);
  if (image.startsWith('/uploads/') || image.startsWith('/images/') || /^https?:\/\//i.test(image)) {
    if (image.length > 2000) throw new HttpError(400, '图片链接过长');
    return image;
  }
  throw new HttpError(400, '图片地址不合法');
}

/** 仅删除 uploads 目录内由本服务管理的文件（不会碰预置图片） */
export function deleteUploadIfOwned(dataDir, imageUrl) {
  if (typeof imageUrl !== 'string' || !imageUrl.startsWith('/uploads/')) return;
  const base = path.basename(imageUrl);
  if (!/^[a-z0-9_]+\.(jpg|png|webp|gif)$/i.test(base)) return;
  try {
    fs.unlinkSync(path.join(uploadsDir(dataDir), base));
  } catch (e) {
    /* 文件已不存在则忽略 */
  }
}

/** 读取站内图片并转成 data URL（用于备份导出） */
export function imageToDataUrl(dataDir, publicDir, imageUrl) {
  if (typeof imageUrl !== 'string') return imageUrl;
  let filePath = null;
  if (imageUrl.startsWith('/uploads/')) {
    const base = path.basename(imageUrl);
    if (/^[a-z0-9_]+\.(jpg|png|webp|gif)$/i.test(base)) filePath = path.join(uploadsDir(dataDir), base);
  } else if (imageUrl.startsWith('/images/')) {
    const rel = imageUrl.replace(/^\/images\//, '');
    const resolved = path.resolve(publicDir, 'images', rel);
    if (resolved.startsWith(path.resolve(publicDir, 'images') + path.sep)) filePath = resolved;
  }
  if (!filePath || !fs.existsSync(filePath)) return imageUrl;
  const mime = EXT_MIME[path.extname(filePath).toLowerCase()];
  if (!mime) return imageUrl;
  const buf = fs.readFileSync(filePath);
  return `data:${mime};base64,${buf.toString('base64')}`;
}

export function clearUploads(dataDir) {
  const dir = uploadsDir(dataDir);
  if (!fs.existsSync(dir)) return;
  for (const f of fs.readdirSync(dir)) {
    try {
      fs.unlinkSync(path.join(dir, f));
    } catch (e) {
      /* ignore */
    }
  }
}
