#!/usr/bin/env node
/**
 * Android 资源引用静态核对（无 Android SDK 环境下的 AAPT 前置检查）。
 *
 * 扫描范围：android/app/src/main/AndroidManifest.xml + android/app/src/main/res 下全部 XML
 *   1) 收集资源定义：
 *      - values 目录下的 XML：<color|string|style|dimen|integer|bool|plurals|array|attr|item type=… name="…">
 *      - 文件型：res/<type>[-qualifier]/<name>.<ext>（type = mipmap|drawable|layout|xml|anim|raw|menu|font|color|interpolator|navigation）
 *   2) 收集引用：@color/@drawable/@mipmap/@style/@string/@xml/@layout/@dimen/@integer/@bool/@anim/@raw/@menu/@font/@array/@plurals/<name>
 *      （忽略 @android:、@+id/、${applicationId} 等占位符；style 的 parent="Theme.Xxx" 裸名视为框架/库提供，不检查）
 *   3) 核对：
 *      - 未解析引用 → ERROR（AAPT 会链接失败）
 *      - 同名资源在不同 values 文件重复定义 → ERROR（AAPT duplicate resource）
 *      - 未被引用的定义 → INFO（仅提示，不算失败；@style 的隐式继承与库引用不计）
 *
 * 用法：node scripts/check-android-resources.mjs [--verbose]
 * 退出码：0 = 无 ERROR；1 = 存在 ERROR。
 * 仅依赖 node 内置模块，可接入 CI（release.yml android job 在 gradlew 之前运行）。
 */
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(__filename), '..');
const MAIN = path.join(ROOT, 'android', 'app', 'src', 'main');
const RES = path.join(MAIN, 'res');
const MANIFEST = path.join(MAIN, 'AndroidManifest.xml');
const VERBOSE = process.argv.includes('--verbose');

if (!fs.existsSync(RES)) {
  console.error(`✗ 未找到 ${path.relative(ROOT, RES)}（先运行 npx cap add android）`);
  process.exit(1);
}

/** 受检资源类型（file-based） */
const FILE_TYPES = new Set(['mipmap', 'drawable', 'layout', 'xml', 'anim', 'animator', 'raw', 'menu', 'font', 'color', 'interpolator', 'navigation']);
/** values 下可作为定义标签的简单资源 */
const VALUE_TAGS = ['color', 'string', 'style', 'dimen', 'integer', 'bool', 'plurals', 'attr'];

function rel(p) {
  return path.relative(ROOT, p).replace(/\\/g, '/');
}

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

/** @type {Map<string, Array<{file: string, kind: string}>>} key = `${type}/${name}` */
const defs = new Map();
function addDef(type, name, file, kind) {
  const key = `${type}/${name}`;
  if (!defs.has(key)) defs.set(key, []);
  defs.get(key).push({ file, kind });
}

const resFiles = walk(RES).sort();

// ---------- 1) 收集定义 ----------
for (const f of resFiles) {
  const dirName = path.basename(path.dirname(f)); // e.g. values, values-night, mipmap-hdpi
  const baseType = dirName.split('-')[0];
  const fileName = path.basename(f);

  if (baseType === 'values') {
    if (!fileName.endsWith('.xml')) continue;
    const xml = fs.readFileSync(f, 'utf8');
    // 去注释，避免注释里的示例被误判为定义
    const body = xml.replace(/<!--[\s\S]*?-->/g, '');
    const tagRe = new RegExp(`<(${VALUE_TAGS.join('|')})\\b[^>]*\\bname\\s*=\\s*"([^"]+)"`, 'g');
    let m;
    while ((m = tagRe.exec(body)) !== null) {
      addDef(m[1], m[2], f, 'value');
    }
    // <item type="id|layout|drawable|..." name="..." />（少见，但支持）
    const itemRe = /<item\b[^>]*\btype\s*=\s*"([^"]+)"[^>]*\bname\s*=\s*"([^"]+)"/g;
    while ((m = itemRe.exec(body)) !== null) {
      addDef(m[1], m[2], f, 'value-item');
    }
    continue;
  }

  if (FILE_TYPES.has(baseType)) {
    // 文件名 → 资源名：去掉扩展名（.9.png 视作 .png 处理）
    let name = fileName.replace(/\.9\.png$/i, '').replace(/\.[^.]+$/, '');
    addDef(baseType, name, f, 'file');
  }
}

