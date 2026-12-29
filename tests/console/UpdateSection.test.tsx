import { act, useSyncExternalStore } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UpdateSection } from '@/features/settings/UpdateSection';
import { APP_VERSION, setLocale } from '@/lib/format';
import type { Result } from '@/lib/errors';
import type { UpdateSnapshot } from '@/hooks/useUpdateCheck';
import type { AppRelease, UpdateAsset } from '@/lib/update';
import type { AppSettings } from '@/lib/types';

const RELEASE: AppRelease = {
  version: '1.3.0',
  tagName: 'v1.3.0',
  title: 'starCheck v1.3.0',
  notes: '### 更新\n- 在线检查更新',
  publishedAt: '2026-12-29T02:00:00Z',
  htmlUrl: 'https://github.com/ASlien/starCheck/releases/tag/v1.3.0',
  assets: [],
};

const ASSET: UpdateAsset = {
  name: 'starCheck-1.3.0-win-x64-setup.exe',
  url: 'https://github.com/ASlien/starCheck/releases/download/v1.3.0/starCheck-1.3.0-win-x64-setup.exe',
  size: 1000,
};

const mocks = vi.hoisted(() => ({
  updateSettings: vi.fn(),
  runUpdateCheck: vi.fn(),
  hydrateUpdateState: vi.fn(),
  getUpdateCapability: vi.fn(),
  downloadUpdate: vi.fn(),
  installUpdate: vi.fn(),
  cancelUpdateDownload: vi.fn(),
  onUpdateProgress: vi.fn(),
  showToast: vi.fn(),
  openExternal: vi.fn(),
  listeners: new Set<() => void>(),
  progressCb: null as null | ((p: { phase: string; received: number; total: number; error?: string }) => void),
  snapshot: null as unknown as UpdateSnapshot,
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
    getUpdateCapability: mocks.getUpdateCapability,
    downloadUpdate: mocks.downloadUpdate,
    installUpdate: mocks.installUpdate,
    cancelUpdateDownload: mocks.cancelUpdateDownload,
    onUpdateProgress: mocks.onUpdateProgress,
    runUpdateCheck: mocks.runUpdateCheck,
    hydrateUpdateState: mocks.hydrateUpdateState,
    subscribeUpdate: (cb: () => void) => {
      mocks.listeners.add(cb);
      return () => mocks.listeners.delete(cb);
    },
    getUpdateSnapshot: () => mocks.snapshot,
  };
});

vi.mock('@/components/UiContext', () => ({
  useUi: () => ({ showToast: mocks.showToast, openExternal: mocks.openExternal }),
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
    clientId: '',
    ...patch,
  };
}

function makeSnapshot(patch: Partial<UpdateSnapshot> = {}): UpdateSnapshot {
  return {
    phase: 'idle',
    release: null,
    asset: null,
    error: null,
    lastCheckAt: null,
    dismissedVersion: null,
    ...patch,
  };
}

function setSnapshot(patch: Partial<UpdateSnapshot>): void {
  mocks.snapshot = { ...mocks.snapshot, ...patch };
  mocks.listeners.forEach((cb) => cb());
}

function ok<T>(data: T): Result<T> {
  return { ok: true, data };
}

function el(testId: string): HTMLButtonElement {
  const node = container.querySelector(`[data-testid="${testId}"]`);
  if (!node) throw new Error(`missing data-testid=${testId}`);
  return node as HTMLButtonElement;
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
    root.render(<UpdateSection />);
  });
  await flush();
}

async function click(testId: string): Promise<void> {
  await act(async () => {
    el(testId).click();
  });
  await flush();
}

