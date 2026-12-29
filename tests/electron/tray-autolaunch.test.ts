import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const MAIN_PATH = path.join(ROOT, 'electron', 'main.cjs');
const PRELOAD_PATH = path.join(ROOT, 'electron', 'preload.cjs');

type Listener = (...args: any[]) => void;
type Handler = (event: unknown, ...args: unknown[]) => unknown;

interface MockTray {
  image: unknown;
  destroyed: boolean;
  toolTip: string;
  listeners: Map<string, Listener[]>;
  menus: unknown[];
  setToolTip(t: string): void;
  isDestroyed(): boolean;
  destroy(): void;
  on(ev: string, fn: Listener): void;
  popUpContextMenu(menu: unknown): void;
}

interface MockWindow {
  listeners: Map<string, Listener[]>;
  hidden: boolean;
  minimized: boolean;
  focused: boolean;
  shown: boolean;
  destroyed: boolean;
  on(ev: string, fn: Listener): void;
  once(ev: string, fn: Listener): void;
  isDestroyed(): boolean;
  isVisible(): boolean;
  isMinimized(): boolean;
  show(): void;
  hide(): void;
  focus(): void;
  restore(): void;
  loadURL(): Promise<void>;
  webContents: {
    setWindowOpenHandler(): void;
    on(): void;
  };
}

interface HarnessOptions {
  exeIcon?: boolean;
  fallbackIcon?: boolean;
  loginWriteEffective?: boolean;
  initialLogin?: boolean;
  userData?: string;
  closePromptDismissed?: boolean;
}

interface Harness {
  handlers: Map<string, Handler>;
  sendChannels: string[];
  appListeners: Map<string, Listener[]>;
  trays: MockTray[];
  windows: MockWindow[];
  login: { openAtLogin: boolean; writes: number; lastArg: unknown };
  quit: ReturnType<typeof vi.fn>;
  bridge: Record<string, any>;
  invokeCalls: Array<{ channel: string; args: unknown[] }>;
  createTray: (image: unknown) => MockTray;
  dialog: { showMessageBox: ReturnType<typeof vi.fn> };
  userDataDir: string;
}

const createdUserDataDirs: string[] = [];

afterEach(() => {
  for (const dir of createdUserDataDirs.splice(0)) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
});

/** 7 条冻结通道：6 条 invoke + 1 条 send（http-abort） */
const FROZEN_INVOKE_CHANNELS = [
  'starcheck:app-info',
  'starcheck:open-external',
  'starcheck:http',
  'starcheck:secure-get',
  'starcheck:secure-set',
  'starcheck:secure-remove',
];
const FROZEN_SEND_CHANNELS = ['starcheck:http-abort'];

const NEW_CHANNELS = [
  'starcheck:tray-get',
  'starcheck:tray-set',
  'starcheck:autolaunch-get',
  'starcheck:autolaunch-set',
  // v1.5 增量：在线自动更新 4 条受控通道（additive；进度推送走 webContents.send，不注册 ipcMain handler）
  'starcheck:update-capability',
  'starcheck:update-download',
  'starcheck:update-install',
  'starcheck:update-cancel',
];

const UNCAUGHT_BASELINE = [
  process.listeners('uncaughtException').length,
  process.listeners('unhandledRejection').length,
];

function createMockTray(image: unknown): MockTray {
  const t: MockTray = {
    image,
    destroyed: false,
    toolTip: '',
    listeners: new Map(),
    menus: [],
    setToolTip(v: string) {
      t.toolTip = v;
    },
    isDestroyed() {
      return t.destroyed;
    },
    destroy() {
      t.destroyed = true;
    },
    on(ev: string, fn: Listener) {
      const arr = t.listeners.get(ev) ?? [];
      arr.push(fn);
      t.listeners.set(ev, arr);
    },
    popUpContextMenu(menu: unknown) {
      t.menus.push(menu);
    },
  };
  return t;
}

