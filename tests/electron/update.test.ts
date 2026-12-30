import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * v1.5 增量：在线自动更新（Electron 主进程 + preload）静态/行为校验。
 * - 不依赖 electron 二进制：用最小 electron mock 加载 main.cjs / preload.cjs；
 * - 不发起真实网络请求：net.fetch 为 vi.fn()；
 * - 覆盖：新通道集合、URL/文件名/大小白名单、无 shell 拼接注入、下载流式落盘与进度推送。
 */

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const MAIN_PATH = path.join(ROOT, 'electron', 'main.cjs');
const PRELOAD_PATH = path.join(ROOT, 'electron', 'preload.cjs');

const mainSrc = fs.readFileSync(MAIN_PATH, 'utf8');
const preloadSrc = fs.readFileSync(PRELOAD_PATH, 'utf8');

type Listener = (...args: any[]) => void;
type Handler = (event: unknown, ...args: unknown[]) => unknown;

/** 7 条冻结通道 + v1.4 四条 + v1.5 四条（additive） */
const FROZEN_INVOKE_CHANNELS = [
  'starcheck:app-info',
  'starcheck:open-external',
  'starcheck:http',
  'starcheck:secure-get',
  'starcheck:secure-set',
  'starcheck:secure-remove',
];
const V14_CHANNELS = [
  'starcheck:tray-get',
  'starcheck:tray-set',
  'starcheck:autolaunch-get',
  'starcheck:autolaunch-set',
];
const UPDATE_CHANNELS = [
  'starcheck:update-capability',
  'starcheck:update-download',
  'starcheck:update-install',
  'starcheck:update-cancel',
];

const UNCAUGHT_BASELINE = [
  process.listeners('uncaughtException').length,
  process.listeners('unhandledRejection').length,
];

interface Harness {
  handlers: Map<string, Handler>;
  sendChannels: string[];
  appListeners: Map<string, Listener[]>;
  bridge: Record<string, any>;
  invokeCalls: Array<{ channel: string; args: unknown[] }>;
  quit: ReturnType<typeof vi.fn>;
  netFetch: ReturnType<typeof vi.fn>;
  electron: any;
  tempDir: string;
  userDataDir: string;
  progressListeners: Listener[];
  removeListenerCalls: Array<{ channel: string }>;
}

const createdDirs: string[] = [];

afterEach(() => {
  for (const dir of createdDirs.splice(0)) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
});

