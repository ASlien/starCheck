/**
 * tag 规范化与版本比较（INTERFACE §6.6 / §11，纯函数）。
 */
import type { BaselineStatus } from './types';

/**
 * normalizeTag（按序）：
 * 1. trim；2. 去掉前导 release-/release/（不区分大小写）；3. 去掉前导 v/V（仅当后随数字）；
 * 4. 去掉 `+` 起的 build 元数据；5. 返回（保留 -prerelease 段与大小写）。
 */
export function normalizeTag(raw: string): string {
  let s = String(raw ?? '').trim();
  for (let i = 0; i < 2; i += 1) {
    if (/^release[-/]/i.test(s)) {
      s = s.slice('release-'.length);
    } else {
      break;
    }
  }
  if (/^[vV](?=\d)/.test(s)) {
    s = s.slice(1);
  }
  const plus = s.indexOf('+');
  if (plus >= 0) {
    s = s.slice(0, plus);
  }
  return s;
}

export interface ParsedVersion {
  major: number;
  minor: number;
  patch: number;
  prerelease: readonly (string | number)[];
}

const VERSION_RE = /^(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?$/;

export function parseVersion(raw: string): ParsedVersion | null {
  const n = normalizeTag(raw);
  const m = VERSION_RE.exec(n);
  if (!m) return null;
  const major = Number(m[1] ?? 0);
  const minor = m[2] === undefined ? 0 : Number(m[2]);
  const patch = m[3] === undefined ? 0 : Number(m[3]);
  if (!Number.isFinite(major) || !Number.isFinite(minor) || !Number.isFinite(patch)) return null;
  const preRaw = m[4];
  let prerelease: (string | number)[] = [];
  if (preRaw !== undefined && preRaw !== '') {
    prerelease = preRaw.split('.').map((seg) => (/^\d+$/.test(seg) ? Number(seg) : seg));
  }
  return { major, minor, patch, prerelease };
}

function comparePrereleaseSegment(a: string | number, b: string | number): -1 | 0 | 1 {
  const aNum = typeof a === 'number';
  const bNum = typeof b === 'number';
  if (aNum && bNum) {
    const an = a as number;
    const bn = b as number;
    return an < bn ? -1 : an > bn ? 1 : 0;
  }
  if (aNum && !bNum) return -1; // 数字段 < 字母段
  if (!aNum && bNum) return 1;
  const as = a as string;
  const bs = b as string;
  return as < bs ? -1 : as > bs ? 1 : 0;
}

/** a<b → -1；相等 0；a>b → 1；任一方无法解析 → null。内部先 normalizeTag。 */
export function compareVersions(a: string, b: string): -1 | 0 | 1 | null {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) return null;
  if (pa.major !== pb.major) return pa.major < pb.major ? -1 : 1;
  if (pa.minor !== pb.minor) return pa.minor < pb.minor ? -1 : 1;
  if (pa.patch !== pb.patch) return pa.patch < pb.patch ? -1 : 1;

  const preA = pa.prerelease;
  const preB = pb.prerelease;
  if (preA.length === 0 && preB.length === 0) return 0;
  if (preA.length === 0 && preB.length > 0) return 1; // 无 prerelease > 有 prerelease
  if (preA.length > 0 && preB.length === 0) return -1;

  const len = Math.max(preA.length, preB.length);
  for (let i = 0; i < len; i += 1) {
    const sa = preA[i];
    const sb = preB[i];
    if (sa === undefined && sb === undefined) return 0;
    if (sa === undefined) return -1; // 段数少者更小
    if (sb === undefined) return 1;
    const c = comparePrereleaseSegment(sa, sb);
    if (c !== 0) return c;
  }
  return 0;
}

/**
 * getBaselineStatus：compare(latestTag, baselineVersion) 的语义封装。
 * latest > baseline → 'behind'（有新版本）；== → 'equal'；< → 'ahead'（高于最新）。
 */
export function getBaselineStatus(
  baselineVersion: string | null,
  baselineInitialized: boolean,
  latestTag: string | null,
): BaselineStatus {
  if (baselineVersion === null || baselineVersion.trim() === '' || !baselineInitialized) {
    return 'unset';
  }
  if (latestTag === null || latestTag.trim() === '') {
    return 'incomparable';
  }
  const cmp = compareVersions(latestTag, baselineVersion);
  if (cmp === null) {
    return normalizeTag(latestTag) === normalizeTag(baselineVersion) ? 'equal' : 'incomparable';
  }
  if (cmp > 0) return 'behind';
  if (cmp < 0) return 'ahead';
  return 'equal';
}