function createHarness(opts: HarnessOptions = {}): Harness {
  const exeIcon = opts.exeIcon ?? true;
  const fallbackIcon = opts.fallbackIcon ?? true;
  const loginWriteEffective = opts.loginWriteEffective ?? true;
  const handlers = new Map<string, Handler>();
  const sendChannels: string[] = [];
  const appListeners = new Map<string, Listener[]>();
  const trays: MockTray[] = [];
  const windows: MockWindow[] = [];
  const login = { openAtLogin: opts.initialLogin ?? false, writes: 0, lastArg: null as unknown };
  const userDataDir =
    opts.userData ?? fs.mkdtempSync(path.join(os.tmpdir(), 'starcheck-close-prompt-'));
  if (!opts.userData) createdUserDataDirs.push(userDataDir);
  if (opts.closePromptDismissed !== false) {
    fs.writeFileSync(
      path.join(userDataDir, 'close-prompt.json'),
      JSON.stringify({ dismissed: true }),
      'utf8',
    );
  }
  const showMessageBox = vi.fn(async () => ({ response: 2, checkboxChecked: false }));
  const createTray = (image: unknown) => {
    const t = createMockTray(image);
    trays.push(t);
    return t;
  };

  const app = {
    isPackaged: false,
    getVersion: () => '1.1.0',
    getPath: () => userDataDir,
    quit: vi.fn(),
    exit: vi.fn(),
    on: (ev: string, fn: Listener) => {
      const arr = appListeners.get(ev) ?? [];
      arr.push(fn);
      appListeners.set(ev, arr);
    },
    whenReady: () => Promise.resolve(),
    requestSingleInstanceLock: () => true,
    getLoginItemSettings: () => ({ openAtLogin: login.openAtLogin }),
    setLoginItemSettings: (arg: unknown) => {
      login.writes += 1;
      login.lastArg = arg;
      if (loginWriteEffective && arg && typeof arg === 'object' && 'openAtLogin' in arg) {
        login.openAtLogin = (arg as { openAtLogin: unknown }).openAtLogin === true;
      }
    },
  };

  class MockBrowserWindow implements MockWindow {
    listeners = new Map<string, Listener[]>();
    hidden = false;
    minimized = false;
    focused = false;
    shown = false;
    destroyed = false;
    webContents = { setWindowOpenHandler: vi.fn(), on: vi.fn() };
    constructor() {
      windows.push(this);
    }
    on(ev: string, fn: Listener) {
      const arr = this.listeners.get(ev) ?? [];
      arr.push(fn);
      this.listeners.set(ev, arr);
    }
    once(ev: string, fn: Listener) {
      this.on(ev, fn);
    }
    isDestroyed() {
      return this.destroyed;
    }
    isVisible() {
      return !this.hidden;
    }
    isMinimized() {
      return this.minimized;
    }
    show() {
      this.shown = true;
      this.hidden = false;
    }
    hide() {
      this.hidden = true;
    }
    focus() {
      this.focused = true;
    }
    restore() {
      this.minimized = false;
    }
    async loadURL() {
      /* no-op */
    }
  }
  (MockBrowserWindow as unknown as { getAllWindows(): MockWindow[] }).getAllWindows = () => windows;

  const mockElectron = {
    app,
    BrowserWindow: MockBrowserWindow,
    Tray: function (image: unknown) {
      return createTray(image);
    },
    Menu: {
      buildFromTemplate: (tpl: unknown) => tpl,
    },
    nativeImage: {
      createFromPath: (p: string) => {
        const available = p.includes('icon.ico') ? fallbackIcon : exeIcon;
        return { isEmpty: () => !available, source: p };
      },
    },
    ipcMain: {
      handle: (ch: string, fn: Handler) => handlers.set(ch, fn),
      on: (ch: string) => sendChannels.push(ch),
    },
    dialog: { showMessageBox },
    shell: { openExternal: vi.fn() },
    safeStorage: { isEncryptionAvailable: () => false },
    session: { defaultSession: { setPermissionRequestHandler: vi.fn() } },
    protocol: { registerSchemesAsPrivileged: vi.fn(), handle: vi.fn() },
    net: { fetch: vi.fn() },
  };

  const harness: Harness = {
    handlers,
    sendChannels,
    appListeners,
    trays,
    windows,
    login,
    quit: app.quit,
    bridge: {},
    invokeCalls: [],
    createTray,
    dialog: { showMessageBox },
    userDataDir,
  };
  (harness as unknown as { electron: unknown }).electron = mockElectron;
  return harness;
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
  const targets: Array<['uncaughtException' | 'unhandledRejection', number]> = [
    ['uncaughtException', UNCAUGHT_BASELINE[0] ?? 0],
    ['unhandledRejection', UNCAUGHT_BASELINE[1] ?? 0],
  ];
  const emitter = process as unknown as NodeJS.EventEmitter;
  for (const [ev, baseline] of targets) {
    const all = emitter.listeners(ev);
    for (const fn of all.slice(baseline)) emitter.removeListener(ev, fn as (...args: unknown[]) => void);
  }
}

