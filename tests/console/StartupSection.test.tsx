import { act, useSyncExternalStore } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StartupSection } from '@/features/settings/StartupSection';
import { setLocale } from '@/lib/format';
import type { Result } from '@/lib/errors';
import type { AppSettings } from '@/lib/types';

const mocks = vi.hoisted(() => ({
  updateSettings: vi.fn(),
  getTrayState: vi.fn(),
  getAutoLaunch: vi.fn(),
  setAutoLaunch: vi.fn(),
  showToast: vi.fn(),
  listeners: new Set<() => void>(),
  capabilities: { electron: true, tray: true, autoLaunch: true } as {
    electron: boolean;
    tray: boolean;
    autoLaunch: boolean;
  },
  state: {
    settingsOpen: true,
    currentSettings: null as unknown as AppSettings,
    trayResult: { ok: true, data: { available: true, enabled: false } } as Result<{
      available: boolean;
      enabled: boolean;
    }>,
    autoLaunchResult: { ok: true, data: { openAtLogin: false } } as Result<{ openAtLogin: boolean }>,
    setAutoLaunchResult: { ok: true, data: { openAtLogin: true } } as Result<{ openAtLogin: boolean }>,
  },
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
        () => mocks.state.currentSettings,
        () => mocks.state.currentSettings,
      );
      return { settings, updateSettings: mocks.updateSettings };
    },
    capabilities: mocks.capabilities,
    getTrayState: mocks.getTrayState,
    getAutoLaunch: mocks.getAutoLaunch,
    setAutoLaunch: mocks.setAutoLaunch,
  };
});