function createHarness(opts: { packaged?: boolean } = {}): Harness {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'starcheck-update-temp-'));
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'starcheck-update-ud-'));
  createdDirs.push(tempDir, userDataDir);

  const handlers = new Map<string, Handler>();
  const sendChannels: string[] = [];
  const appListeners = new Map<string, Listener[]>();
  const progressListeners: Listener[] = [];
  const removeListenerCalls: Array<{ channel: string }> = [];
  const invokeCalls: Array<{ channel: string; args: unknown[] }> = [];

  const netFetch = vi.fn();

  const app = {
    isPackaged: opts.packaged === true,
    getVersion: () => '1.2.0',
    getPath: (name: string) => (name === 'temp' ? tempDir : userDataDir),
    quit: vi.fn(),
    exit: vi.fn(),
    on: (ev: string, fn: Listener) => {
      const arr = appListeners.get(ev) ?? [];
      arr.push(fn);
      appListeners.set(ev, arr);
    },
    whenReady: () => Promise.resolve(),
    requestSingleInstanceLock: () => true,
    getLoginItemSettings: () => ({ openAtLogin: false }),
    setLoginItemSettings: () => undefined,
  };

  class MockBrowserWindow {
    webContents = { setWindowOpenHandler: vi.fn(), on: vi.fn(), send: vi.fn(), isDestroyed: () => false };
    on(): void {
      /* no-op */
    }
    once(): void {
      /* no-op */
    }
    isDestroyed(): boolean {
      return false;
    }
    isVisible(): boolean {
      return true;
    }
    isMinimized(): boolean {
      return false;
    }
    show(): void {
      /* no-op */
    }
    hide(): void {
      /* no-op */
    }
    focus(): void {
      /* no-op */
    }
    restore(): void {
      /* no-op */
    }
    async loadURL(): Promise<void> {
      /* no-op */
    }
    static getAllWindows(): MockBrowserWindow[] {
      return [];
    }
  }

  const electron = {
    app,
    BrowserWindow: MockBrowserWindow,
    Tray: function () {
      return {
        setToolTip: vi.fn(),
        isDestroyed: () => false,
        destroy: vi.fn(),
        on: vi.fn(),
        popUpContextMenu: vi.fn(),
      };
    },
    Menu: { buildFromTemplate: (tpl: unknown) => tpl },
    nativeImage: { createFromPath: () => ({ isEmpty: () => true }) },
    ipcMain: {
      handle: (ch: string, fn: Handler) => handlers.set(ch, fn),
      on: (ch: string) => sendChannels.push(ch),
    },
    dialog: { showMessageBox: vi.fn(async () => ({ response: 2, checkboxChecked: false })) },
    shell: { openExternal: vi.fn() },
    safeStorage: { isEncryptionAvailable: () => false },
    session: { defaultSession: { setPermissionRequestHandler: vi.fn() } },
    protocol: { registerSchemesAsPrivileged: vi.fn(), handle: vi.fn() },
    net: { fetch: netFetch },
  };

  return {
    handlers,
    sendChannels,
    appListeners,
    bridge: {},
    invokeCalls,
    quit: app.quit,
    netFetch,
    electron,
    tempDir,
    userDataDir,
    progressListeners,
    removeListenerCalls,
  };
}

const Module = require('node:module') as unknown as {
  _load: (request: string, parent: unknown, isMain: boolean) => unknown;
};

function withElectronMock<T>(electron: unknown, fn: () => T): T {
  const original = Module._load;
  Module._load = function (request: string, parent: unknown, isMain: boolean) {
    if (request === 'electron') return electron;
    return original.apply(this, [request, parent, isMain]);
  };
  try {
    return fn();
  } finally {
    Module._load = original;
  }
}

function cleanExtraProcessListeners(): void {
  const emitter = process as unknown as NodeJS.EventEmitter;
  const targets: Array<['uncaughtException' | 'unhandledRejection', number]> = [
    ['uncaughtException', UNCAUGHT_BASELINE[0] ?? 0],
    ['unhandledRejection', UNCAUGHT_BASELINE[1] ?? 0],
  ];
  for (const [ev, baseline] of targets) {
    const all = emitter.listeners(ev);
    for (const fn of all.slice(baseline)) emitter.removeListener(ev, fn as (...args: unknown[]) => void);
  }
}

async function loadMain(h: Harness): Promise<void> {
  cleanExtraProcessListeners();
  delete require.cache[MAIN_PATH];
  withElectronMock(h.electron, () => require(MAIN_PATH));
  await new Promise<void>((resolve) => setImmediate(resolve));
}

function loadPreload(h: Harness): void {
  const ipcRenderer = {
    invoke: (channel: string, ...args: unknown[]) => {
      h.invokeCalls.push({ channel, args });
      const handler = h.handlers.get(channel);
      if (!handler) return Promise.resolve({ ok: false, error: { code: 'PLATFORM_ERROR' } });
      return Promise.resolve(handler({ sender: { isDestroyed: () => false, send: vi.fn() } }, ...args));
    },
    send: vi.fn(),
    on: (channel: string, listener: Listener) => {
      if (channel === 'starcheck:update-progress') h.progressListeners.push(listener);
    },
    removeListener: (channel: string) => {
      h.removeListenerCalls.push({ channel });
    },
  };
  const electron = {
    contextBridge: {
      exposeInMainWorld: (_key: string, value: Record<string, any>) => {
        h.bridge = value;
      },
    },
    ipcRenderer,
  };
  delete require.cache[PRELOAD_PATH];
  withElectronMock(electron, () => require(PRELOAD_PATH));
}

