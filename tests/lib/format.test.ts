import { describe, expect, it } from 'vitest';
import {
  APP_NAME,
  APP_VERSION,
  AUTH_METHOD_LABELS,
  BASELINE_STATUS_LABELS,
  CHANGE_TYPE_LABELS,
  NO_RELEASE_TEXT,
  NO_VALUE,
  RELEASE_STATUS_TEXT,
  SHANGHAI_TIME_ZONE,
  avatarInitial,
  displayName,
  formatBeijingClock,
  formatBeijingDate,
  formatBeijingFromMs,
  formatBeijingTime,
  formatCount,
  formatCountdown,
  formatLastSyncLabel,
  truncate,
} from '@/lib/format';

describe('format 常量', () => {
  it('基本常量', () => {
    expect(SHANGHAI_TIME_ZONE).toBe('Asia/Shanghai');
    expect(NO_VALUE).toBe('—');
    expect(NO_RELEASE_TEXT).toBe('暂无 Release');
    expect(APP_NAME).toBe('starCheck');
    expect(typeof APP_VERSION).toBe('string');
    expect(APP_VERSION.length).toBeGreaterThan(0);
  });

  it('文案表', () => {
    expect(CHANGE_TYPE_LABELS).toEqual({ stable: '正式版', prerelease: '测试版', none: '无 Release' });
    expect(BASELINE_STATUS_LABELS).toEqual({
      equal: '已是最新',
      behind: '有新版本',
      ahead: '高于最新',
      incomparable: '无法比较',
      unset: '未设基线',
    });
    expect(RELEASE_STATUS_TEXT).toEqual({ ok: '', none: '暂无 Release', error: '获取失败', pending: '同步中…' });
    expect(AUTH_METHOD_LABELS).toEqual({ oauth: 'OAuth 设备码', pat: 'Personal Access Token' });
  });
});

describe('format.formatBeijingTime（UTC+8 固定样例）', () => {
  it('同一天', () => {
    expect(formatBeijingTime('2026-12-24T00:15:00Z')).toBe('2026-12-24 08:15');
  });
  it('跨日', () => {
    expect(formatBeijingTime('2026-12-24T16:30:00Z')).toBe('2026-12-25 00:30');
  });
  it('跨年', () => {
    expect(formatBeijingTime('2026-12-31T16:00:00Z')).toBe('2027-01-01 00:00');
  });
  it('闰年 2 月 29 日', () => {
    expect(formatBeijingTime('2024-02-29T23:59:59Z')).toBe('2024-03-01 07:59');
  });
  it('空值与非法输入 → —', () => {
    expect(formatBeijingTime(null)).toBe(NO_VALUE);
    expect(formatBeijingTime(undefined)).toBe(NO_VALUE);
    expect(formatBeijingTime('')).toBe(NO_VALUE);
    expect(formatBeijingTime('not-a-date')).toBe(NO_VALUE);
  });
  it('不受运行环境时区影响（固定偏移，等于 Asia/Shanghai）', () => {
    const iso = '2026-03-01T00:00:00Z';
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date(iso));
    const pick = (type: string): string => parts.find((p) => p.type === type)?.value ?? '';
    const viaIntl = `${pick('year')}-${pick('month')}-${pick('day')} ${pick('hour')}:${pick('minute')}`;
    expect(formatBeijingTime(iso)).toBe(viaIntl);
    expect(formatBeijingTime(iso)).toBe('2026-03-01 08:00');
  });
});

describe('format 其他时间函数', () => {
  it('formatBeijingDate / formatBeijingClock', () => {
    expect(formatBeijingDate('2026-12-24T16:30:00Z')).toBe('2026-12-25');
    expect(formatBeijingClock('2026-12-24T16:30:00Z')).toBe('00:30');
    expect(formatBeijingDate(null)).toBe(NO_VALUE);
    expect(formatBeijingClock('bad')).toBe(NO_VALUE);
  });

  it('formatBeijingFromMs', () => {
    expect(formatBeijingFromMs(Date.UTC(2026, 11, 24, 0, 15, 0))).toBe('2026-12-24 08:15');
    expect(formatBeijingFromMs(null)).toBe(NO_VALUE);
    expect(formatBeijingFromMs(undefined)).toBe(NO_VALUE);
    expect(formatBeijingFromMs(Number.NaN)).toBe(NO_VALUE);
  });

  it('formatLastSyncLabel', () => {
    expect(formatLastSyncLabel(null)).toBe('尚未同步');
    expect(formatLastSyncLabel(undefined)).toBe('尚未同步');
    expect(formatLastSyncLabel('')).toBe('尚未同步');
    expect(formatLastSyncLabel('2026-12-24T00:15:00Z')).toBe('上次同步 12-24 08:15');
    expect(formatLastSyncLabel('2026-12-31T16:00:00Z')).toBe('上次同步 01-01 00:00');
  });
});

describe('format 数字/文本工具', () => {
  it('formatCount', () => {
    expect(formatCount(1280)).toBe('1,280');
    expect(formatCount(0)).toBe('0');
    expect(formatCount(999)).toBe('999');
    expect(formatCount(1000000)).toBe('1,000,000');
    expect(formatCount(-5)).toBe('0');
    expect(formatCount(Number.NaN)).toBe('0');
  });

  it('formatCountdown', () => {
    expect(formatCountdown(754)).toBe('12:34');
    expect(formatCountdown(-3)).toBe('00:00');
    expect(formatCountdown(0)).toBe('00:00');
    expect(formatCountdown(59)).toBe('00:59');
    expect(formatCountdown(900)).toBe('15:00');
  });

  it('truncate（总长 ≤ max，含省略号）', () => {
    expect(truncate('abcdef', 4)).toBe('abc…');
    expect(truncate('abc', 4)).toBe('abc');
    expect(truncate('abcdef', 6)).toBe('abcdef');
    expect(truncate('abcdef', 1)).toBe('…');
    expect(truncate('abcdef', 0)).toBe('');
    expect(truncate('中文测试内容', 4)).toBe('中文测…');
  });

  it('displayName / avatarInitial', () => {
    expect(displayName({ name: '  林更  ', login: 'lin' })).toBe('林更');
    expect(displayName({ name: '   ', login: 'lin' })).toBe('lin');
    expect(displayName({ name: null, login: 'lin' })).toBe('lin');
    expect(avatarInitial('aslien')).toBe('A');
    expect(avatarInitial('')).toBe('?');
  });
});