async function loadMain(h: Harness): Promise<void> {
  cleanExtraProcessListeners();
  delete require.cache[MAIN_PATH];
  const electron = (h as unknown as { electron: unknown }).electron;
  withElectronMock(electron, () => require(MAIN_PATH));
  await new Promise<void>((resolve) => setImmediate(resolve));
}

function loadPreload(h: Harness): void {
  const electron = {
    contextBridge: {
      exposeInMainWorld: (_key: string, value: Record<string, any>) => {
        h.bridge = value;
      },
    },
    ipcRenderer: {
      invoke: (channel: string, ...args: unknown[]) => {
        h.invokeCalls.push({ channel, args });
        const handler = h.handlers.get(channel);
        if (!handler) return Promise.resolve({ ok: false, error: { code: 'PLATFORM_ERROR' } });
        return Promise.resolve(handler(null, ...args));
      },
      send: vi.fn(),
    },
  };
  delete require.cache[PRELOAD_PATH];
  withElectronMock(electron, () => require(PRELOAD_PATH));
}

async function call(h: Harness, channel: string, ...args: unknown[]): Promise<any> {
  const handler = h.handlers.get(channel);
  expect(handler, `channel ${channel} must be registered`).toBeDefined();
  return await handler!(null, ...args);
}

describe('v1.4 受控 IPC：通道白名单与严格参数校验', () => {
  it('新增 4 条通道，现有 7 条冻结通道签名与集合零改动', async () => {
    const h = createHarness();
    await loadMain(h);
    expect([...h.handlers.keys()].sort()).toEqual([...FROZEN_INVOKE_CHANNELS, ...NEW_CHANNELS].sort());
    expect(h.sendChannels).toEqual(FROZEN_SEND_CHANNELS);
  });

  it('preload 暴露 4 项桥签名；零参数通道不向主进程透传任何参数', async () => {
    const h = createHarness();
    await loadMain(h);
    loadPreload(h);
    expect(typeof h.bridge.trayGet).toBe('function');
    expect(typeof h.bridge.traySet).toBe('function');
    expect(typeof h.bridge.autoLaunchGet).toBe('function');
    expect(typeof h.bridge.autoLaunchSet).toBe('function');
    expect(await h.bridge.trayGet()).toEqual({ ok: true, data: { available: true, enabled: false } });
    expect(await h.bridge.autoLaunchGet()).toEqual({ ok: true, data: { openAtLogin: false } });
    expect(h.invokeCalls.map((c) => c.channel)).toEqual(['starcheck:tray-get', 'starcheck:autolaunch-get']);
    expect(h.invokeCalls.every((c) => c.args.length === 0)).toBe(true);
  });

  it('tray-set 额外字段（图标路径/菜单文案/命令/path/args）在 preload 与主进程均返回 VALIDATION_ERROR', async () => {
    const h = createHarness();
    await loadMain(h);
    loadPreload(h);
    const badPayloads = [
      { enabled: true, path: 'C:\\evil.exe' },
      { enabled: true, icon: 'C:\\icon.ico' },
      { enabled: true, menu: ['Restore', 'Quit'] },
      { enabled: true, command: 'calc.exe' },
      { enabled: true, args: ['/c'] },
      { enabled: true, extra: 1 },
      { enabled: 'true' },
      { enabled: true, locale: 'fr-FR' },
      null,
      [],
    ];
    for (const payload of badPayloads) {
      expect(await h.bridge.traySet(payload)).toMatchObject({ ok: false, error: { code: 'VALIDATION_ERROR' } });
      expect(await call(h, 'starcheck:tray-set', payload)).toMatchObject({
        ok: false,
        error: { code: 'VALIDATION_ERROR' },
      });
    }
    expect(h.invokeCalls.length).toBe(0); // preload 已拦截，未发出 IPC
    expect(h.login.writes).toBe(0);
    expect(h.trays.length).toBe(0);
  });

  it('autolaunch-set 拒绝 path/args/额外字段；主进程 path 恒取 process.execPath', async () => {
    const h = createHarness();
    await loadMain(h);
    loadPreload(h);
    for (const payload of [
      { openAtLogin: true, path: 'C:\\evil.exe' },
      { openAtLogin: true, args: ['--x'] },
      { openAtLogin: true, extra: 1 },
      { openAtLogin: 'true' },
      null,
    ]) {
      expect(await h.bridge.autoLaunchSet(payload)).toMatchObject({ ok: false, error: { code: 'VALIDATION_ERROR' } });
      expect(await call(h, 'starcheck:autolaunch-set', payload)).toMatchObject({
        ok: false,
        error: { code: 'VALIDATION_ERROR' },
      });
    }
    expect(h.login.writes).toBe(0);
    expect(await call(h, 'starcheck:autolaunch-set', { openAtLogin: true })).toEqual({
      ok: true,
      data: { openAtLogin: true },
    });
    expect(h.login.lastArg).toEqual({ openAtLogin: true, path: process.execPath });
    expect(await call(h, 'starcheck:autolaunch-get')).toEqual({ ok: true, data: { openAtLogin: true } });
    expect(await call(h, 'starcheck:autolaunch-set', { openAtLogin: false })).toEqual({
      ok: true,
      data: { openAtLogin: false },
    });
    expect(await h.bridge.autoLaunchGet()).toEqual({ ok: true, data: { openAtLogin: false } });
    expect(h.login.writes).toBe(2);
  });

  it('自启写入后读回为 false（含空格便携版路径限制）→ 返回 PLATFORM_ERROR，不谎报成功', async () => {
    const h = createHarness({ loginWriteEffective: false });
    await loadMain(h);
    expect(await call(h, 'starcheck:autolaunch-set', { openAtLogin: true })).toMatchObject({
      ok: false,
      error: { code: 'PLATFORM_ERROR' },
    });
    expect(await call(h, 'starcheck:autolaunch-get')).toEqual({ ok: true, data: { openAtLogin: false } });
    expect(h.login.writes).toBe(1);
  });

  it('bootstrap 时 OS 自启已开启但本地镜像为 false → autoLaunch-get 返回 OS 真实值', async () => {
    const h = createHarness({ initialLogin: true });
    await loadMain(h);
    expect(await call(h, 'starcheck:autolaunch-get')).toEqual({ ok: true, data: { openAtLogin: true } });
    expect(h.login.writes).toBe(0); // 只读查询不写系统状态
  });
});

