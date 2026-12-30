import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { normalizeProxyPrefix } from '@/lib/update-route';

/**
 * v1.1.4：下载线路与加速代理（主进程 main.cjs 的 update-download）。
 * - 复用 update-flow 的 harness（最小 electron mock + net.fetch / spawn 为 vi.fn()）；
 * - 不发起真实网络请求；探测请求以「带 Range 头」识别，完整下载请求以「不带 Range 头」识别；
 * - 覆盖：direct / proxy 单线路、auto 测速择优与回退、探测全失败、取消、参数校验、安全校验。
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

const GH_URL = 'https://github.com/ASlien/starCheck/releases/download/v1.4.0/starCheck-1.4.0-win-x64-setup.exe';
const FILE_NAME = 'starCheck-1.4.0-win-x64-setup.exe';
const PROXY_COM = 'https://gh-proxy.com/';
const PROXY_ORG = 'https://gh-proxy.org/';
const PROXY_COM_URL = `${PROXY_COM}${GH_URL}`;
const PROXY_ORG_URL = `${PROXY_ORG}${GH_URL}`;

interface Harness {
  handlers: Map<string, Handler>;
  netFetch: ReturnType<typeof vi.fn>;
  spawn: ReturnType<typeof vi.fn>;
  quit: ReturnType<typeof vi.fn>;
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
  const emitter = process as unknown as NodeJS.EventEmitter;
  for (const ev of ['uncaughtException', 'unhandledRejection'] as const) {
    const all = emitter.listeners(ev);
    for (const fn of all.slice(UNCAUGHT_BASELINE)) emitter.removeListener(ev, fn as (...args: unknown[]) => void);
  }
  if (platformDescriptor) Object.defineProperty(process, 'platform', platformDescriptor);
  if (savedPortableDir === undefined) delete process.env.PORTABLE_EXECUTABLE_DIR;
  else process.env.PORTABLE_EXECUTABLE_DIR = savedPortableDir;
  if (savedPortableFile === undefined) delete process.env.PORTABLE_EXECUTABLE_FILE;
  else process.env.PORTABLE_EXECUTABLE_FILE = savedPortableFile;
});

function createHarness(): Harness {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'starcheck-update-routing-temp-'));
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'starcheck-update-routing-ud-'));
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
    on(_ev: string, _fn: Listener): void {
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

  return { handlers, netFetch, spawn, quit: app.quit, tempDir, userDataDir };
}

async function load(h: Harness): Promise<void> {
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

/** 流式响应替身；`contentLength` 为 null 表示响应不带 content-length 头。 */
function streamOf(chunks: Uint8Array[], contentLength: string | null = null, status = 200): unknown {
  let index = 0;
  return {
    ok: true,
    status,
    headers: { get: (name: string) => (name.toLowerCase() === 'content-length' ? contentLength : null) },
    body: {
      getReader: () => ({
        read: async () =>
          index < chunks.length ? { done: false, value: chunks[index++] } : { done: true, value: undefined },
        cancel: async () => undefined,
      }),
    },
  };
}

/** 测速探测响应：`bytes` 字节单块（206），用于控制各线路的相对速度。 */
function probeOf(bytes: number): unknown {
  return streamOf([new Uint8Array(bytes)], null, 206);
}

interface FetchInit {
  method?: string;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  redirect?: string;
}

interface RoutingPlan {
  /** 探测请求（带 Range 头）响应；缺省 → 抛错（视为探测失败） */
  probe?: (url: string, init: FetchInit) => unknown;
  /** 完整下载请求响应；缺省 → 抛错 */
  download?: (url: string, init: FetchInit) => unknown;
}

/** 记录每次 net.fetch 的 URL 与是否探测；并按 plan 分发响应。 */
function installFetch(h: Harness, plan: RoutingPlan): { probes: string[]; downloads: string[] } {
  const probes: string[] = [];
  const downloads: string[] = [];
  h.netFetch.mockImplementation(async (url: string, init: FetchInit = {}) => {
    const headers = init.headers ?? {};
    if (typeof headers.Range === 'string') {
      probes.push(url);
      if (!plan.probe) throw new Error(`unexpected probe: ${url}`);
      return await plan.probe(url, init);
    }
    downloads.push(url);
    if (!plan.download) throw new Error(`unexpected download: ${url}`);
    return await plan.download(url, init);
  });
  return { probes, downloads };
}

