import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * v1.5 更新加固回归（P1 / P2）：
 * - (a) 响应声明 content-length 大于实收字节 → 下载失败（NETWORK_ERROR）、不 rename、清理 .part、install 拒绝；
 * - (b) 更新包 URL 除 host 白名单外，pathname 必须指向 /ASlien/starCheck/releases/download/（大小写不敏感）；
 * - (c) update-install 用后即清 downloadedUpdate：连续两次调用第二次 PLATFORM_ERROR「尚未下载更新包」，spawn 只调用一次；
 * - (d) 子进程同步启动成功（带 pid）→ install 立即成功，150ms 后 app.quit。
 * 不发起真实网络请求（net.fetch 为 vi.fn()）；spawn 为 vi.fn()，不真正启动任何安装程序。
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
  tempDir: string;
}

interface FakeChild extends EventEmitter {
  pid?: number;
  unref: ReturnType<typeof vi.fn>;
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
  // main.cjs 加载时注册了 uncaughtException / unhandledRejection 兜底监听，测试结束恢复基线
  const emitter = process as unknown as NodeJS.EventEmitter;
  for (const ev of ['uncaughtException', 'unhandledRejection'] as const) {
    const all = emitter.listeners(ev);
    for (const fn of all.slice(UNCAUGHT_BASELINE)) emitter.removeListener(ev, fn as (...args: unknown[]) => void);
  }
});

function createHarness(): Harness {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'starcheck-update-hardening-temp-'));
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'starcheck-update-hardening-ud-'));
  createdDirs.push(tempDir, userDataDir);

  const handlers = new Map<string, Handler>();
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
  }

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
    dialog: { showMessageBox: vi.fn(async () => ({ response: 2, checkboxChecked: false })) },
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

  return { handlers, netFetch, spawn, quit: app.quit, tempDir };
}

async function load(h: Harness): Promise<void> {
  // 等 app.whenReady().then(...) 完成 registerIpc / createWindow
  await new Promise<void>((resolve) => setImmediate(resolve));
  await new Promise<void>((resolve) => setImmediate(resolve));
  expect(h.handlers.has('starcheck:update-download')).toBe(true);
}

function makeSender(): {
  sender: { isDestroyed: () => boolean; send: ReturnType<typeof vi.fn> };
  sent: Array<Record<string, unknown>>;
} {
  const sent: Array<Record<string, unknown>> = [];
  return {
    sender: { isDestroyed: () => false, send: vi.fn((_ch: string, payload: Record<string, unknown>) => sent.push(payload)) },
    sent,
  };
}

/** 构造 net.fetch 的流式响应替身（content-length 头由调用方指定，null 表示响应不带该头）。 */
function streamOf(chunks: Uint8Array[], contentLength: string | null): unknown {
  let index = 0;
  return {
    ok: true,
    status: 200,
    headers: { get: (name: string) => (name.toLowerCase() === 'content-length' ? contentLength : null) },
    body: {
      getReader: () => ({
        read: async () => (index < chunks.length ? { done: false, value: chunks[index++] } : { done: true, value: undefined }),
      }),
    },
  };
}

async function download(
  h: Harness,
  payload: { url?: string; fileName?: string; size?: number; route?: string; proxy?: string } = {},
): Promise<{ ok: boolean; data?: unknown; error?: { code: string; message?: string } }> {
  const { sender } = makeSender();
  const handler = h.handlers.get('starcheck:update-download')!;
  return (await handler(
    { sender },
    {
      url: payload.url ?? GOOD_URL,
      fileName: payload.fileName ?? FILE_NAME,
      size: payload.size ?? 5,
      // v1.1.4：显式直连线路（auto 会先做 Range 测速探测，改变本文件既有用例的 fetch 次数语义）
      route: payload.route ?? 'direct',
      proxy: payload.proxy ?? '',
    },
  )) as { ok: boolean; data?: unknown; error?: { code: string; message?: string } };
}

async function install(h: Harness): Promise<{ ok: boolean; data?: unknown; error?: { code: string; message?: string } }> {
  const { sender } = makeSender();
  const handler = h.handlers.get('starcheck:update-install')!;
  return (await handler({ sender })) as { ok: boolean; data?: unknown; error?: { code: string; message?: string } };
}

