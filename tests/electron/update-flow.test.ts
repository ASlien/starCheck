import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * v1.5：自动更新的「下载 → 取消 → 并发 → 安装」端到端流程（主进程 main.cjs）。
 * - 用最小 electron mock 加载 main.cjs；net.fetch 与 child_process.spawn 均为 vi.fn()；
 * - 不发起真实网络请求、不真正启动任何安装程序；
 * - 重点验证：取消/失败后的清理与可重试、并发保护、安装前的文件校验、退出路径（isQuitting）。
 */

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const MAIN_PATH = path.join(ROOT, 'electron', 'main.cjs');

const Module = require('node:module') as unknown as {
  _load: (request: string, parent: unknown, isMain: boolean) => unknown;
};

const UNCAUGHT_BASELINE = process.listeners('uncaughtException').length;

type Listener = (...args: any[]) => void;
type Handler = (event: unknown, ...args: unknown[]) => unknown;

const GOOD_URL =
  'https://github.com/ASlien/starCheck/releases/download/v1.3.0/starCheck-1.3.0-win-x64-setup.exe';
const FILE_NAME = 'starCheck-1.3.0-win-x64-setup.exe';

interface Harness {
  handlers: Map<string, Handler>;
  netFetch: ReturnType<typeof vi.fn>;
  spawn: ReturnType<typeof vi.fn>;
  quit: ReturnType<typeof vi.fn>;
  dialogShow: ReturnType<typeof vi.fn>;
  windowListeners: Map<string, Listener>;
  tempDir: string;
  userDataDir: string;
}

const createdDirs: string[] = [];
let platformDescriptor: PropertyDescriptor | undefined;
let savedPortableDir: string | undefined;
let savedPortableFile: string | undefined;

afterEach(() => {
  for (const dir of createdDirs.splice(0)) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
  // main.cjs 在加载时注册 uncaughtException / unhandledRejection 兜底监听，测试结束恢复基线
  const emitter = process as unknown as NodeJS.EventEmitter;
  for (const ev of ['uncaughtException', 'unhandledRejection'] as const) {
    const all = emitter.listeners(ev);
    for (const fn of all.slice(UNCAUGHT_BASELINE)) emitter.removeListener(ev, fn as (...args: unknown[]) => void);
  }
  // 恢复宿主平台与便携版环境变量，避免影响同进程内其它测试
  if (platformDescriptor) Object.defineProperty(process, 'platform', platformDescriptor);
  if (savedPortableDir === undefined) delete process.env.PORTABLE_EXECUTABLE_DIR;
  else process.env.PORTABLE_EXECUTABLE_DIR = savedPortableDir;
  if (savedPortableFile === undefined) delete process.env.PORTABLE_EXECUTABLE_FILE;
  else process.env.PORTABLE_EXECUTABLE_FILE = savedPortableFile;
});

function createHarness(): Harness {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'starcheck-update-flow-temp-'));
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'starcheck-update-flow-ud-'));
  createdDirs.push(tempDir, userDataDir);

  const handlers = new Map<string, Handler>();
  const windowListeners = new Map<string, Listener>();
  const netFetch = vi.fn();
  const spawn = vi.fn();

  const app = {
    isPackaged: true,
    getVersion: () => '1.2.0',
    getPath: (name: string) => (name === 'temp' ? tempDir : userDataDir),
    quit: vi.fn(),
    exit: vi.fn(),
    on: () => undefined,
    whenReady: () => Promise.resolve(),
    requestSingleInstanceLock: () => true,
    getLoginItemSettings: () => ({ openAtLogin: false }),
    setLoginItemSettings: () => undefined,
  };

  class MockBrowserWindow {
    static getAllWindows(): MockBrowserWindow[] {
      return [];
    }
    webContents = { setWindowOpenHandler: vi.fn(), on: vi.fn(), send: vi.fn(), isDestroyed: () => false };
    on(ev: string, fn: Listener): void {
      windowListeners.set(ev, fn);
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
  }

  const dialogShow = vi.fn(async () => ({ response: 2, checkboxChecked: false }));

  const electron = {
    app,
    BrowserWindow: MockBrowserWindow,
    Tray: function () {
      return { setToolTip: vi.fn(), isDestroyed: () => false, destroy: vi.fn(), on: vi.fn(), popUpContextMenu: vi.fn() };
    },
    Menu: { buildFromTemplate: (tpl: unknown) => tpl },
    nativeImage: { createFromPath: () => ({ isEmpty: () => true }) },
    ipcMain: {
      handle: (ch: string, fn: Handler) => handlers.set(ch, fn),
      on: () => undefined,
    },
    dialog: { showMessageBox: dialogShow },
    shell: { openExternal: vi.fn() },
    safeStorage: { isEncryptionAvailable: () => false },
    session: { defaultSession: { setPermissionRequestHandler: vi.fn() } },
    protocol: { registerSchemesAsPrivileged: vi.fn(), handle: vi.fn() },
    net: { fetch: netFetch },
  };

  const original = Module._load;
  Module._load = function (request: string, parent: unknown, isMain: boolean) {
    if (request === 'electron') return electron;
    if (request === 'node:child_process' || request === 'child_process') return { spawn };
    return original.apply(this, [request, parent, isMain]);
  };
  try {
    delete require.cache[MAIN_PATH];
    require(MAIN_PATH);
  } finally {
    Module._load = original;
  }

  return { handlers, netFetch, spawn, quit: app.quit, dialogShow, windowListeners, tempDir, userDataDir };
}