interface DownloadOutcome {
  res: {
    ok: boolean;
    data?: unknown;
    error?: { code: string; message?: string };
  };
  sent: Array<Record<string, unknown>>;
}

async function download(h: Harness, payload: Record<string, unknown>): Promise<DownloadOutcome> {
  const { sender, sent } = makeSender();
  const handler = h.handlers.get('starcheck:update-download')!;
  const res = (await handler({ sender }, { url: GH_URL, fileName: FILE_NAME, size: 5, ...payload })) as DownloadOutcome['res'];
  return { res, sent };
}

function partPathOf(h: Harness): string {
  return path.join(h.tempDir, 'starCheck-update', `${FILE_NAME}.part`);
}

let h: Harness;

beforeEach(async () => {
  platformDescriptor = Object.getOwnPropertyDescriptor(process, 'platform');
  savedPortableDir = process.env.PORTABLE_EXECUTABLE_DIR;
  savedPortableFile = process.env.PORTABLE_EXECUTABLE_FILE;
  Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
  delete process.env.PORTABLE_EXECUTABLE_DIR;
  delete process.env.PORTABLE_EXECUTABLE_FILE;
  h = createHarness();
  await load(h);
});

describe('v1.1.4 下载线路：单线路（direct / proxy）', () => {
  it("route='direct'：不探测（无 Range 请求），只请求原始 GitHub URL", async () => {
    const { probes, downloads } = installFetch(h, {
      download: () => streamOf([new Uint8Array([1, 2, 3, 4, 5])], '5'),
    });
    const { res, sent } = await download(h, { route: 'direct', proxy: '' });
    expect(res).toEqual({ ok: true, data: { fileName: FILE_NAME, bytes: 5 } });
    expect(probes).toEqual([]);
    expect(downloads).toEqual([GH_URL]);
    expect(sent.length).toBeGreaterThan(0);
    expect(sent.every((p) => p.route === 'GitHub')).toBe(true);
    expect(sent[sent.length - 1]).toEqual({ phase: 'downloaded', received: 5, total: 5, route: 'GitHub' });
  });

  it("route='proxy'：只请求 `${prefix}${url}`，进度事件带代理 hostname", async () => {
    const { probes, downloads } = installFetch(h, {
      download: () => streamOf([new Uint8Array([1, 2, 3, 4, 5])], '5'),
    });
    const { res, sent } = await download(h, { route: 'proxy', proxy: PROXY_COM });
    expect(res).toEqual({ ok: true, data: { fileName: FILE_NAME, bytes: 5 } });
    expect(probes).toEqual([]);
    expect(downloads).toEqual([PROXY_COM_URL]);
    expect(sent.every((p) => p.route === 'gh-proxy.com')).toBe(true);
    expect(sent[sent.length - 1]).toEqual({ phase: 'downloaded', received: 5, total: 5, route: 'gh-proxy.com' });
  });

  it('route=proxy 使用自定义 https 前缀（自动补尾部斜杠）', async () => {
    const { downloads } = installFetch(h, {
      download: () => streamOf([new Uint8Array([1, 2, 3])], '3'),
    });
    const { res } = await download(h, { route: 'proxy', proxy: 'https://my.proxy.example/gh', size: 3 });
    expect(res).toEqual({ ok: true, data: { fileName: FILE_NAME, bytes: 3 } });
    expect(downloads).toEqual([`https://my.proxy.example/gh/${GH_URL}`]);
  });

  it("route='direct' 允许 proxy 为空串（忽略代理配置）", async () => {
    installFetch(h, { download: () => streamOf([new Uint8Array([9])], '1') });
    const { res } = await download(h, { route: 'direct', proxy: '', size: 1 });
    expect(res).toEqual({ ok: true, data: { fileName: FILE_NAME, bytes: 1 } });
  });
});