async function call(h: Harness, channel: string, ...args: unknown[]): Promise<any> {
  const handler = h.handlers.get(channel);
  expect(handler, `channel ${channel} must be registered`).toBeDefined();
  return await handler!({ sender: { isDestroyed: () => false, send: vi.fn() } }, ...args);
}

/** 临时改写 process.platform（测试结束恢复），用于模拟 Windows 安装版。 */
async function withPlatform<T>(value: string, fn: () => Promise<T>): Promise<T> {
  const descriptor = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { value, configurable: true });
  try {
    return await fn();
  } finally {
    if (descriptor) Object.defineProperty(process, 'platform', descriptor);
  }
}

const GOOD_URL =
  'https://github.com/ASlien/starCheck/releases/download/v1.3.0/starCheck-1.3.0-win-x64-setup.exe';

describe('v1.5 更新通道：additive 且与 preload 一一对应', () => {
  it('main 注册 7 冻结 + 4（v1.4）+ 4（v1.5）通道；仅 http-abort 走 ipcMain.on', async () => {
    const h = createHarness();
    await loadMain(h);
    expect([...h.handlers.keys()].sort()).toEqual(
      [...FROZEN_INVOKE_CHANNELS, ...V14_CHANNELS, ...UPDATE_CHANNELS].sort(),
    );
    expect(h.sendChannels).toEqual(['starcheck:http-abort']);
    for (const ch of UPDATE_CHANNELS) {
      expect(mainSrc, `main missing ${ch}`).toContain(`'${ch}'`);
      expect(preloadSrc, `preload missing ${ch}`).toContain(`'${ch}'`);
    }
    // 进度推送通道名两侧一致
    expect(mainSrc).toContain("'starcheck:update-progress'");
    expect(preloadSrc).toContain("'starcheck:update-progress'");
  });

  it('preload 暴露 5 项更新桥签名；零参数通道不透传参数', async () => {
    const h = createHarness();
    await loadMain(h);
    loadPreload(h);
    for (const fn of ['updateCapability', 'updateDownload', 'updateInstall', 'updateCancel', 'onUpdateProgress']) {
      expect(typeof h.bridge[fn], fn).toBe('function');
    }
    expect(await h.bridge.updateCapability()).toEqual({
      ok: true,
      data: { canAutoUpdate: false, portable: false, platform: process.platform, version: '1.2.0' },
    });
    expect(await h.bridge.updateCancel()).toEqual({ ok: true, data: null });
    expect(await h.bridge.updateInstall()).toMatchObject({ ok: false, error: { code: 'PLATFORM_ERROR' } });
    expect(h.invokeCalls.map((c) => c.channel)).toEqual([
      'starcheck:update-capability',
      'starcheck:update-cancel',
      'starcheck:update-install',
    ]);
    expect(h.invokeCalls.every((c) => c.args.length === 0)).toBe(true);
  });

  it('onUpdateProgress：只透传白名单字段并返回取消订阅函数', async () => {
    const h = createHarness();
    await loadMain(h);
    loadPreload(h);
    const received: unknown[] = [];
    const unsubscribe = h.bridge.onUpdateProgress((p: unknown) => received.push(p));
    expect(h.progressListeners).toHaveLength(1);
    const listener = h.progressListeners[0]!;
    listener(null, { phase: 'downloading', received: 10, total: 100, extra: 'drop-me', path: 'C:\\evil' });
    listener(null, { phase: 'hacked', received: 1, total: 2 });
    listener(null, null);
    listener(null, { phase: 'error', received: 'x', total: NaN, error: 'download-failed' });
    expect(received).toEqual([
      { phase: 'downloading', received: 10, total: 100 },
      { phase: 'error', received: 0, total: 0, error: 'download-failed' },
    ]);
    expect(typeof unsubscribe).toBe('function');
    unsubscribe();
    expect(h.removeListenerCalls).toEqual([{ channel: 'starcheck:update-progress' }]);
    // 非函数入参 → 安全 no-op
    expect(typeof h.bridge.onUpdateProgress(null)).toBe('function');
  });
});