// ---------- 2) 收集引用 ----------
const REF_TYPES = ['color', 'drawable', 'mipmap', 'style', 'string', 'xml', 'layout', 'dimen', 'integer', 'bool', 'anim', 'animator', 'raw', 'menu', 'font', 'array', 'plurals', 'interpolator', 'navigation'];
const refRe = new RegExp(`@(?:\\+)?(${REF_TYPES.join('|')})/([A-Za-z0-9_.]+)`, 'g');

const scanTargets = [MANIFEST, ...resFiles.filter((f) => f.endsWith('.xml'))].filter((f) => fs.existsSync(f));

/** @type {Array<{file: string, line: number, type: string, name: string, raw: string}>} */
const refs = [];
for (const f of scanTargets) {
  const text = fs.readFileSync(f, 'utf8');
  const lines = text.split(/\r?\n/);
  lines.forEach((line, idx) => {
    // 去掉注释片段（简单处理：忽略单行内的 <!-- ... -->）
    const clean = line.replace(/<!--[\s\S]*?-->/g, '');
    let m;
    refRe.lastIndex = 0;
    while ((m = refRe.exec(clean)) !== null) {
      // @android:color/white 之类不会命中（因为 @ 后紧跟 android:）；@+id/xx 的 type=id 不在 REF_TYPES
      refs.push({ file: f, line: idx + 1, type: m[1], name: m[2], raw: m[0] });
    }
  });
}

// ---------- 3) 核对 ----------
const errors = [];
const warnings = [];

// 3.1 未解析引用
for (const r of refs) {
  const key = `${r.type}/${r.name}`;
  if (!defs.has(key)) {
    errors.push(`未解析引用 ${r.raw}  ←  ${rel(r.file)}:${r.line}`);
  }
}

// 3.2 重复定义（同 type/name 出现在多个 values 文件，或既有 value 又有 file — file 与 value 同名不算重复，但同 values 目录下重复必错）
for (const [key, list] of defs) {
  const [type, name] = key.split('/');
  const valueDefs = list.filter((d) => d.kind === 'value' || d.kind === 'value-item');
  if (valueDefs.length > 1) {
    // 同一 type/name 在多个 values 文件里定义 → aapt2 duplicate resource
    const files = [...new Set(valueDefs.map((d) => rel(d.file)))];
    if (files.length > 1 || new Set(valueDefs.map((d) => d.file)).size >= 1) {
      const sameFileDup = valueDefs.length > 1;
      if (sameFileDup && files.length >= 1) {
        errors.push(`重复定义 @${type}/${name}：${valueDefs.map((d) => rel(d.file)).join(', ')}`);
      }
    }
  }
  if (VERBOSE) console.log(`  def ${key} ← ${list.map((d) => rel(d.file)).join(' | ')}`);
}

// 3.3 未被引用（仅 info/verbose，且忽略 values 里的父级/内部引用：style 名称被 parent="@style/X" 引用已计入 refs）
const referenced = new Set(refs.map((r) => `${r.type}/${r.name}`));
const unreferenced = [...defs.keys()].filter((k) => !referenced.has(k)).sort();

// ---------- 输出 ----------
const refSet = new Set(refs.map((r) => `${r.type}/${r.name}`)).size;
console.log(`[android-res] 扫描文件 ${scanTargets.length} 个；定义 ${defs.size} 条；引用 ${refs.length} 处（去重 ${refSet} 条）`);
console.log(`[android-res] 引用类型分布：${[...new Set(refs.map((r) => r.type))].sort().join(', ')}`);

if (unreferenced.length > 0) {
  console.log(`[android-res] 未被 XML 引用的定义 ${unreferenced.length} 条（正常：由 manifest 属性/库/运行期/系统使用）：`);
  for (const k of unreferenced) console.log(`    - ${k}  →  ${defs.get(k).map((d) => rel(d.file)).join(', ')}`);
}

if (warnings.length > 0) {
  console.log(`[android-res] WARN ${warnings.length} 条：`);
  for (const w of warnings) console.log(`    ! ${w}`);
}

if (errors.length > 0) {
  console.error(`[android-res] ✗ ERROR ${errors.length} 条：`);
  for (const e of errors) console.error(`    ✗ ${e}`);
  process.exit(1);
}

console.log('[android-res] ✓ 所有 @color/@drawable/@mipmap/@style/@string/@xml 引用均已解析，无重复定义');