describe('v1.1.4 下载线路：auto 测速择优与回退', () => {
  /** 直连极慢（64B）、gh-proxy.com 最快（256KiB）、gh-proxy.org 次快（8KiB） */
  const speeds: Record<string, number> = {
    [GH_URL]: 64,
    [PROXY_COM_URL]: 256 * 1024,
    [PROXY_ORG_URL]: 8 * 1024,
  };

  it('auto：探测直连与各代理，直连慢 / 代理快 → 完整下载走最快的代理', async () => {
    const { probes, downloads } = installFetch(h, {
      probe: (url) => probeOf(speeds[url] ?? 32),
      download: () => streamOf([new Uint8Array([1, 2, 3, 4, 5])], '5'),
    });
    const { res, sent } = await download(h, { route: 'auto', proxy: PROXY_COM });
    expect(res).toEqual({ ok: true, data: { fileName: FILE_NAME, bytes: 5 } });
    // 三条候选线路（直连 + 配置代理 + 另一内置预设）各探测一次，带 Range 头
    expect([...probes].sort()).toEqual([GH_URL, PROXY_COM_URL, PROXY_ORG_URL].sort());
    expect(downloads).toEqual([PROXY_COM_URL]);
    expect(sent[sent.length - 1]).toEqual({ phase: 'downloaded', received: 5, total: 5, route: 'gh-proxy.com' });
  });

  it('auto：代理慢 / 直连快 → 完整下载走直连', async () => {
    const { probes, downloads } = installFetch(h, {
      probe: (url) => probeOf(url === GH_URL ? 256 * 1024 : 64),
      download: () => streamOf([new Uint8Array([1, 2, 3, 4, 5])], '5'),
    });
    const { res, sent } = await download(h, { route: 'auto', proxy: PROXY_COM });
    expect(res).toEqual({ ok: true, data: { fileName: FILE_NAME, bytes: 5 } });
    expect(probes.length).toBe(3);
    expect(downloads).toEqual([GH_URL]);
    expect(sent[sent.length - 1]!.route).toBe('GitHub');
  });

  it('auto：探测请求带 Range 头且限定前 256KiB；无 content-length 也不影响完整下载', async () => {
    installFetch(h, {
      probe: (url) => probeOf(url === GH_URL ? 256 * 1024 : 64),
      download: () => streamOf([new Uint8Array([1, 2, 3, 4, 5])], '5'),
    });
    const { res } = await download(h, { route: 'auto', proxy: PROXY_COM });
    expect(res.ok).toBe(true);
    const probeCall = h.netFetch.mock.calls.find((c) => (c[1] as FetchInit).headers?.Range !== undefined);
    expect(probeCall).toBeDefined();
    const init = probeCall![1] as FetchInit;
    expect(init.method).toBe('GET');
    expect(init.redirect).toBe('follow');
    expect(init.headers?.Range).toBe(`bytes=0-${256 * 1024 - 1}`);
    expect(init.signal).toBeDefined();
  });

  it('auto：最快线路完整下载失败 → 回退到次快线路成功', async () => {
    const { downloads } = installFetch(h, {
      probe: (url) => probeOf(speeds[url] ?? 32),
      download: (url) => {
        if (url === PROXY_COM_URL) return { ok: false, status: 502, headers: { get: () => null }, body: null };
        return streamOf([new Uint8Array([1, 2, 3, 4, 5])], '5');
      },
    });
    const { res, sent } = await download(h, { route: 'auto', proxy: PROXY_COM });
    expect(res).toEqual({ ok: true, data: { fileName: FILE_NAME, bytes: 5 } });
    // 先试最快的 gh-proxy.com（失败），再回退到次快的 gh-proxy.org
    expect(downloads).toEqual([PROXY_COM_URL, PROXY_ORG_URL]);
    expect(sent[sent.length - 1]).toEqual({ phase: 'downloaded', received: 5, total: 5, route: 'gh-proxy.org' });
    expect(fs.existsSync(partPathOf(h))).toBe(false);
  });

  it('auto：全部线路完整下载失败 → NETWORK_ERROR，.part 清理，install 拒绝', async () => {
    const { downloads } = installFetch(h, {
      probe: (url) => probeOf(speeds[url] ?? 32),
      download: () => {
        throw new Error('stream reset');
      },
    });
    const { res, sent } = await download(h, { route: 'auto', proxy: PROXY_COM });
    expect(res).toMatchObject({ ok: false, error: { code: 'NETWORK_ERROR' } });
    expect(downloads).toEqual([PROXY_COM_URL, PROXY_ORG_URL, GH_URL]);
    expect(fs.existsSync(partPathOf(h))).toBe(false);
    expect(fs.existsSync(path.join(h.tempDir, 'starCheck-update', FILE_NAME))).toBe(false);
    expect(sent[sent.length - 1]!.phase).toBe('error');
    const { sender } = makeSender();
    expect(await h.handlers.get('starcheck:update-install')!({ sender })).toMatchObject({
      ok: false,
      error: { code: 'PLATFORM_ERROR' },
    });
  });

  it('auto：全部探测失败 → 退化为按候选顺序（直连优先）尝试完整下载；直连成功即成功', async () => {
    const { probes, downloads } = installFetch(h, {
      probe: () => {
        throw new Error('probe failed');
      },
      download: () => streamOf([new Uint8Array([1, 2, 3, 4, 5])], '5'),
    });
    const { res, sent } = await download(h, { route: 'auto', proxy: PROXY_COM });
    expect(res).toEqual({ ok: true, data: { fileName: FILE_NAME, bytes: 5 } });
    expect(probes.length).toBe(3);
    // 探测全失败 ≠ 下载不可用：按原始候选顺序（直连优先）发起完整下载
    expect(downloads).toEqual([GH_URL]);
    expect(sent[sent.length - 1]).toEqual({ phase: 'downloaded', received: 5, total: 5, route: 'GitHub' });
    expect(fs.existsSync(partPathOf(h))).toBe(false);
    expect(fs.existsSync(path.join(h.tempDir, 'starCheck-update', FILE_NAME))).toBe(true);
  });

  it('auto：全部探测失败且全部完整下载也失败 → NETWORK_ERROR、清理 .part', async () => {
    const { probes, downloads } = installFetch(h, {
      probe: () => {
        throw new Error('probe failed');
      },
      download: () => {
        throw new Error('download failed');
      },
    });
    const { res, sent } = await download(h, { route: 'auto', proxy: PROXY_COM });
    expect(res).toMatchObject({ ok: false, error: { code: 'NETWORK_ERROR' } });
    expect(probes.length).toBe(3);
    // 退化后按原始候选顺序全部试过（直连 → 配置代理 → 另一预设）
    expect(downloads).toEqual([GH_URL, PROXY_COM_URL, PROXY_ORG_URL]);
    expect(fs.existsSync(partPathOf(h))).toBe(false);
    expect(fs.existsSync(path.join(h.tempDir, 'starCheck-update', FILE_NAME))).toBe(false);
    expect(sent[sent.length - 1]!.phase).toBe('error');
  });

  it('auto：探测返回非 2xx / 非 200-206 状态 → 视为该线路失败', async () => {
    const { downloads } = installFetch(h, {
      probe: (url) => {
        if (url === GH_URL) return { ok: false, status: 503, headers: { get: () => null }, body: null };
        if (url === PROXY_COM_URL) return streamOf([new Uint8Array(16)], null, 500);
        return probeOf(1024);
      },
      download: () => streamOf([new Uint8Array([1, 2, 3, 4, 5])], '5'),
    });
    const { res } = await download(h, { route: 'auto', proxy: PROXY_COM });
    expect(res.ok).toBe(true);
    expect(downloads).toEqual([PROXY_ORG_URL]);
  });
});