async function load(h: Harness): Promise<void> {
  // 等 app.whenReady().then(...) 完成 registerIpc / createWindow
  await new Promise<void>((resolve) => setImmediate(resolve));
  await new Promise<void>((resolve) => setImmediate(resolve));
  expect(h.handlers.has('starcheck:update-download')).toBe(true);
  expect(h.windowListeners.has('close')).toBe(true);
}

function makeSender(): { sender: { isDestroyed: () => boolean; send: ReturnType<typeof vi.fn> }; sent: Array<Record<string, unknown>> } {
  const sent: Array<Record<string, unknown>> = [];
  return {
    sender: { isDestroyed: () => false, send: vi.fn((_ch: string, payload: Record<string, unknown>) => sent.push(payload)) },
    sent,
  };
}

function streamOf(chunks: Uint8Array[], contentLength?: string): unknown {
  let index = 0;
  return {
    ok: true,
    status: 200,
    headers: { get: (name: string) => (name.toLowerCase() === 'content-length' ? (contentLength ?? null) : null) },
    body: {
      getReader: () => ({
        read: async () => (index < chunks.length ? { done: false, value: chunks[index++] } : { done: true, value: undefined }),
      }),
    },
  };
}

async function download(h: Harness, size = 5): Promise<any> {
  const { sender } = makeSender();
  const handler = h.handlers.get('starcheck:update-download')!;
  // v1.1.4：显式直连线路（auto 会先做 Range 测速探测，改变本文件既有用例的 fetch 次数语义）
  return await handler({ sender }, { url: GOOD_URL, fileName: FILE_NAME, size, route: 'direct', proxy: '' });
}

/**
 * 让出若干轮事件循环，等待异步 IO（fsp.mkdir / net.fetch 调用）推进。
 * 注意：mkdir 是真实文件系统 IO，单靠 setImmediate 轮次不足以确定性等待，关键时序请用 vi.waitFor。
 */