describe('v1.5 update-capability：平台/形态判定', () => {
  it('未打包（dev）→ canAutoUpdate=false、portable=false', async () => {
    const h = createHarness({ packaged: false });
    await loadMain(h);
    expect(await call(h, 'starcheck:update-capability')).toEqual({
      ok: true,
      data: { canAutoUpdate: false, portable: false, platform: process.platform, version: '1.2.0' },
    });
  });

  it('Windows 打包版 → canAutoUpdate=true；注入 PORTABLE_EXECUTABLE_DIR → portable=true 且不可自动更新', async () => {
    const savedPortable = process.env.PORTABLE_EXECUTABLE_DIR;
    const savedPortableFile = process.env.PORTABLE_EXECUTABLE_FILE;
    try {
      delete process.env.PORTABLE_EXECUTABLE_DIR;
      delete process.env.PORTABLE_EXECUTABLE_FILE;
      await withPlatform('win32', async () => {
        const h = createHarness({ packaged: true });
        await loadMain(h);
        expect(await call(h, 'starcheck:update-capability')).toEqual({
          ok: true,
          data: { canAutoUpdate: true, portable: false, platform: 'win32', version: '1.2.0' },
        });
      });

      process.env.PORTABLE_EXECUTABLE_DIR = 'C:\\fake\\portable';
      await withPlatform('win32', async () => {
        const h = createHarness({ packaged: true });
        await loadMain(h);
        expect(await call(h, 'starcheck:update-capability')).toEqual({
          ok: true,
          data: { canAutoUpdate: false, portable: true, platform: 'win32', version: '1.2.0' },
        });
      });
    } finally {
      if (savedPortable === undefined) delete process.env.PORTABLE_EXECUTABLE_DIR;
      else process.env.PORTABLE_EXECUTABLE_DIR = savedPortable;
      if (savedPortableFile === undefined) delete process.env.PORTABLE_EXECUTABLE_FILE;
      else process.env.PORTABLE_EXECUTABLE_FILE = savedPortableFile;
    }
  });

  it('macOS / linux 打包版 → canAutoUpdate=false（不做未签名 Squirrel 更新尝试）', async () => {
    for (const platform of ['darwin', 'linux']) {
      await withPlatform(platform, async () => {
        const h = createHarness({ packaged: true });
        await loadMain(h);
        const res = await call(h, 'starcheck:update-capability');
        expect(res.data.canAutoUpdate, platform).toBe(false);
        expect(res.data.platform, platform).toBe(platform);
      });
    }
  });
});