describe('v1.1.4 下载线路：参数校验与取消', () => {
  it('非法 route（缺失 / 非三值 / 非字符串）→ VALIDATION_ERROR，且不发起 net.fetch', async () => {
    for (const route of [undefined, '', 'fast', 'AUTO', 1, null, {}, 'auto ']) {
      const { res } = await download(h, { route, proxy: PROXY_COM });
      expect(res.ok, String(route)).toBe(false);
      expect(res.error?.code, String(route)).toBe('VALIDATION_ERROR');
    }
    expect(h.netFetch).not.toHaveBeenCalled();
  });

  it('非法 proxy（http / 带 query / 带 hash / 空 host / 带凭证 / 超长 / 非字符串）→ VALIDATION_ERROR', async () => {
    const badProxies: unknown[] = [
      'http://gh-proxy.com/',
      'https://gh-proxy.com/?a=1',
      'https://gh-proxy.com/#x',
      'https:///path',
      'https://user:pass@gh-proxy.com/',
      `https://gh-proxy.com/${'a'.repeat(300)}`,
      'gh-proxy.com',
      '',
      null,
      123,
    ];
    for (const proxy of badProxies) {
      for (const route of ['proxy', 'auto']) {
        const { res } = await download(h, { route, proxy });
        expect(res.ok, `${route}/${String(proxy)}`).toBe(false);
        expect(res.error?.code, `${route}/${String(proxy)}`).toBe('VALIDATION_ERROR');
      }
    }
    expect(h.netFetch).not.toHaveBeenCalled();
  });

  it('自定义合法 https 前缀被接受（含端口与子路径）', async () => {
    const { downloads } = installFetch(h, {
      download: () => streamOf([new Uint8Array([1, 2])], '2'),
    });
    const { res } = await download(h, { route: 'proxy', proxy: 'https://proxy.example.com:8443/mirror/', size: 2 });
    expect(res).toEqual({ ok: true, data: { fileName: FILE_NAME, bytes: 2 } });
    expect(downloads).toEqual([`https://proxy.example.com:8443/mirror/${GH_URL}`]);
  });

  it('探测中取消（update-cancel）→ CANCELLED、无完整下载、.part 清理', async () => {
    const { probes, downloads } = installFetch(h, {
      probe: (_url, init) =>
        new Promise((_resolve, reject) => {
          const signal = init.signal;
          const abort = (): void => {
            const err = new Error('The operation was aborted');
            err.name = 'AbortError';
            reject(err);
          };
          if (!signal) return;
          if (signal.aborted) {
            abort();
            return;
          }
          signal.addEventListener('abort', abort);
        }),
      download: () => streamOf([new Uint8Array([1, 2, 3, 4, 5])], '5'),
    });

    const { sender, sent } = makeSender();
    const handler = h.handlers.get('starcheck:update-download')!;
    const pending = handler({ sender }, { url: GH_URL, fileName: FILE_NAME, size: 5, route: 'auto', proxy: PROXY_COM });
    // 等探测请求真正发出（mkdir 是真实异步 IO，setImmediate 轮次不足以保证）
    await vi.waitFor(() => expect(probes.length).toBeGreaterThan(0));

    expect(await h.handlers.get('starcheck:update-cancel')!({ sender })).toEqual({ ok: true, data: null });
    const res = await pending;

    expect(res).toMatchObject({ ok: false, error: { code: 'CANCELLED' } });
    expect(downloads).toEqual([]);
    expect(sent[sent.length - 1]!.phase).toBe('cancelled');
    expect(fs.existsSync(partPathOf(h))).toBe(false);
    expect(fs.existsSync(path.join(h.tempDir, 'starCheck-update', FILE_NAME))).toBe(false);
  });
});

