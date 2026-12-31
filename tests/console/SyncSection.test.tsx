import { act, useSyncExternalStore } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SyncSection } from '@/features/settings/SyncSection';
import { setLocale } from '@/lib/format';
import type { AppSettings } from '@/lib/types';

/**
 * v1.1.5：设置 · 同步分区的「同步线路」与「同步加速代理」。
 * - 非 Electron：不显示线路控件；
 * - 默认直连；点击「加速代理」显式开启，并始终显示 Token 会经过代理的警告；
 * - 代理预设 / 自定义前缀校验与保存（非法不保存、合法归一化后保存）。
 */

const mocks = vi.hoisted(() => ({
  updateSettings: vi.fn(),
  showToast: vi.fn(),
  listeners: new Set<() => void>(),
  settings: null as unknown as AppSettings,
  capabilities: { electron: false, tray: false, autoLaunch: false, updater: false },
}));

vi.mock('@/hooks', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/hooks')>();
  return {
    ...actual,
    useSettings: () => {
      const settings = useSyncExternalStore(
        (cb) => {
          mocks.listeners.add(cb);
          return () => mocks.listeners.delete(cb);
        },
        () => mocks.settings,
        () => mocks.settings,
      );
      return { settings, updateSettings: mocks.updateSettings };
    },
    capabilities: mocks.capabilities,
    useAuth: () => ({ status: 'signed_in' }),
    useRepoData: () => ({ rows: [], summary: { total: 0 } }),
    useSync: () => ({
      state: {
        phase: 'idle',
        rateLimitedUntil: null,
        lastSuccessAt: null,
        nextAutoSyncAt: null,
        completed: 0,
        total: 0,
      },
      syncNow: vi.fn(),
    }),
  };
});

vi.mock('@/components/UiContext', () => ({
  useUi: () => ({ showToast: mocks.showToast }),
}));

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

function el(testId: string): HTMLElement {
  const node = container.querySelector(`[data-testid="${testId}"]`);
  if (!node) throw new Error(`missing data-testid=${testId}`);
  return node as HTMLElement;
}

function has(testId: string): boolean {
  return container.querySelector(`[data-testid="${testId}"]`) !== null;
}

async function flush(): Promise<void> {
  for (let i = 0; i < 4; i += 1) {
    await act(async () => {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function render(): Promise<void> {
  await act(async () => {
    root.render(<SyncSection />);
  });
  await flush();
}

async function click(testId: string): Promise<void> {
  await act(async () => {
    el(testId).click();
  });
  await flush();
}

function setValue(testId: string, value: string): void {
  const input = el(testId) as HTMLInputElement;
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
  act(() => {
    setter?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function blur(testId: string): void {
  act(() => {
    el(testId).dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  });
}

beforeEach(() => {
  mocks.updateSettings.mockReset();
  mocks.showToast.mockReset();
  mocks.listeners.clear();
  mocks.settings = makeSettings();
  mocks.capabilities.electron = true;
  mocks.updateSettings.mockImplementation(async (patch: Partial<AppSettings>) => {
    mocks.settings = { ...mocks.settings, ...patch };
    mocks.listeners.forEach((cb) => cb());
  });
  setLocale('zh-CN');
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  setLocale('zh-CN');
});

describe('SyncSection · 同步线路', () => {
  it('非 Electron 平台不显示同步线路控件', async () => {
    mocks.capabilities.electron = false;
    await render();
    expect(has('sync-route-direct')).toBe(false);
    expect(has('sync-route-proxy')).toBe(false);
  });

  it('默认直连：显示两态线路，直连选中，代理配置块隐藏', async () => {
    await render();
    expect(el('sync-route-direct').getAttribute('aria-checked')).toBe('true');
    expect(el('sync-route-proxy').getAttribute('aria-checked')).toBe('false');
    expect(has('sync-proxy-warn')).toBe(false);
    expect(has('sync-proxy-gh-proxy-com')).toBe(false);
  });

  it('点击「加速代理」显式开启：保存 syncRoute=proxy 并提示已切换', async () => {
    await render();
    await click('sync-route-proxy');
    expect(mocks.updateSettings).toHaveBeenCalledWith({ syncRoute: 'proxy' });
    expect(mocks.showToast).toHaveBeenCalledWith('已切换到加速代理同步，代理失败时会自动回退直连', 'info');
    // 开启后出现代理配置与 Token 警告
    expect(has('sync-proxy-warn')).toBe(true);
    expect(el('sync-proxy-warn').textContent).toContain('GitHub Token');
    expect(el('sync-proxy-gh-proxy-com').getAttribute('aria-checked')).toBe('true');
    expect(el('sync-proxy-gh-proxy-org').getAttribute('aria-checked')).toBe('false');
  });

  it('点击「直连 GitHub」切回直连并提示', async () => {
    mocks.settings = makeSettings({ syncRoute: 'proxy' });
    await render();
    await click('sync-route-direct');
    expect(mocks.updateSettings).toHaveBeenCalledWith({ syncRoute: 'direct' });
    expect(mocks.showToast).toHaveBeenCalledWith('已切换到直连 GitHub 同步', 'info');
    expect(has('sync-proxy-warn')).toBe(false);
  });
});

describe('SyncSection · 同步加速代理选择', () => {
  it('选择预设：保存对应前缀', async () => {
    mocks.settings = makeSettings({ syncRoute: 'proxy' });
    await render();
    await click('sync-proxy-gh-proxy-org');
    expect(mocks.updateSettings).toHaveBeenCalledWith({ syncProxy: 'https://gh-proxy.org/' });
    expect(el('sync-proxy-gh-proxy-org').getAttribute('aria-checked')).toBe('true');
  });

  it('自定义：非法前缀失焦报错且不保存；合法前缀归一化后保存', async () => {
    mocks.settings = makeSettings({ syncRoute: 'proxy' });
    await render();
    await click('sync-proxy-custom');
    expect(has('sync-proxy-input')).toBe(true);

    setValue('sync-proxy-input', 'http://insecure.example/');
    blur('sync-proxy-input');
    await flush();
    expect(has('sync-proxy-error')).toBe(true);
    expect(mocks.updateSettings).not.toHaveBeenCalled();

    setValue('sync-proxy-input', 'https://proxy.example.com/gh');
    blur('sync-proxy-input');
    await flush();
    expect(has('sync-proxy-error')).toBe(false);
    expect(mocks.updateSettings).toHaveBeenCalledWith({ syncProxy: 'https://proxy.example.com/gh/' });
    expect(el('sync-proxy-custom').getAttribute('aria-checked')).toBe('true');
  });

  it('已保存自定义前缀：默认处于自定义态并回填输入框', async () => {
    mocks.settings = makeSettings({ syncRoute: 'proxy', syncProxy: 'https://proxy.example.com/gh/' });
    await render();
    expect(el('sync-proxy-custom').getAttribute('aria-checked')).toBe('true');
    expect((el('sync-proxy-input') as HTMLInputElement).value).toBe('https://proxy.example.com/gh/');
  });
});