vi.mock('@/components/UiContext', () => ({
  useUi: () => ({ settingsOpen: mocks.state.settingsOpen, showToast: mocks.showToast }),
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

function ok<T>(data: T): Result<T> {
  return { ok: true, data };
}

function fail(message: string): Result<never> {
  return {
    ok: false,
    error: { code: 'PLATFORM_ERROR', message, status: null, retryAfterAt: null },
  };
}

function el(testId: string): HTMLButtonElement {
  const node = container.querySelector(`[data-testid="${testId}"]`);
  if (!node) throw new Error(`missing data-testid=${testId}`);
  return node as HTMLButtonElement;
}

async function renderSection() {
  await act(async () => {
    root.render(<StartupSection />);
  });
}

async function click(testId: string) {
  await act(async () => {
    el(testId).click();
  });
}

beforeEach(() => {
  mocks.capabilities.electron = true;
  mocks.capabilities.tray = true;
  mocks.capabilities.autoLaunch = true;
  mocks.state.settingsOpen = true;
  mocks.state.currentSettings = makeSettings();
  mocks.state.trayResult = ok({ available: true, enabled: false });
  mocks.state.autoLaunchResult = ok({ openAtLogin: false });
  mocks.state.setAutoLaunchResult = ok({ openAtLogin: true });
  mocks.updateSettings.mockReset();
  mocks.listeners.clear();
  mocks.updateSettings.mockImplementation(async (patch: Partial<AppSettings>) => {
    mocks.state.currentSettings = makeSettings(patch);
    mocks.listeners.forEach((cb) => cb());
  });
  mocks.getTrayState.mockImplementation(async () => mocks.state.trayResult);
  mocks.getAutoLaunch.mockImplementation(async () => mocks.state.autoLaunchResult);
  mocks.setAutoLaunch.mockImplementation(async () => mocks.state.setAutoLaunchResult);
  mocks.showToast.mockReset();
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

describe('console.StartupSection · 启动与退出双语 UI', () => {
  it('默认 quit / autoLaunch=false，渲染双语标题、radiogroup、开关与关键 data-testid', async () => {
    await renderSection();
    const section = container.querySelector('#settings-section-startup');
    expect(section).not.toBeNull();
    expect(section?.querySelector('#settings-startup-title')?.textContent).toBe('启动与退出');
    expect(container.querySelector('[role="radiogroup"][aria-label="关闭窗口时的行为"]')).not.toBeNull();
    expect(el('exit-behavior-quit').getAttribute('aria-checked')).toBe('true');
    expect(el('exit-behavior-tray').getAttribute('aria-checked')).toBe('false');
    expect(el('auto-launch-toggle').getAttribute('role')).toBe('switch');
    expect(el('auto-launch-toggle').getAttribute('aria-checked')).toBe('false');
    expect(el('auto-launch-toggle').getAttribute('aria-label')).toBe('开机自启动');
    expect(section?.textContent).toContain('点击窗口关闭按钮不会退出程序');
    expect(section?.textContent).toContain('便携版程序移动或重命名后自启会失效');
    expect(mocks.getTrayState).toHaveBeenCalledTimes(1);
    expect(mocks.getAutoLaunch).toHaveBeenCalledTimes(1);
  });

  it('切换隐藏到系统托盘并切回退出程序，均调用 updateSettings({ exitBehavior })', async () => {
    await renderSection();
    await click('exit-behavior-tray');
    expect(mocks.updateSettings).toHaveBeenCalledWith({ exitBehavior: 'tray' });
    expect(el('exit-behavior-tray').getAttribute('aria-checked')).toBe('true');
    await click('exit-behavior-quit');
    expect(mocks.updateSettings).toHaveBeenCalledWith({ exitBehavior: 'quit' });
    expect(el('exit-behavior-quit').getAttribute('aria-checked')).toBe('true');
  });

  it('开机自启动开关成功：setAutoLaunch → updateSettings → 成功 Toast；关闭显示关闭 Toast', async () => {
    await renderSection();
    await click('auto-launch-toggle');
    expect(mocks.setAutoLaunch).toHaveBeenCalledWith(true);
    expect(mocks.updateSettings).toHaveBeenCalledWith({ autoLaunch: true });
    expect(mocks.showToast).toHaveBeenCalledWith('已开启开机自启动', 'info');
    expect(el('auto-launch-toggle').getAttribute('aria-checked')).toBe('true');

    mocks.state.setAutoLaunchResult = ok({ openAtLogin: false });
    await click('auto-launch-toggle');
    expect(mocks.setAutoLaunch).toHaveBeenCalledWith(false);
    expect(mocks.updateSettings).toHaveBeenCalledWith({ autoLaunch: false });
    expect(mocks.showToast).toHaveBeenCalledWith('已关闭开机自启动', 'info');
  });

  it('开机自启动设置失败：回退原值并显示失败 Toast，不改写本地镜像值', async () => {
    await renderSection();
    mocks.state.setAutoLaunchResult = fail('denied');
    await click('auto-launch-toggle');
    expect(mocks.setAutoLaunch).toHaveBeenCalledWith(true);
    expect(mocks.updateSettings).not.toHaveBeenCalled();
    expect(el('auto-launch-toggle').getAttribute('aria-checked')).toBe('false');
    expect(mocks.showToast).toHaveBeenCalledWith('设置开机自启动失败，请检查系统权限或程序路径。', 'error');
  });

  it('OS 启动项漂移时以系统状态为准同步并 Toast，设置面板再次打开时重新读取', async () => {
    mocks.state.autoLaunchResult = ok({ openAtLogin: true });
    await renderSection();
    expect(mocks.updateSettings).toHaveBeenCalledWith({ autoLaunch: true });
    expect(mocks.showToast).toHaveBeenCalledWith(
      '系统启动项状态与应用设置不一致，已按系统实际状态同步。',
      'info',
    );
    expect(el('auto-launch-toggle').getAttribute('aria-checked')).toBe('true');
    expect(mocks.getAutoLaunch).toHaveBeenCalledTimes(1);

    // 模拟面板关闭再打开（组件未卸载但 settingsOpen 变化）
    await act(async () => {
      mocks.state.settingsOpen = false;
      root.render(<StartupSection />);
    });
    await act(async () => {
      mocks.state.settingsOpen = true;
      root.render(<StartupSection />);
    });
    expect(mocks.getAutoLaunch).toHaveBeenCalledTimes(2);
  });

  it('getAutoLaunch 读取失败时仅提示，不改动本地设置', async () => {
    mocks.state.autoLaunchResult = fail('unreadable');
    await renderSection();
    expect(mocks.updateSettings).not.toHaveBeenCalled();
    expect(mocks.showToast).toHaveBeenCalledWith('无法读取系统启动项状态。', 'error');
  });

  it('系统托盘不可用时禁用 tray 选项并展示降级提示', async () => {
    mocks.state.trayResult = ok({ available: false, enabled: false });
    await renderSection();
    expect(el('exit-behavior-tray').disabled).toBe(true);
    expect(el('exit-behavior-quit').disabled).toBe(false);
    expect(container.textContent).toContain('系统托盘不可用，关闭窗口将直接退出程序。');
    await click('exit-behavior-tray');
    expect(mocks.updateSettings).not.toHaveBeenCalled();
  });

  it('中英文案即时切换：英文标签、aria-label 与 Toast 均走 t()', async () => {
    setLocale('en-US');
    await renderSection();
    expect(container.querySelector('#settings-startup-title')?.textContent).toBe('Startup & exit');
    expect(container.querySelector('[role="radiogroup"][aria-label="Behavior when closing the window"]')).not.toBeNull();
    expect(el('exit-behavior-quit').textContent).toBe('Quit app');
    expect(el('exit-behavior-tray').textContent).toBe('Hide to system tray');
    expect(el('auto-launch-toggle').getAttribute('aria-label')).toBe('Launch at startup');
    expect(container.textContent).toContain('With "Hide to system tray"');
    await click('auto-launch-toggle');
    expect(mocks.showToast).toHaveBeenCalledWith('Auto-launch enabled', 'info');

    setLocale('zh-CN');
    await renderSection();
    expect(container.querySelector('#settings-startup-title')?.textContent).toBe('启动与退出');
    expect(el('exit-behavior-quit').textContent).toBe('退出程序');
  });

  it('非 Electron 端不渲染启动与退出分区', async () => {
    mocks.capabilities.electron = false;
    await renderSection();
    expect(container.querySelector('#settings-section-startup')).toBeNull();
    expect(mocks.getTrayState).not.toHaveBeenCalled();
    expect(mocks.getAutoLaunch).not.toHaveBeenCalled();
  });
});