async function settle(turns = 5): Promise<void> {
  for (let i = 0; i < turns; i += 1) {
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
}

let h: Harness;

beforeEach(async () => {
  // main.cjs 的 updateCapabilityInfo() 要求 win32 + 打包版 + 非便携版才放行 update-download；
  // 显式固定 platform 并清理便携版环境变量，保证 Linux/macOS CI 与 Windows 行为一致。
  platformDescriptor = Object.getOwnPropertyDescriptor(process, 'platform');
  savedPortableDir = process.env.PORTABLE_EXECUTABLE_DIR;
  savedPortableFile = process.env.PORTABLE_EXECUTABLE_FILE;
  Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
  delete process.env.PORTABLE_EXECUTABLE_DIR;
  delete process.env.PORTABLE_EXECUTABLE_FILE;
  h = createHarness();
  await load(h);
});

describe('v1.5 更新流程：下载完成后的安装（update-install）', () => {
  it('下载完成后 install → spawn(finalPath, [\'/S\'], detached+ignore)、150ms 后 app.quit、关闭事件不再被拦截', async () => {
    h.netFetch.mockResolvedValue(streamOf([new Uint8Array([1, 2, 3, 4, 5])], '5'));
    const child = new EventEmitter() as EventEmitter & { pid?: number; unref: ReturnType<typeof vi.fn> };
    child.pid = 4242;
    child.unref = vi.fn();
    h.spawn.mockReturnValue(child);

    expect(await download(h)).toEqual({ ok: true, data: { fileName: FILE_NAME, bytes: 5 } });

    const { sender } = makeSender();
    const res = await h.handlers.get('starcheck:update-install')!({ sender });
    expect(res).toEqual({ ok: true, data: null });

    const expectedPath = path.join(h.tempDir, 'starCheck-update', FILE_NAME);
    expect(h.spawn).toHaveBeenCalledTimes(1);
    expect(h.spawn).toHaveBeenCalledWith(expectedPath, ['/S'], { detached: true, stdio: 'ignore' });
    expect(child.unref).toHaveBeenCalled();

    // 退出被延迟 150ms，先不退出
    expect(h.quit).not.toHaveBeenCalled();
    await new Promise<void>((resolve) => setTimeout(resolve, 220));
    expect(h.quit).toHaveBeenCalledTimes(1);

    // isQuitting 已置位：窗口 close 事件直接放行（不弹首次关闭提示、不隐藏到托盘）
    const close = h.windowListeners.get('close')!;
    const event = { preventDefault: vi.fn() };
    close(event);
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(h.dialogShow).not.toHaveBeenCalled();
  });

  it('已下载的安装包被删除/为空 → PLATFORM_ERROR，不 spawn、不退出', async () => {
    h.netFetch.mockResolvedValue(streamOf([new Uint8Array([1, 2, 3, 4, 5])], '5'));
    await download(h);
    const finalPath = path.join(h.tempDir, 'starCheck-update', FILE_NAME);
    fs.rmSync(finalPath, { force: true });

    const { sender } = makeSender();
    const res = await h.handlers.get('starcheck:update-install')!({ sender });
    expect(res).toMatchObject({ ok: false, error: { code: 'PLATFORM_ERROR' } });
    expect(h.spawn).not.toHaveBeenCalled();
    await new Promise<void>((resolve) => setTimeout(resolve, 220));
    expect(h.quit).not.toHaveBeenCalled();
  });
});

describe('v1.5 更新流程：并发保护 / 取消 / 失败清理', () => {
  it('同一时间只允许一个下载：并发第二次 → PLATFORM_ERROR，且不发起第二次 net.fetch；完成后可再次下载', async () => {
    // 用对象容器承载 resolve（闭包内赋值会被 TS 控制流窄化为 null）
    const holder: { release?: () => void } = {};
    h.netFetch.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          holder.release = () => resolve(streamOf([new Uint8Array([1, 2, 3, 4, 5])], '5'));
        }),
    );

    const { sender } = makeSender();
    const handler = h.handlers.get('starcheck:update-download')!;
    const first = handler({ sender }, { url: GOOD_URL, fileName: FILE_NAME, size: 5, route: 'direct', proxy: '' });
    await vi.waitFor(() => expect(h.netFetch).toHaveBeenCalledTimes(1));

    const second = await handler({ sender }, { url: GOOD_URL, fileName: FILE_NAME, size: 5, route: 'direct', proxy: '' });
    expect(second).toMatchObject({ ok: false, error: { code: 'PLATFORM_ERROR' } });
    expect(h.netFetch).toHaveBeenCalledTimes(1);

    if (typeof holder.release === 'function') holder.release();
    expect(await first).toEqual({ ok: true, data: { fileName: FILE_NAME, bytes: 5 } });

    // 首个任务结束后 activeUpdate 已释放 → 可再次下载
    h.netFetch.mockResolvedValue(streamOf([new Uint8Array([9])], '1'));
    expect(await download(h, 1)).toEqual({ ok: true, data: { fileName: FILE_NAME, bytes: 1 } });
    expect(h.netFetch).toHaveBeenCalledTimes(2);
  });

  it('取消下载 → 推送 cancelled、清理 .part、返回 CANCELLED，之后可重新下载', async () => {
    h.netFetch.mockImplementationOnce(
      (_url: string, init: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          const abort = (): void => {
            const err = new Error('The operation was aborted');
            err.name = 'AbortError';
            reject(err);
          };
          if (init.signal.aborted) {
            abort();
            return;
          }
          init.signal.addEventListener('abort', abort);
        }),
    );

    const { sender, sent } = makeSender();
    const handler = h.handlers.get('starcheck:update-download')!;
    const pending = handler({ sender }, { url: GOOD_URL, fileName: FILE_NAME, size: 5, route: 'direct', proxy: '' });
    // 等 mkdir 完成并真正发起 net.fetch（否则本次 mockImplementationOnce 会被后续下载消耗掉）
    await vi.waitFor(() => expect(h.netFetch).toHaveBeenCalledTimes(1));
    await settle();

    expect(await h.handlers.get('starcheck:update-cancel')!({ sender })).toEqual({ ok: true, data: null });
    const res = await pending;

    expect(res).toMatchObject({ ok: false, error: { code: 'CANCELLED' } });
    expect(sent[sent.length - 1]!.phase).toBe('cancelled');
    const dir = path.join(h.tempDir, 'starCheck-update');
    expect(fs.existsSync(path.join(dir, `${FILE_NAME}.part`))).toBe(false);
    expect(fs.existsSync(path.join(dir, FILE_NAME))).toBe(false);

    // 取消后未记录已下载安装包 → install 拒绝
    const { sender: sender2 } = makeSender();
    expect(await h.handlers.get('starcheck:update-install')!({ sender: sender2 })).toMatchObject({
      ok: false,
      error: { code: 'PLATFORM_ERROR' },
    });

    // 取消后可重新下载成功
    h.netFetch.mockResolvedValue(streamOf([new Uint8Array([7, 7])], '2'));
    expect(await download(h, 2)).toEqual({ ok: true, data: { fileName: FILE_NAME, bytes: 2 } });
  });

  it('无进行中下载时 cancel 为安全 no-op（返回 ok(null)）', async () => {
    const { sender } = makeSender();
    expect(await h.handlers.get('starcheck:update-cancel')!({ sender })).toEqual({ ok: true, data: null });
  });

  it('下载中途失败（流读取抛错）→ NETWORK_ERROR、清理 .part、不覆盖已下载记录', async () => {
    h.netFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: { get: () => null },
      body: {
        getReader: () => ({
          read: async () => {
            throw new Error('stream reset');
          },
        }),
      },
    });
    const res = await download(h);
    expect(res).toMatchObject({ ok: false, error: { code: 'NETWORK_ERROR' } });
    const dir = path.join(h.tempDir, 'starCheck-update');
    expect(fs.existsSync(path.join(dir, `${FILE_NAME}.part`))).toBe(false);
    expect(fs.existsSync(path.join(dir, FILE_NAME))).toBe(false);
  });
});

