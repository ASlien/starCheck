import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * v1.1.5：同步加速代理（主进程 starcheck:http 的 proxyPrefix 支持 + preload 透传）。
 * - 复用 update-routing 的最小 electron mock（net.fetch 为 vi.fn()），不发起真实网络请求；
 * - 覆盖：默认直连、代理成功、GitHub 真实错误（带 x-github-request-id）不误回退、
 *   代理错误页 / 传输失败 / 超时 / 5xx → 回退直连、代理与直连都失败、非法前缀、
 *   github.com 端点忽略代理、取消不回退、直连超时、响应体过大。
 */

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const MAIN_PATH = path.join(ROOT, 'electron', 'main.cjs');
const PRELOAD_PATH = path.join(ROOT, 'electron', 'preload.cjs');

const Module = require('node:module') as unknown as {
  _load: (request: string, parent: unknown, isMain: boolean) => unknown;
};

const UNCAUGHT_BASELINE = process.listeners('uncaughtException').length;

type Listener = (...args: any[]) => void;
type Handler = (event: unknown, ...args: unknown[]) => unknown;

const API_USER = 'https://api.github.com/user';
const API_STARRED = 'https://api.github.com/user/starred?per_page=100&page=1';
const PROXY = 'https://gh-proxy.com/';
const PROXY_USER = `${PROXY}${API_USER}`;

interface Harness {
  handlers: Map<string, Handler>;
  onHandlers: Map<string, Listener[]>;
  netFetch: ReturnType<typeof vi.fn>;
  bridge: Record<string, any>;
  invokeCalls: Array<{ channel: string; args: unknown[] }>;
  tempDir: string;
  userDataDir: string;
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
  const emitter = process as unknown as NodeJS.EventEmitter;
  for (const ev of ['uncaughtException', 'unhandledRejection'] as const) {
    const all = emitter.listeners(ev);
    for (const fn of all.slice(UNCAUGHT_BASELINE)) emitter.removeListener(ev, fn as (...args: unknown[]) => void);
  }
});

function createHarness(): Harness {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'starcheck-sync-routing-temp-'));
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'starcheck-sync-routing-ud-'));
  createdDirs.push(tempDir, userDataDir);

  const handlers = new Map<string, Handler>();
  const onHandlers = new Map<string, Listener[]>();
  const netFetch = vi.fn();
  const invokeCalls: Array<{ channel: string; args: unknown[] }> = [];
  const harness: Harness = {
    handlers,
    onHandlers,
    netFetch,
    bridge: {},
    invokeCalls,
    tempDir,
    userDataDir,
  };

  const app = {
    isPackaged: true,
    getVersion: () => '1.1.5',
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
      on: (ch: string, fn: Listener) => {
        const arr = onHandlers.get(ch) ?? [];
        arr.push(fn);
        onHandlers.set(ch, arr);
      },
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
    if (request === 'node:child_process' || request === 'child_process') return { spawn: vi.fn() };
    return original.apply(this, [request, parent, isMain]);
  };
  try {
    delete require.cache[MAIN_PATH];
    require(MAIN_PATH);
  } finally {
    Module._load = original;
  }

  // preload：复用同一组 handlers 记录 invoke 调用参数
  const ipcRenderer = {
    invoke: (channel: string, ...args: unknown[]) => {
      invokeCalls.push({ channel, args });
      return Promise.resolve({ ok: true, data: null });
    },
    send: vi.fn(),
    on: vi.fn(),
    removeListener: vi.fn(),
  };
  const preloadElectron = {
    contextBridge: {
      exposeInMainWorld: (_key: string, value: Record<string, any>) => {
        harness.bridge = value;
      },
    },
    ipcRenderer,
  };
  const originalLoad = Module._load;
  Module._load = function (request: string, parent: unknown, isMain: boolean) {
    if (request === 'electron') return preloadElectron;
    return originalLoad.apply(this, [request, parent, isMain]);
  };
  try {
    delete require.cache[PRELOAD_PATH];
    require(PRELOAD_PATH);
  } finally {
    Module._load = originalLoad;
  }

  return harness;
}

