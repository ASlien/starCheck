import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { applyLocale } from '@/hooks/controller';
import { appError, defaultErrorMessage, type AppErrorCode } from '@/lib/errors';
import {
  DEFAULT_LOCALE,
  SUPPORTED_LOCALES,
  categoryLabel,
  getLocale,
  setLocale,
  tLib,
} from '@/lib/format';
import { enUS, zhCN, type LibI18nKey } from '@/lib/i18n';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

afterEach(() => {
  applyLocale(DEFAULT_LOCALE);
  document.title = 'starCheck · 观星台';
});

describe('i18n 引擎', () => {
  it('SUPPORTED_LOCALES / DEFAULT_LOCALE 与模块级状态', () => {
    expect(SUPPORTED_LOCALES).toEqual(['zh-CN', 'en-US']);
    expect(DEFAULT_LOCALE).toBe('zh-CN');
    expect(getLocale()).toBe('zh-CN');
    setLocale('en-US');
    expect(getLocale()).toBe('en-US');
    setLocale('zh-CN');
    expect(getLocale()).toBe('zh-CN');
  });

  it('非法 locale 回退默认且不抛', () => {
    for (const bad of ['fr-FR', '', null, undefined, 42, {}]) {
      expect(() => setLocale(bad as never)).not.toThrow();
      expect(getLocale()).toBe('zh-CN');
    }
  });

  it('中英词条 100% 对齐', () => {
    const zhKeys = Object.keys(zhCN).sort();
    const enKeys = Object.keys(enUS).sort();
    expect(enKeys).toEqual(zhKeys);
    expect(zhKeys.length).toBeGreaterThan(50);
    for (const key of zhKeys) {
      expect(enUS[key as LibI18nKey].length).toBeGreaterThan(0);
    }
  });

  it('tLib 插值与缺失回退，绝不抛', () => {
    expect(tLib('common.lastSync', { month: '12', day: '24', hour: '08', minute: '15' })).toBe(
      '上次同步 12-24 08:15',
    );
    setLocale('en-US');
    expect(tLib('common.lastSync', { month: '12', day: '24', hour: '08', minute: '15' })).toBe(
      'Last sync 12-24 08:15',
    );
    // 缺失键：先回退 zh-CN，再回退 key 本身
    expect(tLib('__missing__' as LibI18nKey)).toBe('__missing__');
    expect(() => tLib('common.lastSync', null as never)).not.toThrow();
  });

  it('categoryLabel 仅显示层映射 9 个中文存储值', () => {
    expect(categoryLabel('前端与 UI', 'en-US')).toBe('Frontend & UI');
    expect(categoryLabel('AI 与应用', 'en-US')).toBe('AI & Apps');
    expect(categoryLabel('学习与资源', 'en-US')).toBe('Learning & Resources');
    expect(categoryLabel('移动与跨端', 'en-US')).toBe('Mobile & Cross-Platform');
    expect(categoryLabel('后端与云原生', 'en-US')).toBe('Backend & Cloud Native');
    expect(categoryLabel('数据与算法', 'en-US')).toBe('Data & Algorithms');
    expect(categoryLabel('开发工具', 'en-US')).toBe('Dev Tools');
    expect(categoryLabel('安全与网络', 'en-US')).toBe('Security & Networking');
    expect(categoryLabel('未分类', 'en-US')).toBe('Uncategorized');
    expect(categoryLabel('前端与 UI', 'zh-CN')).toBe('前端与 UI');
    expect(categoryLabel('未知分类', 'en-US')).toBe('未知分类');
    setLocale('en-US');
    expect(categoryLabel('前端与 UI')).toBe('Frontend & UI');
    setLocale('zh-CN');
    expect(categoryLabel('前端与 UI')).toBe('前端与 UI');
  });
});

