import { afterEach, describe, expect, it } from 'vitest';
import { errorMessage, t } from '@/hooks';
import { categoryLabel, getLocale, setLocale } from '@/lib/format';
import { appError } from '@/lib/errors';
import { uiEnUS, uiZhCN, UI_KEY_COUNT } from '@/i18n/ui';

afterEach(() => {
  setLocale('zh-CN');
});

describe('hooks.i18n · UI 双语词典与 t()', () => {
  it('zh-CN 与 en-US 编译期词条集合 100% 对齐，且无空值', () => {
    const zhKeys = Object.keys(uiZhCN).sort();
    const enKeys = Object.keys(uiEnUS).sort();
    expect(zhKeys).toEqual(enKeys);
    expect(zhKeys.length).toBe(UI_KEY_COUNT);
    expect(UI_KEY_COUNT).toBeGreaterThan(200);
    for (const key of zhKeys) {
      expect(uiZhCN[key as keyof typeof uiZhCN].trim()).not.toBe('');
      expect(uiEnUS[key as keyof typeof uiEnUS].trim()).not.toBe('');
    }
  });

  it('默认简体中文：UI 词条与 lib 级词条均返回中文，且 t 可在 React 外直接调用', () => {
    expect(getLocale()).toBe('zh-CN');
    expect(t('console.metricAttention')).toBe('有更新');
    expect(t('common.stable')).toBe('正式版');
    expect(t('label.changeType.stable')).toBe('正式版');
    expect(t('label.baselineStatus.behind')).toBe('有新版本');
    expect(t('errors.NETWORK_ERROR')).toBe('网络连接失败，请检查网络后重试');
  });

  it('切换 en-US 后：UI 词条、lib 词条、错误文案与分类显示标签同步为英文', () => {
    setLocale('en-US');
    expect(getLocale()).toBe('en-US');
    expect(t('console.metricAttention')).toBe('Updates');
    expect(t('common.stable')).toBe('Stable');
    expect(t('common.prerelease')).toBe('Prerelease');
    expect(t('common.noRelease')).toBe('No release');
    expect(t('common.beijingTime')).toBe('Beijing Time (UTC+8)');
    expect(t('label.changeType.stable')).toBe('Stable');
    expect(t('label.baselineStatus.behind')).toBe('Update available');
    expect(t('errors.NETWORK_ERROR')).toBe('Network connection failed. Check your connection and try again.');
    expect(t('settings.themeDark')).toBe('Deep Space');
    expect(t('settings.themeLight')).toBe('Morning Mist');
    expect(t('settings.themeNebula')).toBe('Nebula');
    expect(t('settings.themeAurora')).toBe('Aurora');
    expect(t('settings.themeSolar')).toBe('Solar');
    expect(t('settings.themeSystem')).toBe('Follow system');
    expect(categoryLabel('前端与 UI')).toBe('Frontend & UI');
    expect(categoryLabel('学习与资源')).toBe('Learning & Resources');
  });

  it('分类显示映射不影响中文 canonical（仅显示层）', () => {
    setLocale('en-US');
    expect(categoryLabel('未分类')).toBe('Uncategorized');
    expect(categoryLabel('安全与网络')).toBe('Security & Networking');
    expect(categoryLabel('不存在的分类')).toBe('不存在的分类');
  });

  it('支持 {name} 插值；未知键回退为 key 且绝不抛', () => {
    setLocale('en-US');
    const msg = t('console.syncCompleteToast', {
      totalStarred: 120,
      added: 3,
      removed: 1,
      succeeded: 7,
    });
    expect(msg).toContain('120');
    expect(msg).toContain('3 added');
    expect(msg).toContain('1 removed');
    expect(msg).toContain('7 updated');

    expect(t('not.a.real.key' as Parameters<typeof t>[0])).toBe('not.a.real.key');
  });

  it('errorMessage 按错误码返回当前语言文案，未知码回退 AppError.message', () => {
    const err = appError('RATE_LIMITED');
    expect(errorMessage(err)).toBe('GitHub API 请求已达上限，请稍后重试');
    setLocale('en-US');
    expect(errorMessage(err)).toBe('GitHub API rate limit reached. Please try again later.');
    expect(errorMessage(appError('UNKNOWN', { message: 'custom' }))).toBe('An unknown error occurred.');
    expect(errorMessage(null)).toBe('');
  });
});