describe('v1.4 托盘 A 生命周期与降级', () => {
  it('托盘图标首选 process.execPath 内嵌图标，右键菜单按 locale 生成双语固定文案', async () => {
    const h = createHarness({ exeIcon: true });
    await loadMain(h);
    expect(await call(h, 'starcheck:tray-get')).toEqual({ ok: true, data: { available: true, enabled: false } });
    expect(await call(h, 'starcheck:tray-set', { enabled: true, locale: 'en-US' })).toEqual({
      ok: true,
      data: { enabled: true },
    });
    expect(h.trays.length).toBe(1);
    const tray = h.trays[0]!;
    expect(tray.toolTip).toBe('starCheck');
    expect(tray.listeners.has('click')).toBe(true);
    expect(tray.listeners.has('right-click')).toBe(true);
    expect(tray.listeners.has('double-click')).toBe(false);
    expect((tray.image as { source?: string }).source).toBe(process.execPath);

    tray.listeners.get('right-click')![0]!();
    expect(tray.menus[0]).toEqual([
      { label: 'Restore', click: expect.any(Function) },
      { type: 'separator' },
      { label: 'Quit', click: expect.any(Function) },
    ]);

    expect(await call(h, 'starcheck:tray-set', { enabled: true, locale: 'zh-CN' })).toEqual({
      ok: true,
      data: { enabled: true },
    });
    expect(h.trays.length).toBe(1); // 重复启用不重复创建托盘
    tray.listeners.get('right-click')![0]!();
    expect(tray.menus[1]).toEqual([
      { label: '恢复', click: expect.any(Function) },
      { type: 'separator' },
      { label: '退出', click: expect.any(Function) },
    ]);
    expect(await call(h, 'starcheck:tray-get')).toEqual({ ok: true, data: { available: true, enabled: true } });
  });

  it('托盘模式 close 拦截并隐藏；退出菜单 / before-quit 放行；will-quit 销毁托盘', async () => {
    const h = createHarness();
    await loadMain(h);
    await call(h, 'starcheck:tray-set', { enabled: true, locale: 'en-US' });
    const win = h.windows[0]!;
    const closeFns = win.listeners.get('close')!;
    expect(closeFns.length).toBe(1);

    const preventDefault = vi.fn();
    closeFns[0]!({ preventDefault });
    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(win.hidden).toBe(true);

    // 托盘右键菜单「退出」
    h.trays[0]!.listeners.get('right-click')![0]!();
    const menu = h.trays[0]!.menus[0] as Array<{ label?: string; click?: () => void }>;
    const quitItem = menu.find((m) => m.label === 'Quit')!;
    quitItem.click!();
    expect(h.quit).toHaveBeenCalledTimes(1);
    h.appListeners.get('before-quit')![0]!();
    const preventDefault2 = vi.fn();
    closeFns[0]!({ preventDefault: preventDefault2 });
    expect(preventDefault2).not.toHaveBeenCalled();

    h.appListeners.get('will-quit')![0]!();
    expect(h.trays[0]!.destroyed).toBe(true);
    expect(await call(h, 'starcheck:tray-get')).toEqual({ ok: true, data: { available: true, enabled: false } });
  });

  it('second-instance 与托盘 click 复用 restoreWindow（含隐藏/最小化态）', async () => {
    const h = createHarness();
    await loadMain(h);
    await call(h, 'starcheck:tray-set', { enabled: true });
    const win = h.windows[0]!;
    win.hide();
    win.minimized = true;
    h.appListeners.get('second-instance')![0]!();
    expect(win.minimized).toBe(false);
    expect(win.hidden).toBe(false);
    expect(win.focused).toBe(true);

    win.hide();
    h.trays[0]!.listeners.get('click')![0]!();
    expect(win.hidden).toBe(false);
    expect(win.focused).toBe(true);
  });

  it('exe 图标为空时回退 build/icon.ico；两者均失败则降级为不拦截 close', async () => {
    const h = createHarness({ exeIcon: false, fallbackIcon: true });
    await loadMain(h);
    expect(await call(h, 'starcheck:tray-set', { enabled: true })).toEqual({ ok: true, data: { enabled: true } });
    expect((h.trays[0]!.image as { source?: string }).source).toContain('icon.ico');
  });

  it('图标全部不可用时 tray-get.available=false、tray-set 降级 enabled=false 且不拦截 close', async () => {
    const h = createHarness({ exeIcon: false, fallbackIcon: false });
    await loadMain(h);
    expect(await call(h, 'starcheck:tray-get')).toEqual({ ok: true, data: { available: false, enabled: false } });
    expect(await call(h, 'starcheck:tray-set', { enabled: true })).toEqual({ ok: true, data: { enabled: false } });
    expect(h.trays.length).toBe(0);
    const preventDefault = vi.fn();
    h.windows[0]!.listeners.get('close')![0]!({ preventDefault });
    expect(preventDefault).not.toHaveBeenCalled();
  });

  it('tray-set enabled=false 销毁托盘并恢复默认退出语义', async () => {
    const h = createHarness();
    await loadMain(h);
    await call(h, 'starcheck:tray-set', { enabled: true });
    expect(await call(h, 'starcheck:tray-set', { enabled: false })).toEqual({ ok: true, data: { enabled: false } });
    expect(h.trays[0]!.destroyed).toBe(true);
    const preventDefault = vi.fn();
    h.windows[0]!.listeners.get('close')![0]!({ preventDefault });
    expect(preventDefault).not.toHaveBeenCalled();
  });
});