const ALL_CODES: readonly AppErrorCode[] = [
  'NETWORK_ERROR', 'TIMEOUT', 'SERVER_ERROR', 'UNAUTHORIZED', 'FORBIDDEN',
  'NOT_FOUND', 'RATE_LIMITED', 'SECONDARY_RATE_LIMITED', 'VALIDATION_ERROR',
  'NO_CLIENT_ID', 'INVALID_CLIENT_ID', 'DEVICE_FLOW_DISABLED', 'AUTH_EXPIRED',
  'AUTH_DENIED', 'CANCELLED', 'UNSAFE_URL', 'STORAGE_ERROR', 'PLATFORM_ERROR',
  'SYNC_BUSY', 'INVALID_RESPONSE', 'UNKNOWN',
];

describe('i18n 与错误文案联动', () => {
  it('21 条错误码在中文下与契约默认文案逐字一致，在英文下全部本地化', () => {
    expect(ALL_CODES.length).toBe(21);
    for (const code of ALL_CODES) {
      expect(defaultErrorMessage(code)).toBe(zhCN[`errors.${code}`]);
      expect(appError(code).message).toBe(zhCN[`errors.${code}`]);
    }
    setLocale('en-US');
    for (const code of ALL_CODES) {
      expect(defaultErrorMessage(code)).toBe(enUS[`errors.${code}`]);
      expect(appError(code).message).toBe(enUS[`errors.${code}`]);
      expect(appError(code).code).toBe(code);
    }
  });
});

describe('D2：document.title 与语言同步', () => {
  it('applyLocale 同步 html[lang] 与 document.title，非法 locale 回退中文', () => {
    applyLocale('en-US');
    expect(getLocale()).toBe('en-US');
    expect(document.documentElement.lang).toBe('en-US');
    expect(document.title).toBe('starCheck · Star Observatory');

    applyLocale('zh-CN');
    expect(getLocale()).toBe('zh-CN');
    expect(document.documentElement.lang).toBe('zh-CN');
    expect(document.title).toBe('starCheck · 观星台');

    applyLocale('fr-FR' as never);
    expect(getLocale()).toBe('zh-CN');
    expect(document.documentElement.lang).toBe('zh-CN');
    expect(document.title).toBe('starCheck · 观星台');
  });

  it('public/theme-init.js 首帧按 sc.v1.settings.locale 同步 document.title', () => {
    const src = fs.readFileSync(path.join(ROOT, 'public', 'theme-init.js'), 'utf8');
    const run = (rawSettings: string | null): { lang: string; title: string; theme: string } => {
      const root = document.createElement('html');
      root.setAttribute('lang', 'zh-CN');
      root.setAttribute('data-theme', 'dark');
      const fakeWindow = {
        localStorage: {
          getItem: (key: string) => (key === 'sc.v1.settings' ? rawSettings : null),
        },
        matchMedia: () => ({ matches: true }),
      };
      const fakeDocument = {
        documentElement: root,
        title: 'starCheck · 观星台',
      };
      new Function('window', 'document', src)(fakeWindow, fakeDocument);
      return {
        lang: root.getAttribute('lang') ?? '',
        title: fakeDocument.title,
        theme: root.getAttribute('data-theme') ?? '',
      };
    };

    expect(run(JSON.stringify({ locale: 'en-US', theme: 'nebula' }))).toEqual({
      lang: 'en-US',
      title: 'starCheck · Star Observatory',
      theme: 'nebula',
    });
    expect(run(JSON.stringify({ locale: 'zh-CN', theme: 'light' }))).toEqual({
      lang: 'zh-CN',
      title: 'starCheck · 观星台',
      theme: 'light',
    });
    expect(run(JSON.stringify({ locale: 'fr-FR' }))).toEqual({
      lang: 'zh-CN',
      title: 'starCheck · 观星台',
      theme: 'dark',
    });
    expect(run(null)).toEqual({
      lang: 'zh-CN',
      title: 'starCheck · 观星台',
      theme: 'dark',
    });
  });
});