describe('v1.1.4 下载线路：原有安全约束在代理线路同样生效', () => {
  it('非 starCheck 下载路径仍 UNSAFE_URL（即使代理合法）', async () => {
    const badUrls = [
      'https://github.com/other/repo/releases/download/v1.4.0/x.exe',
      'https://github.com/ASlien/starCheck/releases/download/',
      'https://github.com/ASlien/starCheck/releases/latest',
      'https://github.com/ASlien/starCheck/releases/download/../../../../other/repo/releases/download/v1.4.0/x.exe',
    ];
    for (const url of badUrls) {
      const { res } = await download(h, { url, route: 'proxy', proxy: PROXY_COM, fileName: 'x.exe' });
      expect(res.ok, url).toBe(false);
      expect(res.error?.code, url).toBe('UNSAFE_URL');
    }
    expect(h.netFetch).not.toHaveBeenCalled();
  });

  it('非法文件名 / 超限 size 仍 VALIDATION_ERROR', async () => {
    for (const fileName of ['../evil.exe', 'a.txt', '', 123]) {
      const { res } = await download(h, { fileName, route: 'proxy', proxy: PROXY_COM });
      expect(res.ok, String(fileName)).toBe(false);
      expect(res.error?.code, String(fileName)).toBe('VALIDATION_ERROR');
    }
    for (const size of [0, -1, Number.NaN, 300 * 1024 * 1024 + 1]) {
      const { res } = await download(h, { size, route: 'proxy', proxy: PROXY_COM });
      expect(res.ok, String(size)).toBe(false);
      expect(res.error?.code, String(size)).toBe('VALIDATION_ERROR');
    }
    expect(h.netFetch).not.toHaveBeenCalled();
  });

  it('额外字段（严格五字段）→ VALIDATION_ERROR', async () => {
    for (const extra of [{ path: 'C:\\evil.exe' }, { args: ['/S'] }, { command: 'calc.exe' }]) {
      const { res } = await download(h, { route: 'direct', proxy: '', ...extra });
      expect(res.ok, JSON.stringify(extra)).toBe(false);
      expect(res.error?.code).toBe('VALIDATION_ERROR');
    }
    expect(h.netFetch).not.toHaveBeenCalled();
  });

  it('content-length 不一致在代理线路同样失败（不 rename、清理 .part）', async () => {
    installFetch(h, {
      download: () => streamOf([new Uint8Array([1, 2, 3, 4, 5])], '10'),
    });
    const { res } = await download(h, { route: 'proxy', proxy: PROXY_COM, size: 10 });
    expect(res.ok).toBe(false);
    expect(res.error?.code).toBe('NETWORK_ERROR');
    expect(fs.existsSync(partPathOf(h))).toBe(false);
    expect(fs.existsSync(path.join(h.tempDir, 'starCheck-update', FILE_NAME))).toBe(false);
  });
});