/** 构造 ChildProcess 替身：pid 存在表示 spawn 同步成功；unref 为 vi.fn()。 */
function makeChild(pid?: number): FakeChild {
  const child = new EventEmitter() as FakeChild;
  if (typeof pid === 'number') child.pid = pid;
  child.unref = vi.fn();
  return child;
}

async function withPlatform<T>(value: string, fn: () => Promise<T>): Promise<T> {
  const descriptor = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { value, configurable: true });
  try {
    return await fn();
  } finally {
    if (descriptor) Object.defineProperty(process, 'platform', descriptor);
  }
}

describe('v1.5 更新加固：下载完整性（content-length 一致性）', () => {
  it('声明 content-length=10 但只收到 5 字节 → NETWORK_ERROR、不 rename、清理 .part、install 拒绝', async () => {
    await withPlatform('win32', async () => {
      const h = createHarness();
      await load(h);
      h.netFetch.mockResolvedValue(streamOf([new Uint8Array([1, 2, 3, 4, 5])], '10'));

      const res = await download(h, { size: 10 });
      expect(res.ok).toBe(false);
      expect(res.error?.code).toBe('NETWORK_ERROR');

      const dir = path.join(h.tempDir, 'starCheck-update');
      expect(fs.existsSync(path.join(dir, FILE_NAME))).toBe(false);
      expect(fs.existsSync(path.join(dir, `${FILE_NAME}.part`))).toBe(false);

      // 未记录已下载安装包 → install 拒绝
      const inst = await install(h);
      expect(inst).toMatchObject({ ok: false, error: { code: 'PLATFORM_ERROR', message: '尚未下载更新包' } });
      expect(h.spawn).not.toHaveBeenCalled();
      expect(h.quit).not.toHaveBeenCalled();
    });
  });

  it('实收字节多于声明（content-length=3，实际 5）同样按失败处理', async () => {
    await withPlatform('win32', async () => {
      const h = createHarness();
      await load(h);
      h.netFetch.mockResolvedValue(streamOf([new Uint8Array([1, 2, 3]), new Uint8Array([4, 5])], '3'));

      const res = await download(h, { size: 3 });
      expect(res.ok).toBe(false);
      expect(res.error?.code).toBe('NETWORK_ERROR');
      const dir = path.join(h.tempDir, 'starCheck-update');
      expect(fs.existsSync(path.join(dir, FILE_NAME))).toBe(false);
      expect(fs.existsSync(path.join(dir, `${FILE_NAME}.part`))).toBe(false);
    });
  });

  it('实收字节与 content-length 一致 → 成功；响应不带 content-length 时按流结束判定成功', async () => {
    await withPlatform('win32', async () => {
      const h = createHarness();
      await load(h);
      h.netFetch.mockResolvedValueOnce(streamOf([new Uint8Array([1, 2, 3, 4, 5])], '5'));
      expect(await download(h, { size: 5 })).toEqual({ ok: true, data: { fileName: FILE_NAME, bytes: 5 } });

      h.netFetch.mockResolvedValueOnce(streamOf([new Uint8Array([7, 7])], null));
      expect(await download(h, { fileName: 'starCheck-1.3.0-win-x64-setup.exe', size: 2 })).toEqual({
        ok: true,
        data: { fileName: FILE_NAME, bytes: 2 },
      });
    });
  });
});

describe('v1.5 更新加固：URL pathname 前缀白名单', () => {
  it('其他仓库路径 / 空下载目录 / 无尾斜杠 / 路径穿越 → UNSAFE_URL，且不发起 net.fetch', async () => {
    await withPlatform('win32', async () => {
      const h = createHarness();
      await load(h);
      const badUrls = [
        'https://github.com/other/repo/releases/download/v1.3.0/x.exe',
        'https://github.com/ASlien/starCheck/releases/download/',
        'https://github.com/ASlien/starCheck/releases/download',
        'https://github.com/ASlien/starCheck/releases/latest',
        'https://github.com/ASlien/starCheck/releases/download/../../../../other/repo/releases/download/v1.3.0/x.exe',
      ];
      for (const url of badUrls) {
        const res = await download(h, { url, fileName: 'x.exe', size: 5 });
        expect(res.ok, url).toBe(false);
        expect(res.error?.code, url).toBe('UNSAFE_URL');
      }
      expect(h.netFetch).not.toHaveBeenCalled();
    });
  });

  it('pathname 大小写不敏感：/aslien/starcheck/releases/download/ 可通过校验并下载成功', async () => {
    await withPlatform('win32', async () => {
      const h = createHarness();
      await load(h);
      h.netFetch.mockResolvedValue(streamOf([new Uint8Array([1, 2, 3, 4, 5])], '5'));
      const res = await download(h, {
        url: 'https://github.com/aslien/starcheck/releases/download/v1.3.0/x.exe',
        fileName: 'x.exe',
        size: 5,
      });
      expect(res).toEqual({ ok: true, data: { fileName: 'x.exe', bytes: 5 } });
      expect(h.netFetch).toHaveBeenCalledTimes(1);
    });
  });
});