describe('D5/D9 回归：移除便携版轮询观察器，仅标准 second-instance 恢复', () => {
  const saved = {
    temp: process.env.TEMP,
    tmp: process.env.TMP,
    portable: process.env.PORTABLE_EXECUTABLE_DIR,
    debug: process.env.STARCHECK_DEBUG,
    debugOut: process.env.STARCHECK_DEBUG_OUT,
  };
  let fakeTmp = '';
  let debugFile = '';
  let intervalSpy: { mockRestore: () => void; mock: { calls: unknown[][] } } | undefined;

  beforeEach(() => {
    fakeTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starcheck-portable-nowatch-'));
    debugFile = path.join(fakeTmp, 'starcheck-debug.log');
    process.env.TEMP = fakeTmp;
    process.env.TMP = fakeTmp;
    process.env.STARCHECK_DEBUG = '1';
    process.env.STARCHECK_DEBUG_OUT = debugFile;
    intervalSpy = vi.spyOn(globalThis, 'setInterval');
  });

  afterEach(() => {
    intervalSpy?.mockRestore();
    intervalSpy = undefined;
    if (saved.temp === undefined) delete process.env.TEMP;
    else process.env.TEMP = saved.temp;
    if (saved.tmp === undefined) delete process.env.TMP;
    else process.env.TMP = saved.tmp;
    if (saved.portable === undefined) delete process.env.PORTABLE_EXECUTABLE_DIR;
    else process.env.PORTABLE_EXECUTABLE_DIR = saved.portable;
    if (saved.debug === undefined) delete process.env.STARCHECK_DEBUG;
    else process.env.STARCHECK_DEBUG = saved.debug;
    if (saved.debugOut === undefined) delete process.env.STARCHECK_DEBUG_OUT;
    else process.env.STARCHECK_DEBUG_OUT = saved.debugOut;
    try {
      fs.rmSync(fakeTmp, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  });

  it('便携版隐藏态下不轮询 %TEMP%\\ns*.tmp、不产生 portable:launch-detected，仅标准 second-instance 恢复', async () => {
    process.env.PORTABLE_EXECUTABLE_DIR = 'C:\\fake\\portable-dir';
    const h = createHarness();
    await loadMain(h);
    expect(h.appListeners.has('second-instance')).toBe(true);
    // 主进程不得启动 250ms 轮询观察器
    expect(intervalSpy?.mock.calls.some((c) => c[1] === 250)).toBe(false);
    await call(h, 'starcheck:tray-set', { enabled: true, locale: 'zh-CN' });
    const win = h.windows[0]!;
    const preventDefault = vi.fn();
    win.listeners.get('close')![0]!({ preventDefault });
    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(win.hidden).toBe(true);

    // 模拟第二包装器解包出 app-64.7z 标记：在标准 second-instance 到达前不得提前恢复窗口
    const pluginDir = path.join(fakeTmp, 'nsA1B2.tmp');
    fs.mkdirSync(pluginDir, { recursive: true });
    fs.writeFileSync(path.join(pluginDir, 'app-64.7z'), 'fake');
    await new Promise((r) => setTimeout(r, 600));
    expect(win.hidden).toBe(true);
    const debugText = fs.existsSync(debugFile) ? fs.readFileSync(debugFile, 'utf8') : '';
    expect(debugText).not.toContain('portable:launch-detected');

    // 第二实例真正启动后，标准 second-instance 恢复隐藏窗口
    h.appListeners.get('second-instance')![0]!({}, [], '');
    expect(win.hidden).toBe(false);
    expect(win.focused).toBe(true);
    expect(h.trays.length).toBe(1);
    expect(fs.readFileSync(debugFile, 'utf8')).toContain('restoreWindow:enter');
  });

  it('非便携版（无 PORTABLE_EXECUTABLE_DIR）同样不启动文件轮询观察器，second-instance 恢复路径受保护', async () => {
    delete process.env.PORTABLE_EXECUTABLE_DIR;
    const h = createHarness();
    await loadMain(h);
    expect(intervalSpy?.mock.calls.length ?? 0).toBe(0);
    await call(h, 'starcheck:tray-set', { enabled: true });
    const win = h.windows[0]!;
    win.listeners.get('close')![0]!({ preventDefault: vi.fn() });
    expect(win.hidden).toBe(true);
    const pluginDir = path.join(fakeTmp, 'nsC3D4.tmp');
    fs.mkdirSync(pluginDir, { recursive: true });
    fs.writeFileSync(path.join(pluginDir, 'app-64.7z'), 'fake');
    await new Promise((r) => setTimeout(r, 400));
    expect(win.hidden).toBe(true);
    const debugText = fs.existsSync(debugFile) ? fs.readFileSync(debugFile, 'utf8') : '';
    expect(debugText).not.toContain('portable:launch-detected');
    h.appListeners.get('second-instance')![0]!({}, [], '');
    expect(win.hidden).toBe(false);
  });
});

describe('首次关闭窗口提示框（原生 dialog，不新增 IPC）', () => {
  const flush = () => new Promise((r) => setTimeout(r, 10));

  it('① 首次关闭弹框且选择「取消」时窗口不隐藏、不退出', async () => {
    const h = createHarness({ closePromptDismissed: false });
    await loadMain(h);
    h.dialog.showMessageBox.mockResolvedValue({ response: 2, checkboxChecked: false });
    const win = h.windows[0]!;
    const preventDefault = vi.fn();
    win.listeners.get('close')![0]!({ preventDefault });
    await flush();

    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(win.hidden).toBe(false);
    expect(h.quit).not.toHaveBeenCalled();
    expect(h.trays.length).toBe(0);
    expect(h.dialog.showMessageBox).toHaveBeenCalledTimes(1);
    const options = h.dialog.showMessageBox.mock.calls[0]![1];
    expect(options).toEqual({
      type: 'question',
      message: '要退出程序还是隐藏到系统托盘？',
      detail: '关闭窗口时可以选择彻底退出，或让 starCheck 继续在后台运行，之后可从右下角托盘恢复。',
      buttons: ['退出程序', '隐藏到系统托盘', '取消'],
      defaultId: 0,
      cancelId: 2,
      noLink: true,
      checkboxLabel: '不再提醒我',
    });
    expect(fs.existsSync(path.join(h.userDataDir, 'close-prompt.json'))).toBe(false);
  });

  it('② 选择「隐藏到系统托盘」+ 勾选「不再提醒我」→ 隐藏、启用托盘、持久化 dismissed，再次关闭不弹框', async () => {
    const h = createHarness({ closePromptDismissed: false });
    await loadMain(h);
    h.dialog.showMessageBox.mockResolvedValue({ response: 1, checkboxChecked: true });
    const win = h.windows[0]!;
    const preventDefault = vi.fn();
    win.listeners.get('close')![0]!({ preventDefault });
    await flush();

    expect(win.hidden).toBe(true);
    expect(h.trays.length).toBe(1);
    expect(h.quit).not.toHaveBeenCalled();
    expect(h.dialog.showMessageBox.mock.calls[0]![1].defaultId).toBe(0);
    const persisted = path.join(h.userDataDir, 'close-prompt.json');
    expect(JSON.parse(fs.readFileSync(persisted, 'utf8'))).toEqual({ dismissed: true });

    const preventDefault2 = vi.fn();
    win.listeners.get('close')![0]!({ preventDefault: preventDefault2 });
    await flush();
    expect(h.dialog.showMessageBox).toHaveBeenCalledTimes(1);
    expect(preventDefault2).toHaveBeenCalledTimes(1);
    expect(win.hidden).toBe(true);
  });

  it('③ 选择「退出程序」→ 触发 app.quit()，不创建托盘', async () => {
    const h = createHarness({ closePromptDismissed: false });
    await loadMain(h);
    h.dialog.showMessageBox.mockResolvedValue({ response: 0, checkboxChecked: false });
    const win = h.windows[0]!;
    const preventDefault = vi.fn();
    win.listeners.get('close')![0]!({ preventDefault });
    await flush();

    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(h.quit).toHaveBeenCalledTimes(1);
    expect(win.hidden).toBe(false);
    expect(h.trays.length).toBe(0);
  });

  it('④ 英文 locale 下按钮与 checkbox 文案正确，且 tray 模式下 defaultId=1', async () => {
    const h = createHarness({ closePromptDismissed: false });
    await loadMain(h);
    await call(h, 'starcheck:tray-set', { enabled: true, locale: 'en-US' });
    h.dialog.showMessageBox.mockResolvedValue({ response: 2, checkboxChecked: false });
    const win = h.windows[0]!;
    win.listeners.get('close')![0]!({ preventDefault: vi.fn() });
    await flush();

    expect(h.dialog.showMessageBox).toHaveBeenCalledTimes(1);
    const options = h.dialog.showMessageBox.mock.calls[0]![1];
    expect(options.message).toBe('Quit starCheck or hide it to the system tray?');
    expect(options.detail).toBe(
      'Closing the window can either quit the app completely or keep it running in the tray so you can restore it later.',
    );
    expect(options.buttons).toEqual(['Quit', 'Hide to tray', 'Cancel']);
    expect(options.checkboxLabel).toBe("Don't ask me again");
    expect(options.defaultId).toBe(1);
    expect(options.cancelId).toBe(2);
  });

  it('⑤ 已 dismissed 的 userData 启动后首次关闭不弹框，直接按 exitBehavior 执行', async () => {
    const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'starcheck-dismissed-ud-'));
    createdUserDataDirs.push(userData);
    fs.writeFileSync(path.join(userData, 'close-prompt.json'), JSON.stringify({ dismissed: true }), 'utf8');
    const h = createHarness({ userData });
    await loadMain(h);
    await call(h, 'starcheck:tray-set', { enabled: true, locale: 'zh-CN' });
    const win = h.windows[0]!;
    const preventDefault = vi.fn();
    win.listeners.get('close')![0]!({ preventDefault });
    await flush();

    expect(h.dialog.showMessageBox).not.toHaveBeenCalled();
    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(win.hidden).toBe(true);
    expect(h.quit).not.toHaveBeenCalled();
  });
});