/* ------------------------------------------------------------------ *
 * v1.1.4 QA 补充（覆盖缺口）：
 *  - 探测响应忽略 Range（200 + 整包）时是否严格止步于 256 KiB 并 cancel；
 *  - 探测 6s 超时语义（超时 → 该线路探测失败；全部超时 → 退化为按候选顺序（直连优先）尝试完整下载）；
 *  - 候选线路去重（自定义前缀与内置预设等价时不重复探测）；
 *  - main.cjs 与 src/lib/update-route.ts 的 normalizeProxyPrefix 行为一致性。
 * ------------------------------------------------------------------ */

/** 忽略 Range、始终 200 返回「整包」的大流；记录每个 URL 被读了几块与是否被 cancel。 */
function bigStream(
  url: string,
  reads: Map<string, number>,
  cancels: Map<string, number>,
  chunkBytes: number,
  totalChunks: number,
): unknown {
  reads.set(url, 0);
  cancels.set(url, 0);
  return {
    ok: true,
    status: 200,
    headers: { get: (name: string) => (name.toLowerCase() === 'content-length' ? '92765104' : null) },
    body: {
      getReader: () => ({
        read: async () => {
          const n = reads.get(url) ?? 0;
          if (n >= totalChunks) return { done: true, value: undefined };
          reads.set(url, n + 1);
          return { done: false, value: new Uint8Array(chunkBytes) };
        },
        cancel: async () => {
          cancels.set(url, (cancels.get(url) ?? 0) + 1);
        },
      }),
    },
  };
}