describe('v1.5 更新加固：update-install 用后即清（防重复 spawn）', () => {
  it('下载完成后连续两次 install：第一次成功，第二次 PLATFORM_ERROR「尚未下载更新包」，spawn 只调用一次', async () => {
    await withPlatform('win32', async () => {
      const h = createHarness();
      await load(h);
      h.netFetch.mockResolvedValue(streamOf([new Uint8Array([1, 2, 3, 4, 5])], '5'));
      expect(await download(h)).toEqual({ ok: true, data: { fileName: FILE_NAME, bytes: 5 } });

      // 同步成功路径：child 带 pid
      const child = makeChild(4242);
      h.spawn.mockReturnValue(child);

      const first = await install(h);
      expect(first).toEqual({ ok: true, data: null });
      expect(h.spawn).toHaveBeenCalledTimes(1);
      expect(child.unref).toHaveBeenCalled();

      const second = await install(h);
      expect(second).toMatchObject({ ok: false, error: { code: 'PLATFORM_ERROR', message: '尚未下载更新包' } });
      expect(h.spawn).toHaveBeenCalledTimes(1);
    });
  });

  it('异步失败（无 pid + error 事件）后同样保持清空：不退出，再次 install 仍为「尚未下载更新包」', async () => {
    await withPlatform('win32', async () => {
      const h = createHarness();
      await load(h);
      h.netFetch.mockResolvedValue(streamOf([new Uint8Array([1, 2, 3, 4, 5])], '5'));
      expect(await download(h)).toEqual({ ok: true, data: { fileName: FILE_NAME, bytes: 5 } });

      const child = makeChild(); // 无 pid → 需等待 error 事件
      h.spawn.mockReturnValue(child);
      const pending = install(h);
      // 等 handler 通过 fsp.stat 校验并真正调用 spawn（此时 error 监听器已同步挂载）后再投递异步 error
      await vi.waitFor(() => expect(h.spawn).toHaveBeenCalledTimes(1));
      child.emit('error', Object.assign(new Error('spawn UNKNOWN'), { code: 'UNKNOWN' }));
      const res = await pending;
      expect(res).toMatchObject({ ok: false, error: { code: 'PLATFORM_ERROR', message: '无法启动安装程序' } });
      expect(child.unref).not.toHaveBeenCalled();
      await new Promise<void>((resolve) => setTimeout(resolve, 220));
      expect(h.quit).not.toHaveBeenCalled();

      expect(await install(h)).toMatchObject({ ok: false, error: { code: 'PLATFORM_ERROR', message: '尚未下载更新包' } });
      expect(h.spawn).toHaveBeenCalledTimes(1);
    });
  });
});

describe('v1.5 更新加固：spawn 同步成功路径的退出时序', () => {
  it('child 带 pid → install 立即返回 ok，150ms 后才 app.quit（且只 quit 一次）', async () => {
    await withPlatform('win32', async () => {
      const h = createHarness();
      await load(h);
      h.netFetch.mockResolvedValue(streamOf([new Uint8Array([1, 2, 3, 4, 5])], '5'));
      expect(await download(h)).toEqual({ ok: true, data: { fileName: FILE_NAME, bytes: 5 } });

      const child = makeChild(4242);
      h.spawn.mockReturnValue(child);
      const res = await install(h);
      expect(res).toEqual({ ok: true, data: null });
      expect(h.spawn).toHaveBeenCalledWith(path.join(h.tempDir, 'starCheck-update', FILE_NAME), ['/S'], {
        detached: true,
        stdio: 'ignore',
      });
      expect(child.unref).toHaveBeenCalledTimes(1);

      expect(h.quit).not.toHaveBeenCalled();
      await new Promise<void>((resolve) => setTimeout(resolve, 220));
      expect(h.quit).toHaveBeenCalledTimes(1);
    });
  });
});