async function load(h: Harness): Promise<void> {
  await new Promise<void>((resolve) => setImmediate(resolve));
  await new Promise<void>((resolve) => setImmediate(resolve));
  expect(h.handlers.has('starcheck:http')).toBe(true);
}

interface MockRes {
  ok: boolean;
  status: number;
  headers: {
    get: (name: string) => string | null;
    forEach: (cb: (value: string, key: string) => void) => void;
  };
  text: () => Promise<string>;
}

/** 构造 net.fetch 的响应替身（headers 键大小写不敏感，支持 get 与 forEach）。 */
function resOf(status: number, body: string, headers: Record<string, string> = {}): MockRes {
  const map = new Map<string, string>();
  for (const [k, v] of Object.entries(headers)) map.set(k.toLowerCase(), v);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: (name: string) => map.get(name.toLowerCase()) ?? null,
      forEach: (cb: (value: string, key: string) => void) => {
        for (const [k, v] of map) cb(v, k);
      },
    },
    text: async () => body,
  };
}

function abortError(): Error {
  const e = new Error('The operation was aborted');
  e.name = 'AbortError';
  return e;
}

/** 永不 resolve 的请求：直到 signal abort 才以 AbortError 拒绝（模拟代理超时/取消）。 */
function hangUntilAbort(init: { signal?: AbortSignal }): Promise<never> {
  return new Promise<never>((_resolve, reject) => {
    const signal = init?.signal;
    if (!signal) return;
    if (signal.aborted) {
      reject(abortError());
      return;
    }
    signal.addEventListener('abort', () => reject(abortError()), { once: true });
  });
}

interface HttpInit {
  method?: string;
  headers?: Record<string, string>;
  body?: unknown;
  signal?: AbortSignal;
  redirect?: string;
}

type FetchPlan = (url: string, init: HttpInit) => MockRes | Promise<MockRes>;

function installFetch(h: Harness, plan: FetchPlan): string[] {
  const urls: string[] = [];
  h.netFetch.mockImplementation(async (url: string, init: HttpInit = {}) => {
    urls.push(url);
    return await plan(url, init);
  });
  return urls;
}

function callHttp(
  h: Harness,
  req: Record<string, unknown>,
): Promise<{ ok: boolean; data?: any; error?: { code: string; message?: string } }> {
  const handler = h.handlers.get('starcheck:http');
  expect(handler).toBeDefined();
  return Promise.resolve(handler!({ sender: {} }, req) as any);
}

function baseReq(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    requestId: 'req-1',
    url: API_USER,
    method: 'GET',
    headers: { Authorization: 'Bearer tok', Accept: 'application/vnd.github+json' },
    body: null,
    timeoutMs: 5000,
    ...extra,
  };
}