describe('v1.5 update-download：URL / 文件名 / 大小严格白名单', () => {
  it('非白名单 URL（http / 其他主机 / 带凭证 / 非 443 端口）→ UNSAFE_URL 或 VALIDATION_ERROR，且不发起 net.fetch', async () => {
    await withPlatform('win32', async () => {
      const h = createHarness({ packaged: true });
      await loadMain(h);
      const badUrls = [
        'http://github.com/ASlien/starCheck/releases/download/v1.3.0/a.exe',
        'https://evil.example/a.exe',
        'https://github.com.evil.example/a.exe',
        'https://user:pass@github.com/a.exe',
        'https://github.com:8443/a.exe',
        'file:///C:/Windows/System32/cmd.exe',
        '',
        null,
      ];
      for (const url of badUrls) {
        const res = await call(h, 'starcheck:update-download', {
          url,
          fileName: 'starCheck-1.3.0-win-x64-setup.exe',
          size: 1024,
          route: 'direct',
          proxy: '',
        });
        expect(res.ok, String(url)).toBe(false);
        expect(['UNSAFE_URL', 'VALIDATION_ERROR']).toContain(res.error.code);
      }
      expect(h.netFetch).not.toHaveBeenCalled();
    });
  });

  it('非法文件名（路径穿越 / 分隔符 / 非 .exe / 超长 / 空）→ VALIDATION_ERROR', async () => {
    await withPlatform('win32', async () => {
      const h = createHarness({ packaged: true });
      await loadMain(h);
      const badNames = [
        '../evil.exe',
        '..\\evil.exe',
        'sub/dir.exe',
        'sub\\dir.exe',
        'C:\\Windows\\System32\\cmd.exe',
        'starCheck-1.3.0-win-x64-setup.txt',
        'starCheck-1.3.0-win-x64-setup.exe.part',
        '.exe',
        '-evil.exe',
        '',
        `${'a'.repeat(200)}.exe`,
        null,
        123,
      ];
      for (const fileName of badNames) {
        const res = await call(h, 'starcheck:update-download', {
          url: GOOD_URL,
          fileName,
          size: 1024,
          route: 'direct',
          proxy: '',
        });
        expect(res.ok, String(fileName)).toBe(false);
        expect(res.error.code, String(fileName)).toBe('VALIDATION_ERROR');
      }
      expect(h.netFetch).not.toHaveBeenCalled();
    });
  });

  it('非法 size（0 / 负数 / NaN / 超 300MB / 非数字）与额外字段 → VALIDATION_ERROR', async () => {
    await withPlatform('win32', async () => {
      const h = createHarness({ packaged: true });
      await loadMain(h);
      const fileName = 'starCheck-1.3.0-win-x64-setup.exe';
      for (const size of [0, -1, Number.NaN, Infinity, 300 * 1024 * 1024 + 1, '1024', null]) {
        const res = await call(h, 'starcheck:update-download', { url: GOOD_URL, fileName, size, route: 'direct', proxy: '' });
        expect(res.ok, String(size)).toBe(false);
        expect(res.error.code).toBe('VALIDATION_ERROR');
      }
      for (const payload of [
        { url: GOOD_URL, fileName, size: 1024, route: 'direct', proxy: '', path: 'C:\\evil.exe' },
        { url: GOOD_URL, fileName, size: 1024, route: 'direct', proxy: '', args: ['/S'] },
        { url: GOOD_URL, fileName, size: 1024, route: 'direct', proxy: '', command: 'calc.exe' },
        { url: GOOD_URL, fileName, route: 'direct', proxy: '' },
        null,
        [],
        'x',
      ]) {
        const res = await call(h, 'starcheck:update-download', payload);
        expect(res.ok, JSON.stringify(payload)).toBe(false);
        expect(res.error.code).toBe('VALIDATION_ERROR');
      }
      expect(h.netFetch).not.toHaveBeenCalled();
    });
  });

  it('preload 侧同样拦截：额外字段/类型错误直接 VALIDATION_ERROR，不发出 IPC', async () => {
    const h = createHarness();
    await loadMain(h);
    loadPreload(h);
    for (const payload of [
      { url: GOOD_URL, fileName: 'a.exe', size: 1, route: 'direct', proxy: '', path: 'C:\\evil.exe' },
      { url: GOOD_URL, fileName: 123, size: 1, route: 'direct', proxy: '' },
      { url: 1, fileName: 'a.exe', size: 1, route: 'direct', proxy: '' },
      { url: GOOD_URL, fileName: 'a.exe', size: '1', route: 'direct', proxy: '' },
      { url: GOOD_URL, fileName: 'a.exe', size: Number.NaN, route: 'direct', proxy: '' },
      // v1.1.4：route / proxy 必须为字符串
      { url: GOOD_URL, fileName: 'a.exe', size: 1 },
      { url: GOOD_URL, fileName: 'a.exe', size: 1, route: 'direct' },
      { url: GOOD_URL, fileName: 'a.exe', size: 1, route: 'direct', proxy: 1 },
      { url: GOOD_URL, fileName: 'a.exe', size: 1, route: 1, proxy: '' },
      { url: GOOD_URL, fileName: 'a.exe', size: 1, route: 'direct', proxy: null },
      null,
      [],
    ]) {
      const res = await h.bridge.updateDownload(payload);
      expect(res, JSON.stringify(payload)).toMatchObject({ ok: false, error: { code: 'VALIDATION_ERROR' } });
    }
    expect(h.invokeCalls).toHaveLength(0);
  });

  it('preload 侧合法 payload：原样透传 url / fileName / size / route / proxy 五个字段', async () => {
    const h = createHarness();
    await loadMain(h);
    loadPreload(h);
    const res = await h.bridge.updateDownload({
      url: GOOD_URL,
      fileName: 'starCheck-1.3.0-win-x64-setup.exe',
      size: 1024,
      route: 'proxy',
      proxy: 'https://gh-proxy.com/',
    });
    expect(h.invokeCalls).toHaveLength(1);
    expect(h.invokeCalls[0]!.channel).toBe('starcheck:update-download');
    expect(h.invokeCalls[0]!.args[0]).toEqual({
      url: GOOD_URL,
      fileName: 'starCheck-1.3.0-win-x64-setup.exe',
      size: 1024,
      route: 'proxy',
      proxy: 'https://gh-proxy.com/',
    });
    // 未打包环境（本用例）：下载能力不可用 → PLATFORM_ERROR
    expect(res).toMatchObject({ ok: false, error: { code: 'PLATFORM_ERROR' } });
  });

  it('非自动更新形态（dev / 便携版 / 非 Windows）→ PLATFORM_ERROR，不下载', async () => {
    const h = createHarness({ packaged: false });
    await loadMain(h);
    const res = await call(h, 'starcheck:update-download', {
      url: GOOD_URL,
      fileName: 'starCheck-1.3.0-win-x64-setup.exe',
      size: 1024,
      route: 'direct',
      proxy: '',
    });
    expect(res).toMatchObject({ ok: false, error: { code: 'PLATFORM_ERROR' } });
    expect(h.netFetch).not.toHaveBeenCalled();
  });
});