beforeEach(() => {
  mocks.updateSettings.mockReset();
  mocks.runUpdateCheck.mockReset();
  mocks.hydrateUpdateState.mockReset();
  mocks.getUpdateCapability.mockReset();
  mocks.downloadUpdate.mockReset();
  mocks.installUpdate.mockReset();
  mocks.cancelUpdateDownload.mockReset();
  mocks.onUpdateProgress.mockReset();
  mocks.showToast.mockReset();
  mocks.openExternal.mockReset();
  mocks.listeners.clear();
  mocks.progressCb = null;
  mocks.settings = makeSettings();
  mocks.snapshot = makeSnapshot();
  mocks.capabilities.electron = false;
  mocks.capabilities.updater = false;
  mocks.hydrateUpdateState.mockResolvedValue(undefined);
  mocks.runUpdateCheck.mockResolvedValue(undefined);
  mocks.getUpdateCapability.mockResolvedValue(
    ok({ canAutoUpdate: false, portable: false, platform: 'win32', version: '1.2.0' }),
  );
  mocks.downloadUpdate.mockResolvedValue(ok({ fileName: ASSET.name, bytes: 1000 }));
  mocks.installUpdate.mockResolvedValue(ok(null));
  mocks.cancelUpdateDownload.mockResolvedValue(ok(null));
  mocks.onUpdateProgress.mockImplementation((cb) => {
    mocks.progressCb = cb;
    return () => undefined;
  });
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

describe('console.UpdateSection · 更新分区（v1.5）', () => {
  it('渲染当前版本、自动检查更新开关（role=switch）、立即检查按钮与「尚未检查」提示', async () => {
    await render();
    const section = container.querySelector('#settings-section-update');
    expect(section).not.toBeNull();
    expect(section?.querySelector('#settings-update-title')?.textContent).toBe('更新');
    expect(container.querySelector('[data-testid="update-current-version"]')?.textContent).toBe(`v${APP_VERSION}`);
    const toggle = el('auto-check-updates-toggle');
    expect(toggle.getAttribute('role')).toBe('switch');
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(toggle.getAttribute('aria-label')).toBe('自动检查更新');
    expect(section?.textContent).toContain('启动时及每隔数小时自动检查 GitHub Releases');
    expect(el('check-updates-button').textContent).toContain('立即检查更新');
    expect(el('check-updates-button').disabled).toBe(false);
    expect(container.querySelector('[data-testid="update-last-checked"]')?.textContent).toBe('尚未检查过更新');
    expect(mocks.hydrateUpdateState).toHaveBeenCalled();
    // 非 Electron：不查询主进程能力、不订阅进度
    expect(mocks.getUpdateCapability).not.toHaveBeenCalled();
    expect(mocks.onUpdateProgress).not.toHaveBeenCalled();
  });

  it('切换自动检查更新开关 → updateSettings({ autoCheckUpdates }) + Toast', async () => {
    await render();
    await click('auto-check-updates-toggle');
    expect(mocks.updateSettings).toHaveBeenCalledWith({ autoCheckUpdates: false });
    expect(mocks.showToast).toHaveBeenCalledWith('已关闭自动检查更新', 'info');
    expect(el('auto-check-updates-toggle').getAttribute('aria-checked')).toBe('false');

    await click('auto-check-updates-toggle');
    expect(mocks.updateSettings).toHaveBeenCalledWith({ autoCheckUpdates: true });
    expect(mocks.showToast).toHaveBeenCalledWith('已开启自动检查更新', 'info');
    expect(el('auto-check-updates-toggle').getAttribute('aria-checked')).toBe('true');
  });

  it('点击立即检查更新 → runUpdateCheck(true)；检查中按钮禁用并显示检查中', async () => {
    mocks.runUpdateCheck.mockImplementation(async () => {
      setSnapshot({ phase: 'checking' });
    });
    await render();
    await click('check-updates-button');
    expect(mocks.runUpdateCheck).toHaveBeenCalledWith(true);
    expect(el('check-updates-button').disabled).toBe(true);
    expect(el('check-updates-button').textContent).toContain('正在检查更新…');
  });

  it('已是最新：显示版本与上次检查时间（北京时间）', async () => {
    mocks.snapshot = makeSnapshot({
      phase: 'up-to-date',
      release: RELEASE,
      lastCheckAt: '2026-12-29T02:00:00.000Z',
    });
    await render();
    expect(container.querySelector('[data-testid="update-result-up-to-date"]')?.textContent).toBe(
      '已是最新版本 v1.3.0',
    );
    expect(container.querySelector('[data-testid="update-last-checked"]')?.textContent).toBe(
      '上次检查：2026-12-29 10:00（北京时间）',
    );
  });

  it('检查失败：显示可读错误与重试按钮，重试再次触发 runUpdateCheck', async () => {
    mocks.snapshot = makeSnapshot({
      phase: 'error',
      error: { code: 'NOT_FOUND', message: '还没有可用的 Release 版本，稍后再试', status: 404, retryAfterAt: null },
    });
    await render();
    const box = container.querySelector('[data-testid="update-result-error"]');
    expect(box?.textContent).toContain('检查更新失败');
    expect(box?.textContent).toContain('还没有可用的 Release 版本，稍后再试');
    await click('update-retry-button');
    expect(mocks.runUpdateCheck).toHaveBeenCalledWith(true);
  });

  it('发现新版本（非自动更新平台）：展示标题/时间/notes，主操作为「前往下载页」→ openExternal(release.htmlUrl)', async () => {
    mocks.snapshot = makeSnapshot({ phase: 'available', release: RELEASE, asset: ASSET });
    await render();
    const card = container.querySelector('[data-testid="update-result-available"]');
    expect(card?.textContent).toContain('发现新版本 v1.3.0');
    expect(card?.textContent).toContain('发布于北京时间 2026-12-29 10:00');
    expect(card?.textContent).toContain('starCheck v1.3.0');
    expect(container.querySelector('[data-testid="update-notes"]')?.textContent).toBe('### 更新\n- 在线检查更新');
    expect(has('update-download-button')).toBe(false);
    expect(el('update-open-release').textContent).toContain('前往下载页');
    expect(card?.textContent).toContain('当前平台不支持应用内自动更新');
    await click('update-open-release');
    expect(mocks.openExternal).toHaveBeenCalledWith(RELEASE.htmlUrl);
  });

  it('Android APK 资产：前往下载页优先打开 github.com 资产直链', async () => {
    const apk: UpdateAsset = {
      name: 'starCheck-1.3.0-android.apk',
      url: 'https://github.com/ASlien/starCheck/releases/download/v1.3.0/starCheck-1.3.0-android.apk',
      size: 30_000_000,
    };
    mocks.snapshot = makeSnapshot({ phase: 'available', release: RELEASE, asset: apk });
    await render();
    await click('update-open-release');
    expect(mocks.openExternal).toHaveBeenCalledWith(apk.url);
  });

  it('便携版提示：capability.portable=true → 展示便携版说明', async () => {
    mocks.capabilities.electron = true;
    mocks.capabilities.updater = true;
    mocks.getUpdateCapability.mockResolvedValue(
      ok({ canAutoUpdate: false, portable: true, platform: 'win32', version: '1.2.0' }),
    );
    mocks.snapshot = makeSnapshot({ phase: 'available', release: RELEASE, asset: ASSET });
    await render();
    expect(container.querySelector('[data-testid="update-result-available"]')?.textContent).toContain(
      '便携版不支持应用内自动更新',
    );
    expect(mocks.getUpdateCapability).toHaveBeenCalledTimes(1);
  });

  it('Windows 安装版：下载并安装 → 进度 → 取消 → 重启并安装', async () => {
    mocks.capabilities.electron = true;
    mocks.capabilities.updater = true;
    mocks.getUpdateCapability.mockResolvedValue(
      ok({ canAutoUpdate: true, portable: false, platform: 'win32', version: '1.2.0' }),
    );
    mocks.snapshot = makeSnapshot({ phase: 'available', release: RELEASE, asset: ASSET });
    await render();
    expect(has('update-download-button')).toBe(true);
    expect(has('update-open-release')).toBe(false);

    // 点击下载：downloadUpdate 收到三字段，进入下载中（进度条 + 取消按钮）
    let resolveDownload: ((value: Result<{ fileName: string; bytes: number }>) => void) | null = null;
    mocks.downloadUpdate.mockImplementation(
      () =>
        new Promise<Result<{ fileName: string; bytes: number }>>((resolve) => {
          resolveDownload = resolve;
        }),
    );
    await click('update-download-button');
    expect(mocks.downloadUpdate).toHaveBeenCalledWith({
      url: ASSET.url,
      fileName: ASSET.name,
      size: ASSET.size,
    });
    expect(has('update-progress')).toBe(true);
    expect(has('update-cancel-button')).toBe(true);
    expect(mocks.progressCb).not.toBeNull();

    // 主进程推送 50% 进度
    await act(async () => {
      mocks.progressCb!({ phase: 'downloading', received: 500, total: 1000 });
    });
    expect(el('update-progress').getAttribute('aria-valuenow')).toBe('50');
    expect(container.querySelector('[data-testid="update-progress-text"]')?.textContent).toBe(
      '已下载 500 B / 1000 B（50%）',
    );

    // 取消 → cancelUpdateDownload；进度回调推送 cancelled 回到待下载状态
    await click('update-cancel-button');
    expect(mocks.cancelUpdateDownload).toHaveBeenCalledTimes(1);
    await act(async () => {
      mocks.progressCb!({ phase: 'cancelled', received: 500, total: 1000 });
    });
    expect(has('update-download-button')).toBe(true);
    expect(container.querySelector('[data-testid="update-notice"]')?.textContent).toBe('已取消下载更新包。');

    // 再次下载并完成 → 重启并安装 → installUpdate
    mocks.downloadUpdate.mockResolvedValue(ok({ fileName: ASSET.name, bytes: 1000 }));
    await click('update-download-button');
    expect(has('update-install-button')).toBe(true);
    await click('update-install-button');
    expect(mocks.installUpdate).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[data-testid="update-installing"]')?.textContent).toBe('正在重启安装…');
    expect(resolveDownload).not.toBeNull();
  });

  it('下载失败：回到待下载并显示可读提示；安装失败：回到「重启并安装」并提示', async () => {
    mocks.capabilities.electron = true;
    mocks.capabilities.updater = true;
    mocks.getUpdateCapability.mockResolvedValue(
      ok({ canAutoUpdate: true, portable: false, platform: 'win32', version: '1.2.0' }),
    );
    mocks.snapshot = makeSnapshot({ phase: 'available', release: RELEASE, asset: ASSET });
    await render();

    mocks.downloadUpdate.mockResolvedValue({
      ok: false,
      error: { code: 'NETWORK_ERROR', message: '更新包下载失败，请检查网络后重试', status: null, retryAfterAt: null },
    });
    await click('update-download-button');
    expect(has('update-download-button')).toBe(true);
    expect(container.querySelector('[data-testid="update-notice"]')?.textContent).toBe(
      '更新包下载失败，请检查网络后重试',
    );

    mocks.downloadUpdate.mockResolvedValue(ok({ fileName: ASSET.name, bytes: 1000 }));
    await click('update-download-button');
    expect(has('update-install-button')).toBe(true);
    mocks.installUpdate.mockResolvedValue({
      ok: false,
      error: { code: 'PLATFORM_ERROR', message: '无法启动安装程序', status: null, retryAfterAt: null },
    });
    await click('update-install-button');
    expect(has('update-install-button')).toBe(true);
    expect(container.querySelector('[data-testid="update-notice"]')?.textContent).toBe(
      '启动安装程序失败，请前往下载页手动下载安装。',
    );
  });

  it('英文界面文案（en-US）', async () => {
    setLocale('en-US');
    mocks.snapshot = makeSnapshot({ phase: 'available', release: RELEASE, asset: null });
    await render();
    expect(container.querySelector('#settings-update-title')?.textContent).toBe('Updates');
    expect(el('auto-check-updates-toggle').getAttribute('aria-label')).toBe('Check for updates automatically');
    expect(el('check-updates-button').textContent).toContain('Check for updates');
    expect(container.querySelector('[data-testid="update-result-available"]')?.textContent).toContain(
      'New version v1.3.0 is available',
    );
    expect(el('update-open-release').textContent).toContain('Open download page');
  });
});