describe('v1.5 更新流程：安装程序启动失败（P1-1 回归）', () => {
  it('spawn 异步 error（安全软件拦截 / 文件被锁）→ 返回失败且不退出应用', async () => {
    h.netFetch.mockResolvedValue(streamOf([new Uint8Array([1, 2, 3, 4, 5])], '5'));
    const child = new EventEmitter() as EventEmitter & { pid?: number; unref: ReturnType<typeof vi.fn> };
    child.unref = vi.fn();
    h.spawn.mockReturnValue(child);
    await download(h);

    const { sender } = makeSender();
    const pending = h.handlers.get('starcheck:update-install')!({ sender }) as Promise<{
      ok: boolean;
      error?: { code: string; message?: string };
    }>;

    // 等主进程把 error 监听挂上（handler 先 await fsp.stat，不能只让一轮事件循环）
    try {
      await vi.waitFor(() => expect(child.listenerCount('error')).toBeGreaterThan(0), { timeout: 500 });
    } catch {
      /* 未挂监听时保持沉默：下面的 emit 会抛错，由 unhandled 断言给出明确失败原因 */
    }

    // ChildProcess 启动失败是「异步」事件：try/catch 捕获不到，必须监听 'error'
    let unhandled = false;
    try {
      child.emit('error', Object.assign(new Error('spawn UNKNOWN'), { code: 'UNKNOWN' }));
    } catch {
      unhandled = true;
    }
    const res = await pending;

    expect(res.ok, `安装程序未启动时 update-install 不得返回成功（实际返回 ${JSON.stringify(res)}）`).toBe(false);
    expect(res.error?.code, '安装程序启动失败应返回 PLATFORM_ERROR').toBe('PLATFORM_ERROR');
    expect(unhandled, 'update-install 未监听子进程 error 事件（会触发 uncaughtException）').toBe(false);
    await new Promise<void>((resolve) => setTimeout(resolve, 220));
    expect(h.quit, '安装程序未启动时不得退出应用').not.toHaveBeenCalled();
    expect(child.unref, '启动失败时不得 unref 脱离').not.toHaveBeenCalled();
  });
});