describe('v1.5 update-download → update-install：流式落盘、进度推送与安全约束', () => {
  it('成功下载：写入 temp/starCheck-update/<name>，推送 downloading/downloaded，返回 { fileName, bytes }', async () => {
    await withPlatform('win32', async () => {
      const h = createHarness({ packaged: true });
      await loadMain(h);
      const chunks = [new Uint8Array([1, 2, 3]), new Uint8Array([4, 5])];
      let index = 0;
      const reader = {
        read: async () => (index < chunks.length ? { done: false, value: chunks[index++] } : { done: true, value: undefined }),
      };
      h.netFetch.mockResolvedValue({
        ok: true,
        status: 200,
        headers: { get: () => '5' },
        body: { getReader: () => reader },
      });

      const sent: Array<Record<string, unknown>> = [];
      const sender = { isDestroyed: () => false, send: vi.fn((_ch: string, payload: Record<string, unknown>) => sent.push(payload)) };
      const handler = h.handlers.get('starcheck:update-download')!;
      const fileName = 'starCheck-1.3.0-win-x64-setup.exe';
      const res = await handler({ sender }, { url: GOOD_URL, fileName, size: 5, route: 'direct', proxy: '' });

      expect(res).toEqual({ ok: true, data: { fileName, bytes: 5 } });
      expect(h.netFetch).toHaveBeenCalledTimes(1);
      const [url, init] = h.netFetch.mock.calls[0]! as [string, { method: string; redirect: string; signal: unknown }];
      expect(url).toBe(GOOD_URL);
      expect(init.method).toBe('GET');
      expect(init.redirect).toBe('follow');
      expect(init.signal).toBeDefined();

      const dir = path.join(h.tempDir, 'starCheck-update');
      const finalPath = path.join(dir, fileName);
      expect(fs.existsSync(finalPath)).toBe(true);
      expect([...fs.readFileSync(finalPath)]).toEqual([1, 2, 3, 4, 5]);
      expect(fs.existsSync(`${finalPath}.part`)).toBe(false);

      const phases = sent.map((p) => p.phase);
      expect(phases[0]).toBe('downloading');
      expect(phases[phases.length - 1]).toBe('downloaded');
      // v1.1.4：每次进度推送都带当前线路标签（直连 = 'GitHub'）
      expect(sent[sent.length - 1]).toEqual({ phase: 'downloaded', received: 5, total: 5, route: 'GitHub' });
    });
  });

  it('下载失败（HTTP 非 200）→ NETWORK_ERROR、清理 .part、推送 error 进度', async () => {
    await withPlatform('win32', async () => {
      const h = createHarness({ packaged: true });
      await loadMain(h);
      h.netFetch.mockResolvedValue({ ok: false, status: 502, headers: { get: () => null }, body: null });
      const sent: Array<Record<string, unknown>> = [];
      const sender = { isDestroyed: () => false, send: vi.fn((_ch: string, payload: Record<string, unknown>) => sent.push(payload)) };
      const handler = h.handlers.get('starcheck:update-download')!;
      const fileName = 'starCheck-1.3.0-win-x64-setup.exe';
      const res = await handler({ sender }, { url: GOOD_URL, fileName, size: 5, route: 'direct', proxy: '' });

      expect(res).toMatchObject({ ok: false, error: { code: 'NETWORK_ERROR' } });
      const dir = path.join(h.tempDir, 'starCheck-update');
      expect(fs.existsSync(path.join(dir, `${fileName}.part`))).toBe(false);
      expect(fs.existsSync(path.join(dir, fileName))).toBe(false);
      expect(sent[sent.length - 1]!.phase).toBe('error');
      // 失败后未记录已下载安装包 → install 仍拒绝
      expect(await call(h, 'starcheck:update-install')).toMatchObject({ ok: false, error: { code: 'PLATFORM_ERROR' } });
    });
  });

  it('未下载即 install → PLATFORM_ERROR，不 spawn 任何进程', async () => {
    const h = createHarness();
    await loadMain(h);
    expect(await call(h, 'starcheck:update-install')).toMatchObject({ ok: false, error: { code: 'PLATFORM_ERROR' } });
    expect(h.quit).not.toHaveBeenCalled();
  });
});

