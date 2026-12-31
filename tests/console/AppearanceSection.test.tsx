import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppearanceSection } from '@/features/settings/AppearanceSection';
import { setLocale } from '@/lib/format';
import type { AppSettings } from '@/lib/types';

const updateSettings = vi.fn();
let currentSettings: AppSettings;

vi.mock('@/hooks', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/hooks')>();
  return {
    ...actual,
    useSettings: () => ({
      settings: currentSettings,
      updateSettings,
    }),
  };
});

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function makeSettings(patch: Partial<AppSettings> = {}): AppSettings {
  return {
    schemaVersion: 1,
    includePrerelease: true,
    autoSync: true,
    syncIntervalMinutes: 60,
    theme: 'dark',
    locale: 'zh-CN',
    exitBehavior: 'quit',
    autoLaunch: false,
    autoCheckUpdates: true,
    updateRoute: 'auto',
    updateProxy: 'https://gh-proxy.com/',
    syncRoute: 'direct',
    syncProxy: 'https://gh-proxy.com/',
    clientId: '',
    ...patch,
  };
}

beforeEach(() => {
  currentSettings = makeSettings();
  updateSettings.mockClear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  setLocale('zh-CN');
});

describe('console.AppearanceSection · 双语与主题卡片', () => {
  it('渲染 6 套主题卡片（保留 dark/light/system testid，新增 nebula/aurora/solar）与三色色板', () => {
    act(() => root.render(<AppearanceSection />));
    const group = container.querySelector('[role="radiogroup"][aria-label="界面主题"]');
    expect(group).not.toBeNull();
    const themes = ['dark', 'light', 'nebula', 'aurora', 'solar', 'system'];
    for (const theme of themes) {
      const card = container.querySelector(`[data-testid="theme-${theme}"]`);
      expect(card).not.toBeNull();
      expect(card?.getAttribute('role')).toBe('radio');
      expect(card?.getAttribute('aria-checked')).toBe(theme === 'dark' ? 'true' : 'false');
      expect(card?.querySelectorAll('.theme-swatch-color')).toHaveLength(3);
      expect(card?.querySelector('[data-palette]')?.getAttribute('data-palette')).toBe(theme);
    }
    expect(container.querySelector('[data-testid="theme-dark"]')?.textContent).toContain('深空蓝');
    expect(container.querySelector('[data-testid="theme-system"]')?.textContent).toContain('跟随系统');
    expect(container.textContent).toContain('「跟随系统」仅在深空蓝 / 晨光冷雾间自动切换');
  });

  it('主题卡片样式仅引用 tokens.css 的 --palette-* 语义变量，不硬编码色值', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/styles/settings.css'), 'utf8');
    const block = css.slice(css.indexOf('.theme-card-swatch {'), css.indexOf('.appearance-desc {'));
    for (const theme of ['dark', 'light', 'nebula', 'aurora', 'solar', 'system']) {
      expect(block).toContain(`--palette-${theme}-bg`);
      expect(block).toContain(`--palette-${theme}-surface`);
      expect(block).toContain(`--palette-${theme}-accent`);
    }
    expect(/#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})\b/.test(block)).toBe(false);
  });

  it('语言分段控件带 radiogroup / aria-checked / aria-pressed，点击调用 updateSettings', () => {
    act(() => root.render(<AppearanceSection />));
    const group = container.querySelector('[role="radiogroup"][aria-label="界面语言"]');
    expect(group).not.toBeNull();
    const zh = container.querySelector('[data-testid="locale-zh-CN"]');
    const en = container.querySelector('[data-testid="locale-en-US"]');
    expect(zh?.getAttribute('role')).toBe('radio');
    expect(zh?.getAttribute('aria-checked')).toBe('true');
    expect(zh?.getAttribute('aria-pressed')).toBe('true');
    expect(en?.getAttribute('aria-checked')).toBe('false');
    expect(en?.textContent).toBe('English');

    act(() => {
      (en as HTMLButtonElement).click();
    });
    expect(updateSettings).toHaveBeenCalledWith({ locale: 'en-US' });
  });

  it('切换语言后卡片文案与系统主题说明同步为英文；点击主题卡片调用 updateSettings', () => {
    setLocale('en-US');
    currentSettings = makeSettings({ locale: 'en-US', theme: 'nebula' });
    act(() => root.render(<AppearanceSection />));
    expect(container.querySelector('[data-testid="theme-nebula"]')?.getAttribute('aria-checked')).toBe('true');
    expect(container.querySelector('[data-testid="theme-dark"]')?.textContent).toContain('Deep Space');
    expect(container.querySelector('[data-testid="theme-light"]')?.textContent).toContain('Morning Mist');
    expect(container.querySelector('[data-testid="theme-nebula"]')?.textContent).toContain('Nebula');
    expect(container.querySelector('[data-testid="theme-aurora"]')?.textContent).toContain('Aurora');
    expect(container.querySelector('[data-testid="theme-solar"]')?.textContent).toContain('Solar');
    expect(container.querySelector('[data-testid="theme-system"]')?.textContent).toContain('Follow system');
    expect(container.textContent).toContain('"Follow system" switches only between Deep Space and Morning Mist.');

    act(() => {
      (container.querySelector('[data-testid="theme-aurora"]') as HTMLButtonElement).click();
    });
    expect(updateSettings).toHaveBeenCalledWith({ theme: 'aurora' });
  });
});
