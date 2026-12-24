#!/usr/bin/env node
/**
 * 由统一 SVG（resources/icon.svg）生成三端图标资源：
 *   - build/icon.png   1024×1024（Linux / 通用）
 *   - build/icon.ico   多尺寸 PNG-in-ICO（Windows，electron-builder 要求 ≥256）
 *   - build/icon.icns  多尺寸 PNG-in-ICNS（macOS）
 *   - android/app/src/main/res/mipmap-<density>/ic_launcher{,_round,_foreground,_background}.png（若 android/ 已生成）
 *   - android/app/src/main/res/drawable-xxx/splash.png（若存在对应资源目录）
 *
 * 依赖：sharp（devDependencies，已安装）。用法：npm run icons / node scripts/generate-icons.mjs
 * 可选参数：--svg <path>（默认 resources/icon.svg）
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const __filename = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(__filename), '..');
const args = process.argv.slice(2);
function argValue(name, fallback) {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
}
const SVG_PATH = path.resolve(ROOT, argValue('--svg', 'resources/icon.svg'));
const BUILD_DIR = path.join(ROOT, 'build');
const ANDROID_RES = path.join(ROOT, 'android', 'app', 'src', 'main', 'res');

const svg = await fsp.readFile(SVG_PATH);

/**
 * 派生两种 SVG 变体（基于 resources/icon.svg 的固定结构）：
 *  - svgFlat：去掉圆角背板外形，改为满幅方形底 → 供圆形遮罩（Android round）与启动图使用，遮罩后不留透明四角
 *  - svgFg  ：去掉背板，仅保留星标 + 轨道环（透明底）→ 供 Android 自适应图标前景使用
 */
const svgSource = svg.toString('utf8');
const BG_PLATE_RE = /<rect x="32"[^>]*\/>/g; // 背板 + 背板辉光（两个 rect 均从 x=32 起）
const BG_INSET_RE = /<rect x="48"[^>]*\/>/; // 内描边环
if ((svgSource.match(BG_PLATE_RE) ?? []).length < 1) {
  throw new Error('resources/icon.svg 结构已变更：未找到背板 <rect x="32" …/>，请同步更新 scripts/generate-icons.mjs');
}
const FLAT_BG =
  '<rect x="0" y="0" width="1024" height="1024" fill="url(#bg)"/>' +
  '<rect x="0" y="0" width="1024" height="1024" fill="url(#glow)"/>';
const svgFlat = Buffer.from(
  svgSource.replace(BG_PLATE_RE, '').replace(BG_INSET_RE, '').replace('</defs>', `</defs>${FLAT_BG}`),
);
const svgFg = Buffer.from(svgSource.replace(BG_PLATE_RE, '').replace(BG_INSET_RE, ''));

async function renderPng(size) {
  return sharp(svg, { density: Math.max(72, Math.ceil((size / 1024) * 72 * 4)) })
    .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png({ compressionLevel: 9 })
    .toBuffer();
}

async function renderFlat(size) {
  return sharp(svgFlat, { density: Math.max(72, Math.ceil((size / 1024) * 72 * 4)) })
    .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png({ compressionLevel: 9 })
    .toBuffer();
}

async function renderForeground(size) {
  return sharp(svgFg, { density: Math.max(72, Math.ceil((size / 1024) * 72 * 4)) })
    .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png({ compressionLevel: 9 })
    .toBuffer();
}

async function writeFile(file, data) {
  await fsp.mkdir(path.dirname(file), { recursive: true });
  await fsp.writeFile(file, data);
  console.log(`  ✓ ${path.relative(ROOT, file)} (${data.length} bytes)`);
}

/* ------------------------------------------------------------------ *
 * ICO（PNG 压缩条目；Windows Vista+ 支持，electron-builder 校验 icon.ico）
 * ------------------------------------------------------------------ */
function buildIco(entries) {
  // entries: [{ size, png }]
  const count = entries.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type = 1 (icon)
  header.writeUInt16LE(count, 4);

  const dir = Buffer.alloc(16 * count);
  let offset = 6 + 16 * count;
  entries.forEach((e, i) => {
    const base = i * 16;
    dir.writeUInt8(e.size >= 256 ? 0 : e.size, base + 0); // width (0 = 256)
    dir.writeUInt8(e.size >= 256 ? 0 : e.size, base + 1); // height
    dir.writeUInt8(0, base + 2); // colors
    dir.writeUInt8(0, base + 3); // reserved
    dir.writeUInt16LE(1, base + 4); // planes
    dir.writeUInt16LE(32, base + 6); // bpp
    dir.writeUInt32LE(e.png.length, base + 8);
    dir.writeUInt32LE(offset, base + 12);
    offset += e.png.length;
  });

  return Buffer.concat([header, dir, ...entries.map((e) => e.png)]);
}

/* ------------------------------------------------------------------ *
 * ICNS（PNG 条目）
 * ------------------------------------------------------------------ */
function buildIcns(entries) {
  // entries: [{ type: 'ic09', png }]
  const chunks = entries.map((e) => {
    const head = Buffer.alloc(8);
    head.write(e.type, 0, 4, 'ascii');
    head.writeUInt32BE(8 + e.png.length, 4);
    return Buffer.concat([head, e.png]);
  });
  const total = 8 + chunks.reduce((n, c) => n + c.length, 0);
  const head = Buffer.alloc(8);
  head.write('icns', 0, 4, 'ascii');
  head.writeUInt32BE(total, 4);
  return Buffer.concat([head, ...chunks]);
}

