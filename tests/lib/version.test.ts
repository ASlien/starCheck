import { describe, expect, it } from 'vitest';
import { compareVersions, getBaselineStatus, normalizeTag, parseVersion } from '@/lib/version';

describe('version.normalizeTag', () => {
  it('去掉首尾空白与前导 v（仅后随数字）', () => {
    expect(normalizeTag(' v1.2.0 ')).toBe('1.2.0');
    expect(normalizeTag('V2.0.0-rc.1+build.5')).toBe('2.0.0-rc.1');
    expect(normalizeTag('v')).toBe('v');
    expect(normalizeTag('ver1.0')).toBe('ver1.0');
    expect(normalizeTag('2024.05.01')).toBe('2024.05.01');
  });

  it('去掉前导 release-/release/ 前缀（不区分大小写）', () => {
    expect(normalizeTag('release-1.0.0')).toBe('1.0.0');
    expect(normalizeTag('release/1.0.0')).toBe('1.0.0');
    expect(normalizeTag('Release-2.3.4')).toBe('2.3.4');
    expect(normalizeTag('RELEASE/v3.0.0')).toBe('3.0.0');
    expect(normalizeTag('release-1.0.0+build.7')).toBe('1.0.0');
  });

  it('去掉 +build 元数据但保留 -prerelease 段与大小写', () => {
    expect(normalizeTag('1.0.0+build1')).toBe('1.0.0');
    expect(normalizeTag('1.0.0-RC.1+abc')).toBe('1.0.0-RC.1');
    expect(normalizeTag('v1.0.0-alpha+001')).toBe('1.0.0-alpha');
  });

  it('保留不含 v 前缀的原始文本', () => {
    expect(normalizeTag('1.2')).toBe('1.2');
    expect(normalizeTag('nightly-2024')).toBe('nightly-2024');
  });
});

describe('version.parseVersion', () => {
  it('缺省 minor/patch 视为 0', () => {
    expect(parseVersion('v1')).toEqual({ major: 1, minor: 0, patch: 0, prerelease: [] });
    expect(parseVersion('1.2')).toEqual({ major: 1, minor: 2, patch: 0, prerelease: [] });
    expect(parseVersion('1.2.3')).toEqual({ major: 1, minor: 2, patch: 3, prerelease: [] });
  });

  it('prerelease 数字段转 number，字母段保持字符串', () => {
    expect(parseVersion('2.0.0-beta.1')).toEqual({
      major: 2,
      minor: 0,
      patch: 0,
      prerelease: ['beta', 1],
    });
    expect(parseVersion('1.0.0-alpha.beta')).toEqual({
      major: 1,
      minor: 0,
      patch: 0,
      prerelease: ['alpha', 'beta'],
    });
  });

  it('无法解析返回 null', () => {
    expect(parseVersion('nightly-2024')).toBeNull();
    expect(parseVersion('1.2.3.4')).toBeNull();
    expect(parseVersion('')).toBeNull();
    expect(parseVersion('v')).toBeNull();
  });
});

describe('version.compareVersions', () => {
  const cases: Array<[string, string, -1 | 0 | 1 | null]> = [
    ['1.2.0', 'v1.2.0', 0],
    ['1.10.0', '1.9.9', 1],
    ['1.2', '1.2.0', 0],
    ['2.0.0-beta.1', '2.0.0', -1],
    ['2.0.0-beta.1', '2.0.0-alpha.9', 1],
    ['1.0.0-alpha', '1.0.0-alpha.1', -1],
    ['1.0.0-alpha.beta', '1.0.0-alpha.1', 1],
    ['1.0.0-rc.1', '1.0.0-rc.2', -1],
    ['1.0.0-1', '1.0.0-alpha', -1],
    ['1.0.0+build1', '1.0.0+build2', 0],
    ['nightly-2024', 'v1.0.0', null],
    ['1.2.3.4', '1.2.3', null],
  ];

  for (const [a, b, expected] of cases) {
    it(`compareVersions('${a}','${b}') === ${String(expected)}`, () => {
      expect(compareVersions(a, b)).toBe(expected);
    });
  }

  it('反对称性：compare(a,b) === -compare(b,a)', () => {
    expect(compareVersions('2.0.0', '2.0.0-beta.1')).toBe(1);
    expect(compareVersions('1.9.9', '1.10.0')).toBe(-1);
    expect(compareVersions('1.0.0-alpha.1', '1.0.0-alpha')).toBe(1);
  });
});

describe('version.getBaselineStatus', () => {
  it('无基线 / 未初始化 → unset', () => {
    expect(getBaselineStatus(null, false, 'v1.0.0')).toBe('unset');
    expect(getBaselineStatus(null, true, 'v1.0.0')).toBe('unset');
    expect(getBaselineStatus('', true, 'v1.0.0')).toBe('unset');
    expect(getBaselineStatus('v1.0.0', false, 'v1.0.0')).toBe('unset');
  });

  it('有基线没有最新版 → incomparable', () => {
    expect(getBaselineStatus('v1.0.0', true, null)).toBe('incomparable');
    expect(getBaselineStatus('v1.0.0', true, '')).toBe('incomparable');
  });

  it('相等 / 落后 / 超前', () => {
    expect(getBaselineStatus('v1.0.0', true, 'v1.0.0')).toBe('equal');
    expect(getBaselineStatus('v1.2.0', true, '1.2.0')).toBe('equal');
    expect(getBaselineStatus('1.0.0', true, 'v1.1.0')).toBe('behind');
    expect(getBaselineStatus('v2.0.0', true, 'v1.9.0')).toBe('ahead');
    expect(getBaselineStatus('1.9.0', true, '2.0.0-beta.1')).toBe('behind');
  });

  it('无法解析：规范化字符串相等 → equal，否则 incomparable', () => {
    expect(getBaselineStatus('nightly', true, 'v1.0.0')).toBe('incomparable');
    expect(getBaselineStatus('nightly', true, 'nightly')).toBe('equal');
  });
});
