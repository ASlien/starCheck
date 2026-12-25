#!/usr/bin/env node
/**
 * 历史构建产物与旧备份清理脚本（v1.3 增量）。
 *
 * 用法：
 *   node scripts/cleanup-build-artifacts.mjs            # 默认 --dry-run，仅列出将删除的路径与总大小
 *   node scripts/cleanup-build-artifacts.mjs --dry-run  # 同上，显式声明
 *   node scripts/cleanup-build-artifacts.mjs --apply    # 真正执行删除
 *   node scripts/cleanup-build-artifacts.mjs --apply --keep none  # 连 1.0.5 两个 EXE 一并清理（谨慎）
 *
 * 默认保留：
 *   - release/starCheck-1.0.5-win-portable-x64.exe
 *   - release/starCheck-1.0.5-win-x64-setup.exe
 *   - release/verify-portable/（构建验证目录，不纳入清理候选）
 * 旧备份候选：仅匹配 .bakYYYYMMDDThhmm 且日期 <= 20261224；本轮新建的 .bak20261225* 永不入选。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RELEASE_DIR = path.join(ROOT, 'release');

const DEFAULT_KEEP = [
  'starCheck-1.0.5-win-portable-x64.exe',
  'starCheck-1.0.5-win-x64-setup.exe',
];
const BACKUP_DATE_CUTOFF = 20261224;
const BAK_RE = /\.bak(\d{8})T(\d{4})(?:$|[^\d])/;
const HISTORICAL_UNPACKED_RE = /^(?:v10[1-5](?:[-_.]|$)|win-unpacked(?:[-_.]|$))/i;
const HISTORICAL_EXE_RE = /^starCheck-\d+\.\d+\.\d+-win-.*\.exe$/i;
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'release', 'android', '.workbuddy']);

function parseArgs(argv) {
  const args = new Set(argv);
  const apply = args.has('--apply');
  const dryRun = !apply; // 默认 dry-run
  let keep = DEFAULT_KEEP;
  for (const a of argv) {
    if (a.startsWith('--keep=')) {
      keep = a.slice('--keep='.length).split(',').map((s) => s.trim()).filter(Boolean);
    } else if (a === '--keep') {
      const idx = argv.indexOf(a);
      const val = argv[idx + 1];
      if (val && !val.startsWith('-')) keep = val.split(',').map((s) => s.trim()).filter(Boolean);
    }
  }
  if (keep.length === 1 && keep[0].toLowerCase() === 'none') keep = [];
  return { apply, dryRun, keep: new Set(keep) };
}

function human(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MiB`;
}

function sizeOf(target) {
  let stat;
  try {
    stat = fs.lstatSync(target);
  } catch {
    return 0;
  }
  if (!stat.isDirectory() || stat.isSymbolicLink()) return stat.size;
  let total = 0;
  let entries;
  try {
    entries = fs.readdirSync(target, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const entry of entries) {
    const child = path.join(target, entry.name);
    if (entry.isSymbolicLink()) {
      try { total += fs.lstatSync(child).size; } catch { /* ignore */ }
    } else {
      total += sizeOf(child);
    }
  }
  return total;
}

function isInside(target, base) {
  const rel = path.relative(base, target);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function collectReleaseCandidates(keep) {
  const out = [];
  let entries;
  try {
    entries = fs.readdirSync(RELEASE_DIR, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    const name = entry.name;
    const target = path.join(RELEASE_DIR, name);
    if (!isInside(target, RELEASE_DIR)) continue;
    if (entry.isDirectory() && HISTORICAL_UNPACKED_RE.test(name)) {
      out.push({ category: 'release/unpacked', target, name, bytes: sizeOf(target) });
    } else if (entry.isFile() && HISTORICAL_EXE_RE.test(name) && !keep.has(name)) {
      out.push({ category: 'release/exe', target, name, bytes: sizeOf(target) });
    }
  }
  return out;
}

function collectBackupCandidates() {
  const out = [];
  const walk = (dir) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const target = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) walk(target);
        continue;
      }
      if (!entry.isFile()) continue;
      const m = BAK_RE.exec(entry.name);
      if (!m) continue;
      const date = Number(m[1]);
      if (!Number.isFinite(date) || date > BACKUP_DATE_CUTOFF) continue; // 排除 .bak20261225* 及以后
      out.push({
        category: 'backup',
        target,
        name: path.relative(ROOT, target).replace(/\\/g, '/'),
        bytes: sizeOf(target),
      });
    }
  };
  walk(ROOT);
  return out;
}

function main() {
  const { apply, dryRun, keep } = parseArgs(process.argv.slice(2));
  const candidates = [
    ...collectReleaseCandidates(keep),
    ...collectBackupCandidates(),
  ].sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));

  const grouped = new Map();
  let total = 0;
  for (const c of candidates) {
    total += c.bytes;
    if (!grouped.has(c.category)) grouped.set(c.category, []);
    grouped.get(c.category).push(c);
  }

  const titles = {
    'release/unpacked': 'release/ 历史解包目录',
    'release/exe': 'release/ 历史 EXE',
    backup: '旧备份 .bak*（<= 20261224，不含本轮 .bak20261225*）',
  };

  console.log(`[starCheck][cleanup] 模式：${apply ? '--apply（执行删除）' : '--dry-run（仅列出，不删除）'}`);
  console.log(`[starCheck][cleanup] 默认保留 EXE：${keep.size > 0 ? [...keep].join(', ') : '（无，--keep none）'}`);
  for (const [category, items] of grouped) {
    console.log(`\n${titles[category] ?? category}（${items.length} 项）`);
    for (const c of items) console.log(`  ${c.name}  [${human(c.bytes)}]`);
  }
  if (candidates.length === 0) console.log('\n无待清理候选。');
  console.log(`\n[starCheck][cleanup] 合计 ${candidates.length} 项，${human(total)}（${total} 字节）`);

  if (!apply) {
    console.log('[starCheck][cleanup] dry-run 结束，未删除任何文件。使用 --apply 才会执行删除。');
    return;
  }
  let deleted = 0;
  let freed = 0;
  for (const c of candidates) {
    try {
      const stat = fs.lstatSync(c.target);
      if (stat.isDirectory() && !stat.isSymbolicLink()) fs.rmSync(c.target, { recursive: true, force: true });
      else fs.unlinkSync(c.target);
      deleted += 1;
      freed += c.bytes;
    } catch (e) {
      console.warn(`[starCheck][cleanup] 删除失败：${c.name}（${e.message}）`);
    }
  }
  console.log(`[starCheck][cleanup] 已删除 ${deleted} 项，释放 ${human(freed)}（${freed} 字节）`);
}

main();