/* ------------------------------------------------------------------ *
 * 圆形遮罩（Android ic_launcher_round / 自适应前景）
 * ------------------------------------------------------------------ */
function circleSvg(size) {
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="#ffffff"/></svg>`,
  );
}
async function makeRound(size) {
  // 满幅底（svgFlat）→ 圆形遮罩：遮罩后不留透明四角
  const flat = await renderFlat(size);
  const mask = await sharp(circleSvg(size)).png().toBuffer();
  return sharp(flat)
    .resize(size, size)
    .composite([{ input: mask, blend: 'dest-in' }])
    .png({ compressionLevel: 9 })
    .toBuffer();
}

async function makeAdaptiveForeground(size) {
  // 画布 size，透明底只放星标 + 轨道环，缩到 ~66% 居中（落在自适应图标安全区内）
  const inner = Math.round(size * 0.66);
  const innerPng = await renderForeground(inner);
  const pad = Math.round((size - inner) / 2);
  return sharp({ create: { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: innerPng, left: pad, top: pad }])
    .png({ compressionLevel: 9 })
    .toBuffer();
}

async function makeBackground(size) {
  return sharp({
    create: { width: size, height: size, channels: 3, background: { r: 7, g: 11, b: 20 } },
  })
    .png({ compressionLevel: 9 })
    .toBuffer();
}

/* ------------------------------------------------------------------ *
 * 主流程
 * ------------------------------------------------------------------ */
console.log(`[icons] 源 SVG：${path.relative(ROOT, SVG_PATH)}`);

// 1) build/icon.png（1024）
const png1024 = await renderPng(1024);
await writeFile(path.join(BUILD_DIR, 'icon.png'), png1024);

// 2) build/icon.ico
const icoSizes = [16, 24, 32, 48, 64, 128, 256];
const icoEntries = [];
for (const size of icoSizes) icoEntries.push({ size, png: await renderPng(size) });
await writeFile(path.join(BUILD_DIR, 'icon.ico'), buildIco(icoEntries));

// 3) build/icon.icns
const icnsPlan = [
  ['icp4', 16],
  ['icp5', 32],
  ['icp6', 64],
  ['ic07', 128],
  ['ic08', 256],
  ['ic09', 512],
  ['ic10', 1024],
  ['ic11', 32],
  ['ic12', 64],
  ['ic13', 256],
  ['ic14', 512],
];
const icnsEntries = [];
for (const [type, size] of icnsPlan) {
  const key = `${type}:${size}`;
  if (icnsEntries.some((e) => e.key === key)) continue;
  icnsEntries.push({ key, type, png: await renderPng(size) });
}
await writeFile(path.join(BUILD_DIR, 'icon.icns'), buildIcns(icnsEntries));

// 4) Android（仅在 npx cap add android 之后存在）
if (fs.existsSync(ANDROID_RES)) {
  const densities = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
  for (const [name, scale] of Object.entries(densities)) {
    const dir = path.join(ANDROID_RES, `mipmap-${name}`);
    const launcher = Math.round(48 * scale);
    const fg = Math.round(108 * scale);
    const full = await renderPng(launcher);
    await writeFile(path.join(dir, 'ic_launcher.png'), full);
    await writeFile(path.join(dir, 'ic_launcher_round.png'), await makeRound(launcher));
    await writeFile(path.join(dir, 'ic_launcher_foreground.png'), await makeAdaptiveForeground(fg));
    await writeFile(path.join(dir, 'ic_launcher_background.png'), await makeBackground(fg));
  }
  // 启动图（若目录存在才写，避免污染未生成的模板）
  const splashDirs = ['drawable', 'drawable-port-mdpi', 'drawable-port-hdpi', 'drawable-port-xhdpi', 'drawable-port-xxhdpi', 'drawable-port-xxxhdpi', 'drawable-land-mdpi', 'drawable-land-hdpi', 'drawable-land-xhdpi', 'drawable-land-xxhdpi', 'drawable-land-xxxhdpi'];
  for (const d of splashDirs) {
    const dir = path.join(ANDROID_RES, d);
    if (!fs.existsSync(dir)) continue;
    const isLand = d.includes('land');
    const w = isLand ? 800 : 480;
    const h = isLand ? 480 : 800;
    // 启动图：透明底星标（svgFg）叠在纯色深空底上，避免出现色块边界
    const logo = await sharp(svgFg, { density: 384 }).resize(Math.round(Math.min(w, h) * 0.62)).png().toBuffer();
    const splash = await sharp({ create: { width: w, height: h, channels: 4, background: { r: 7, g: 11, b: 20, alpha: 1 } } })
      .composite([{ input: logo, gravity: 'center' }])
      .png({ compressionLevel: 9 })
      .toBuffer();
    await writeFile(path.join(dir, 'splash.png'), splash);
  }
  console.log('[icons] Android 资源已更新（mipmap 各密度 + 既有 drawable 启动图）');
} else {
  console.log('[icons] 未找到 android/app/src/main/res —— 跳过 Android 资源（先运行 npx cap add android 后重跑本脚本）');
}

console.log('[icons] 完成');