describe('v1.1.4 下载线路：探测边界（QA 补充）', () => {
  it('auto：探测返回 200（忽略 Range）时只读满 256KiB 即停止并 reader.cancel()，不会读完整个包', async () => {
    const CHUNK = 64 * 1024;
    const reads = new Map<string, number>();
    const cancels = new Map<string, number>();
    installFetch(h, {
      probe: (url) => bigStream(url, reads, cancels, CHUNK, 100),
      download: () => streamOf([new Uint8Array([1, 2, 3, 4, 5])], '5'),
    });

    const { res } = await download(h, { route: 'auto', proxy: PROXY_COM });
    expect(res).toEqual({ ok: true, data: { fileName: FILE_NAME, bytes: 5 } });
    for (const url of [GH_URL, PROXY_COM_URL, PROXY_ORG_URL]) {
      // 4 × 64KiB = 256KiB 即达上限；100 块的整包不会被读完
      expect(reads.get(url), url).toBe(4);
      expect(cancels.get(url), url).toBe(1);
    }
  });

  it('auto：探测 6s 超时 → 该线路探测失败；全部超时 → 退化为按候选顺序（直连优先）尝试完整下载', async () => {
    // 只伪造 setTimeout / clearTimeout，保留真实 IO 与其他调度器
    const realSetTimeout = globalThis.setTimeout;
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const { probes, downloads } = installFetch(h, {
        probe: (_url, init) =>
          new Promise((_resolve, reject) => {
            const signal = init.signal;
            const abort = (): void => {
              const err = new Error('The operation was aborted');
              err.name = 'AbortError';
              reject(err);
            };
            if (!signal) return;
            if (signal.aborted) {
              abort();
              return;
            }
            signal.addEventListener('abort', abort);
          }),
        download: () => streamOf([new Uint8Array([1, 2, 3, 4, 5])], '5'),
      });

      const { sender, sent } = makeSender();
      const handler = h.handlers.get('starcheck:update-download')!;
      const pending = handler(
        { sender },
        { url: GH_URL, fileName: FILE_NAME, size: 5, route: 'auto', proxy: PROXY_COM },
      ) as Promise<{ ok: boolean; error?: { code: string } }>;

      // mkdir 为真实异步 IO：用未被伪造的 setTimeout 轮询到三条探测都发出
      for (let i = 0; i < 100 && probes.length < 3; i++) {
        await new Promise<void>((resolve) => realSetTimeout(resolve, 5));
      }
      expect(probes.length).toBe(3);

      // 5.9s：尚未越过 6s 超时，不应有结论（既未开始完整下载，也未返回失败）
      await vi.advanceTimersByTimeAsync(5900);
      expect(downloads).toEqual([]);
      // 越过 6000ms → 三条探测全部超时失败 → 退化为按候选顺序（直连优先）尝试完整下载
      await vi.advanceTimersByTimeAsync(200);

      const res = await pending;
      expect(res).toEqual({ ok: true, data: { fileName: FILE_NAME, bytes: 5 } });
      // 退化后按原始候选顺序：直连优先，成功即止
      expect(downloads).toEqual([GH_URL]);
      expect(sent[sent.length - 1]).toEqual({ phase: 'downloaded', received: 5, total: 5, route: 'GitHub' });
      expect(fs.existsSync(partPathOf(h))).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('auto：候选去重——自定义前缀与内置预设等价（无尾斜杠）时仍只探测 3 条线路', async () => {
    const { probes } = installFetch(h, {
      probe: () => probeOf(1024),
      download: () => streamOf([new Uint8Array([1, 2, 3, 4, 5])], '5'),
    });
    const { res } = await download(h, { route: 'auto', proxy: 'https://gh-proxy.com', size: 5 });
    expect(res.ok).toBe(true);
    expect(probes.length).toBe(3);
    expect(new Set(probes).size).toBe(3);
  });

  it('auto：自定义前缀不在预设内 → 直连 + 自定义 + 2 个内置预设 = 4 条候选', async () => {
    const { probes } = installFetch(h, {
      probe: () => probeOf(1024),
      download: () => streamOf([new Uint8Array([1, 2, 3, 4, 5])], '5'),
    });
    const { res } = await download(h, { route: 'auto', proxy: 'https://my.proxy.example/gh', size: 5 });
    expect(res.ok).toBe(true);
    expect(probes.length).toBe(4);
    expect(new Set(probes).size).toBe(4);
    expect(probes).toContain(`https://my.proxy.example/gh/${GH_URL}`);
  });

  it('代理前缀归一化：main.cjs 与 src/lib/update-route.ts 的接受/拒绝与拼接结果完全一致', async () => {
    const cases = [
      'https://gh-proxy.com',
      '  https://gh-proxy.com/  ',
      'HTTPS://GH-PROXY.COM/',
      'https://gh-proxy.com:443/',
      'https://gh-proxy.com:8443/',
      'https://gh-proxy.com/mirror',
      'https://gh-proxy.com/a/../b',
      'https://gh-proxy.com/%2e%2e/',
      'https://gh-proxy.com//',
      'https://gh-proxy.com/?',
      'https://gh-proxy.com/#',
      'https://@gh-proxy.com/',
      'https://gh-proxy.com./',
      'https://gh-proxy.com:99999/',
      'https://user@gh-proxy.com/',
      'https://user:pass@gh-proxy.com/',
      'https://gh-proxy.com/?a=1',
      'https://gh-proxy.com/#x',
      'http://gh-proxy.com/',
      'https:///path',
      'https://',
      'https:///',
      'https://evil.com\\@github.com/',
      'https://127.0.0.1/',
      'https://[::1]/',
      'https://gh-proxy.com:0/',
      `https://gh-proxy.com/${'a'.repeat(300)}`,
      '',
    ];

    for (const raw of cases) {
      const expected = normalizeProxyPrefix(raw);
      const { downloads } = installFetch(h, { download: () => streamOf([new Uint8Array([1])], '1') });
      const { res } = await download(h, { route: 'proxy', proxy: raw, size: 1 });
      if (expected === null) {
        expect(res.ok, `应拒绝：${raw}`).toBe(false);
        expect(res.error?.code, `应拒绝：${raw}`).toBe('VALIDATION_ERROR');
        expect(downloads, `应拒绝：${raw}`).toEqual([]);
      } else {
        expect(res.ok, `应接受：${raw}`).toBe(true);
        expect(downloads, `应接受：${raw}`).toEqual([`${expected}${GH_URL}`]);
      }
    }
  });
});