describe('v1.5 静态安全约束：无 shell 拼接、无任意路径、无新依赖', () => {
  it('安装仅 spawn(filePath, [\'/S\']) 且 detached/stdio ignore；不出现 shell:true / exec / execSync', () => {
    expect(mainSrc).toContain("spawn(filePath, ['/S'], { detached: true, stdio: 'ignore' })");
    expect(mainSrc).not.toMatch(/shell:\s*true/);
    expect(mainSrc).not.toMatch(/\bexecSync\s*\(/);
    expect(mainSrc).not.toMatch(/\bexec\s*\(/);
    expect(mainSrc).not.toMatch(/execFile\s*\(/);
    // install 通道零参数：handler 不读取 payload
    expect(mainSrc).toMatch(/ipcMain\.handle\(CH\.updateInstall, async \(\) => \{/);
    expect(mainSrc).toMatch(/ipcMain\.handle\(CH\.updateCapability, \(\) => ok\(updateCapabilityInfo\(\)\)\)/);
    expect(mainSrc).toMatch(/ipcMain\.handle\(CH\.updateCancel, \(\) => \{/);
  });

  it('更新下载 URL 校验复用 parseAllowedUrl + UPDATE_HOST_ALLOWLIST；文件名白名单为 .exe 单段', () => {
    expect(mainSrc).toMatch(/const UPDATE_HOST_ALLOWLIST = \['github\.com', 'objects\.githubusercontent\.com', 'release-assets\.githubusercontent\.com'\]/);
    expect(mainSrc).toMatch(/const UPDATE_FILE_NAME_RE = \/\^\[A-Za-z0-9\]\[A-Za-z0-9\._-\]\*\\\.exe\$\/i;/);
    expect(mainSrc).toContain('parseAllowedUrl(payload.url, UPDATE_HOST_ALLOWLIST)');
    expect(mainSrc).toContain("isStrictObject(payload, ['url', 'fileName', 'size', 'route', 'proxy'])");
    // 临时目录固定为 temp/starCheck-update，最终路径经 path.resolve + dirname 校验
    expect(mainSrc).toContain("const UPDATE_DIR_NAME = 'starCheck-update'");
    expect(mainSrc).toMatch(/path\.dirname\(filePath\) !== dir/);
    // 退出走真正退出路径（isQuitting 置位，避免首次关闭提示 / 托盘拦截）
    expect(mainSrc).toMatch(/isQuitting = true;[\s\S]{0,200}app\.quit\(\)/);
  });

  it('v1.1.4：线路常量、代理预设与探测参数（不内置已退役的 ghfast.top）', () => {
    expect(mainSrc).toContain("const UPDATE_ROUTES = ['auto', 'direct', 'proxy']");
    expect(mainSrc).toContain("const UPDATE_PROXY_PRESETS = ['https://gh-proxy.com/', 'https://gh-proxy.org/']");
    expect(mainSrc).toContain('const UPDATE_PROBE_BYTES = 256 * 1024');
    expect(mainSrc).toContain('const UPDATE_PROBE_TIMEOUT_MS = 6000');
    expect(mainSrc).not.toContain('ghfast');
    expect(mainSrc).toContain('function normalizeProxyPrefix(raw)');
    expect(mainSrc).toContain('function buildRouteCandidates(originalUrl, route, proxy)');
    // 代理 URL 只由「合法 https 前缀 + 已校验原始 URL」拼接
    expect(mainSrc).toContain('return `${normalized}${githubUrl}`;');
  });

  it('preload 侧严格字段白名单；不把 ipcRenderer 暴露给 renderer', () => {
    expect(preloadSrc).toContain("hasOnlyKeys(payload, ['url', 'fileName', 'size', 'route', 'proxy'])");
    expect(preloadSrc).toMatch(/updateCapability\(\) \{\s*return invoke\(CH\.updateCapability\);/);
    expect(preloadSrc).toMatch(/updateInstall\(\) \{\s*return invoke\(CH\.updateInstall\);/);
    expect(preloadSrc).toMatch(/updateCancel\(\) \{\s*return invoke\(CH\.updateCancel\);/);
    expect(preloadSrc).not.toMatch(/exposeInMainWorld\([^)]*ipcRenderer/);
    expect(preloadSrc.match(/exposeInMainWorld\s*\(/g) ?? []).toHaveLength(1);
  });

  it('package.json 不引入运行时更新依赖（无 electron-updater 等），build.files 仍排除 node_modules', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as {
      version: string;
      dependencies: Record<string, string>;
      build: { files: string[] };
    };
    expect(pkg.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(Object.keys(pkg.dependencies)).toEqual([
      '@capacitor/android',
      '@capacitor/app',
      '@capacitor/browser',
      '@capacitor/core',
      '@capacitor/preferences',
      'react',
      'react-dom',
    ]);
    expect(pkg.build.files).toContain('!node_modules/**/*');
    expect(JSON.stringify(pkg)).not.toContain('electron-updater');
  });
});