describe('starcheck:http · 默认直连（不改变既有语义）', () => {
  it('不带 proxyPrefix：只请求一次 api.github.com 原地址，并原样返回状态/小写响应头/正文', async () => {
    const h = createHarness();
    await load(h);
    const seen: HttpInit[] = [];
    const urls = installFetch(h, (_url, init) => {
      seen.push(init);
      return resOf(200, '{"login":"aslien"}', { 'X-GitHub-Request-Id': 'ABC:123', 'Content-Type': 'application/json' });
    });
    const r = await callHttp(h, baseReq());
    expect(r.ok).toBe(true);
    expect(urls).toEqual([API_USER]);
    expect(seen[0]!.method).toBe('GET');
    expect(seen[0]!.headers?.Authorization).toBe('Bearer tok');
    expect(r.data).toEqual({
      status: 200,
      headers: { 'x-github-request-id': 'ABC:123', 'content-type': 'application/json' },
      body: '{"login":"aslien"}',
    });
  });

  it('直连超时 → TIMEOUT', async () => {
    const h = createHarness();
    await load(h);
    installFetch(h, (_url, init) => hangUntilAbort(init));
    const r = await callHttp(h, baseReq({ timeoutMs: 30 }));
    expect(r.ok).toBe(false);
    expect(r.error?.code).toBe('TIMEOUT');
  });

  it('直连响应体过大（content-length 超限）→ UNKNOWN 且不返回正文', async () => {
    const h = createHarness();
    await load(h);
    installFetch(h, () => resOf(200, 'x', { 'content-length': String(11 * 1024 * 1024) }));
    const r = await callHttp(h, baseReq());
    expect(r.ok).toBe(false);
    expect(r.error?.code).toBe('UNKNOWN');
  });

  it('直连网络错误 → NETWORK_ERROR；证书错误给出证书提示', async () => {
    const h = createHarness();
    await load(h);
    h.netFetch.mockRejectedValueOnce(Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNRESET' } }));
    const r1 = await callHttp(h, baseReq());
    expect(r1.ok).toBe(false);
    expect(r1.error?.code).toBe('NETWORK_ERROR');
    expect(r1.error?.message).toBe('无法连接 GitHub，请检查网络或代理设置');

    h.netFetch.mockRejectedValueOnce(
      Object.assign(new Error('fetch failed'), { cause: { code: 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY' } }),
    );
    const r2 = await callHttp(h, baseReq({ requestId: 'req-2' }));
    expect(r2.ok).toBe(false);
    expect(r2.error?.code).toBe('NETWORK_ERROR');
    expect(r2.error?.message).toBe('GitHub 证书校验失败，请检查网络代理或系统时间');
  });
});

describe('starcheck:http · 同步加速代理（proxyPrefix）', () => {
  it('代理成功：仅请求一次代理地址（前缀 + 原始 api.github.com 地址，保留查询串），Authorization 透传', async () => {
    const h = createHarness();
    await load(h);
    const seen: HttpInit[] = [];
    const urls = installFetch(h, (_url, init) => {
      seen.push(init);
      return resOf(200, '[]', { 'X-GitHub-Request-Id': 'P:1', 'Content-Type': 'application/json' });
    });
    const r = await callHttp(h, baseReq({ url: API_STARRED, proxyPrefix: PROXY }));
    expect(r.ok).toBe(true);
    expect(urls).toEqual([`${PROXY}${API_STARRED}`]);
    expect(seen[0]!.headers?.Authorization).toBe('Bearer tok');
    expect(r.data?.status).toBe(200);
    expect(r.data?.body).toBe('[]');
  });

  it('代理前缀未带尾斜杠也会被归一化后再拼接', async () => {
    const h = createHarness();
    await load(h);
    const urls = installFetch(h, () => resOf(200, '{}'));
    const r = await callHttp(h, baseReq({ proxyPrefix: 'https://gh-proxy.org' }));
    expect(r.ok).toBe(true);
    expect(urls).toEqual([`https://gh-proxy.org/${API_USER}`]);
  });

  it('代理返回 GitHub 真实错误（4xx 且带 x-github-request-id）→ 原样交给渲染层，不误回退直连', async () => {
    const h = createHarness();
    await load(h);
    const urls = installFetch(h, () =>
      resOf(401, '{"message":"Bad credentials"}', { 'x-github-request-id': 'G:401', 'content-type': 'application/json' }),
    );
    const r = await callHttp(h, baseReq({ proxyPrefix: PROXY }));
    expect(r.ok).toBe(true);
    expect(r.data?.status).toBe(401);
    expect(r.data?.headers['x-github-request-id']).toBe('G:401');
    expect(urls).toEqual([PROXY_USER]);
  });

  it('代理错误页（403/404/429/502 且无 x-github-request-id）→ 自动回退直连并返回直连结果', async () => {
    for (const status of [403, 404, 429, 502]) {
      const h = createHarness();
      await load(h);
      const urls = installFetch(h, (url) =>
        url.startsWith(PROXY) ? resOf(status, '<html>proxy error</html>', { 'content-type': 'text/html' }) : resOf(200, '{"ok":true}'),
      );
      const r = await callHttp(h, baseReq({ proxyPrefix: PROXY }));
      expect(r.ok, `status ${status}`).toBe(true);
      expect(r.data?.status).toBe(200);
      expect(r.data?.body).toBe('{"ok":true}');
      expect(urls).toEqual([PROXY_USER, API_USER]);
    }
  });

  it('代理传输失败（网络错误）→ 回退直连', async () => {
    const h = createHarness();
    await load(h);
    const urls: string[] = [];
    h.netFetch.mockImplementation(async (url: string) => {
      urls.push(url);
      if (url.startsWith(PROXY)) throw Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNRESET' } });
      return resOf(200, '{"login":"aslien"}');
    });
    const r = await callHttp(h, baseReq({ proxyPrefix: PROXY }));
    expect(r.ok).toBe(true);
    expect(r.data?.status).toBe(200);
    expect(urls).toEqual([PROXY_USER, API_USER]);
  });

  it('代理超时（占单次请求 60% 预算）→ 回退直连成功', async () => {
    const h = createHarness();
    await load(h);
    const urls = installFetch(h, (url, init) => (url.startsWith(PROXY) ? hangUntilAbort(init) : resOf(200, '{"ok":1}')));
    // timeoutMs=1000 → 代理预算 = max(500, min(600, 500)) = 500ms
    const r = await callHttp(h, baseReq({ proxyPrefix: PROXY, timeoutMs: 1000 }));
    expect(r.ok).toBe(true);
    expect(r.data?.status).toBe(200);
    expect(urls).toEqual([PROXY_USER, API_USER]);
  });

  it('代理与直连都失败 → NETWORK_ERROR（两次尝试：代理 + 直连）', async () => {
    const h = createHarness();
    await load(h);
    const urls: string[] = [];
    h.netFetch.mockImplementation(async (url: string) => {
      urls.push(url);
      throw Object.assign(new Error('fetch failed'), { cause: { code: 'ENOTFOUND' } });
    });
    const r = await callHttp(h, baseReq({ proxyPrefix: PROXY }));
    expect(r.ok).toBe(false);
    expect(r.error?.code).toBe('NETWORK_ERROR');
    expect(urls).toEqual([PROXY_USER, API_USER]);
  });

  it('代理返回响应体过大 → 视为代理失败并回退直连', async () => {
    const h = createHarness();
    await load(h);
    const urls = installFetch(h, (url) =>
      url.startsWith(PROXY) ? resOf(200, 'x', { 'content-length': String(11 * 1024 * 1024) }) : resOf(200, '{"ok":1}'),
    );
    const r = await callHttp(h, baseReq({ proxyPrefix: PROXY }));
    expect(r.ok).toBe(true);
    expect(r.data?.body).toBe('{"ok":1}');
    expect(urls).toEqual([PROXY_USER, API_USER]);
  });

  it('非法 proxyPrefix → VALIDATION_ERROR，不发起任何网络请求', async () => {
    const h = createHarness();
    await load(h);
    installFetch(h, () => resOf(200, '{}'));
    for (const bad of ['http://gh-proxy.com/', 'https://gh-proxy.com/?a=1', 'https://u:p@gh-proxy.com/', 'not a url']) {
      const r = await callHttp(h, baseReq({ proxyPrefix: bad }));
      expect(r.ok, bad).toBe(false);
      expect(r.error?.code, bad).toBe('VALIDATION_ERROR');
    }
    expect(h.netFetch).not.toHaveBeenCalled();
  });

  it('前缀合法但请求不适用代理（api.github.com 根路径）→ 记日志并直连，不报 VALIDATION_ERROR', async () => {
    const h = createHarness();
    await load(h);
    const urls = installFetch(h, () => resOf(200, '{}'));
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const r = await callHttp(h, baseReq({ url: 'https://api.github.com/', proxyPrefix: PROXY }));
      expect(r.ok).toBe(true);
      expect(r.data?.status).toBe(200);
      expect(urls).toEqual(['https://api.github.com/']);
      expect(errSpy.mock.calls.some((c) => String(c[0]).includes('api proxy skipped'))).toBe(true);
    } finally {
      errSpy.mockRestore();
    }
  });

  it('极小 timeoutMs：代理预算夹紧到 timeoutMs 内，超时后仍回退直连成功', async () => {
    const h = createHarness();
    await load(h);
    const urls = installFetch(h, (url, init) => (url.startsWith(PROXY) ? hangUntilAbort(init) : resOf(200, '{"ok":1}')));
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const started = Date.now();
      const r = await callHttp(h, baseReq({ proxyPrefix: PROXY, timeoutMs: 30 }));
      const elapsed = Date.now() - started;
      expect(r.ok).toBe(true);
      expect(r.data?.status).toBe(200);
      expect(urls).toEqual([PROXY_USER, API_USER]);
      // 旧实现会按 API_PROXY_MIN_BUDGET_MS=500ms 等代理超时；夹紧后应远小于 500ms
      expect(elapsed).toBeLessThan(450);
    } finally {
      errSpy.mockRestore();
    }
  });

  it('github.com 端点（OAuth 设备码）即使携带 proxyPrefix 也忽略并直连', async () => {
    const h = createHarness();
    await load(h);
    const urls = installFetch(h, () => resOf(200, '{}'));
    const r = await callHttp(
      h,
      baseReq({ url: 'https://github.com/login/device/code', method: 'POST', body: 'client_id=x', proxyPrefix: PROXY }),
    );
    expect(r.ok).toBe(true);
    expect(urls).toEqual(['https://github.com/login/device/code']);
  });

  it('代理请求进行中被取消（http-abort）→ CANCELLED，不回退直连', async () => {
    const h = createHarness();
    await load(h);
    const urls = installFetch(h, (_url, init) => hangUntilAbort(init));
    const pending = callHttp(h, baseReq({ proxyPrefix: PROXY, requestId: 'cancel-me', timeoutMs: 10000 }));
    await new Promise<void>((resolve) => setImmediate(resolve));
    await new Promise<void>((resolve) => setImmediate(resolve));
    for (const fn of h.onHandlers.get('starcheck:http-abort') ?? []) fn({}, 'cancel-me');
    const r = await pending;
    expect(r.ok).toBe(false);
    expect(r.error?.code).toBe('CANCELLED');
    expect(urls).toEqual([PROXY_USER]);
  });
});

describe('preload · http 请求的 proxyPrefix 透传', () => {
  let h: Harness;
  beforeEach(async () => {
    h = createHarness();
    await load(h);
    h.invokeCalls.length = 0;
  });

  it('字符串 proxyPrefix 透传给主进程；省略/空串/非字符串不透传', async () => {
    await h.bridge.http({ requestId: 'a', url: API_USER, method: 'GET', headers: {}, body: null, timeoutMs: 1000, proxyPrefix: PROXY });
    expect(h.invokeCalls[0]!.channel).toBe('starcheck:http');
    expect((h.invokeCalls[0]!.args[0] as Record<string, unknown>).proxyPrefix).toBe(PROXY);

    await h.bridge.http({ requestId: 'b', url: API_USER, method: 'GET', headers: {}, body: null, timeoutMs: 1000 });
    expect('proxyPrefix' in (h.invokeCalls[1]!.args[0] as Record<string, unknown>)).toBe(false);

    await h.bridge.http({ requestId: 'c', url: API_USER, method: 'GET', headers: {}, body: null, timeoutMs: 1000, proxyPrefix: '' });
    expect('proxyPrefix' in (h.invokeCalls[2]!.args[0] as Record<string, unknown>)).toBe(false);

    await h.bridge.http({ requestId: 'd', url: API_USER, method: 'GET', headers: {}, body: null, timeoutMs: 1000, proxyPrefix: 123 });
    expect('proxyPrefix' in (h.invokeCalls[3]!.args[0] as Record<string, unknown>)).toBe(false);
  });
});
