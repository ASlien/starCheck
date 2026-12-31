/**
 * 三端适配层（INTERFACE §6.1 / §7）：HTTP、外链、存储、剪贴板、生命周期、返回键的唯一原生/浏览器能力入口。
 * 依赖方向：只依赖 types / errors。
 */
import { appError, err, normalizeErrorCode, ok, type AppError, type AppErrorCode, type Result } from './errors';
import type { KVAdapter } from './types';

export type PlatformKind = 'electron' | 'capacitor' | 'web';

export interface HttpRequestInit {
  url: string;
  method: 'GET' | 'POST';
  headers?: Record<string, string>; // 键原样发送
  body?: string | null; // 字符串体（如 application/x-www-form-urlencoded 或 JSON）
  timeoutMs?: number; // 默认 30000
  signal?: AbortSignal;
  /**
   * v1.1.5 增量：同步加速代理 https 前缀（仅 Electron 适配层透传给主进程，由主进程校验并拼接）。
   * web / Capacitor 适配层忽略该字段（始终直连）；未设置或空串 = 直连。
   */
  proxyPrefix?: string | null;
}

export interface HttpResponse {
  status: number; // HTTP 状态码；网络错误不走这里
  headers: Record<string, string>; // 键全部小写，值字符串（多值取首个）
  body: string; // 原始文本
}

export type SecureStorageKind = 'electron-safeStorage' | 'capacitor-preferences' | 'web-localStorage';

export interface PlatformAdapter {
  kind: PlatformKind;
  appVersion: string;
  openExternal(url: string): Promise<Result<void>>; // 白名单校验后交给系统浏览器
  http(req: HttpRequestInit): Promise<Result<HttpResponse>>; // 传输层错误 → Err(NETWORK_ERROR|TIMEOUT|CANCELLED)；HTTP 状态码一律 ok
  getPlainStorage(): KVAdapter;
  getSecureStorage(): KVAdapter;
  getSecureStorageKind(): SecureStorageKind;
  copyText(text: string): Promise<Result<void>>; // clipboard 写入；失败 PLATFORM_ERROR
  onResume(cb: () => void): () => void; // 窗口重新聚焦 / App 回到前台 / 页面可见
  onOnline(cb: () => void): () => void; // online 事件或离线→在线
  isOnline(): boolean;
  onBackButton(cb: () => void): () => void; // 仅 Android 硬件/手势返回；其余平台 no-op
}

/** 应用英文名（产品名 / 窗口与包名标识）。 */
export const APP_NAME = 'starCheck';

/** 应用中文名。 */
export const APP_NAME_CN = '观星台';

/** 中英文并列展示名。 */
export const APP_DISPLAY_NAME = `${APP_NAME} · ${APP_NAME_CN}`;

/** 构建期注入的 package.json version（vite define: `__APP_VERSION__`）。 */
export const APP_VERSION: string = (() => {
  try {
    return typeof __APP_VERSION__ === 'string' && __APP_VERSION__ !== '' ? __APP_VERSION__ : '0.0.0';
  } catch {
    return '0.0.0';
  }
})();

function readEnvClientId(): string {
  try {
    const env = import.meta.env as ImportMetaEnv | undefined;
    const v = env?.VITE_GITHUB_CLIENT_ID;
    return typeof v === 'string' ? v.trim() : '';
  } catch {
    return '';
  }
}

/** 构建注入的默认 OAuth Client ID（`VITE_GITHUB_CLIENT_ID`，去空白；未配置为空串）。 */
export const ENV_CLIENT_ID: string = readEnvClientId();

/** Windows 客户端专用：仅保留 Token/授权码登录（vite build --mode win-pat-only）。 */
export const AUTH_PAT_ONLY: boolean = (() => {
  try {
    return __AUTH_PAT_ONLY__ === true;
  } catch {
    return false;
  }
})();

export const EXTERNAL_HOST_ALLOWLIST: readonly string[] = ['github.com', 'www.github.com', 'docs.github.com'];
export const API_HOST_ALLOWLIST: readonly string[] = ['api.github.com', 'github.com'];
export const AVATAR_HOST_ALLOWLIST: readonly string[] = ['avatars.githubusercontent.com'];

const DEFAULT_TIMEOUT_MS = 30000;
const MAX_TIMEOUT_MS = 120000;

function resolveTimeout(ms: number | undefined): number {
  if (typeof ms === 'number' && Number.isFinite(ms) && ms > 0) return Math.min(Math.floor(ms), MAX_TIMEOUT_MS);
  return DEFAULT_TIMEOUT_MS;
}

/** `https:` 且 hostname ∈ API_HOST_ALLOWLIST */
export function isAllowedApiUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && API_HOST_ALLOWLIST.includes(u.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/** `https:` 且 hostname ∈ EXTERNAL_HOST_ALLOWLIST */
export function isAllowedExternalUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && EXTERNAL_HOST_ALLOWLIST.includes(u.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function warn(context: string, code: string): void {
  try {
    // 仅输出错误码与上下文，绝不输出 token / 请求体
    console.warn(`[starCheck][platform] ${context}: ${code}`);
  } catch {
    /* ignore */
  }
}

/* ------------------------------------------------------------------ *
 * 通用：CreateEvent / 生命周期小工具
 * ------------------------------------------------------------------ */

function noopUnsubscribe(): () => void {
  return () => {
    /* no-op */
  };
}

function webIsOnline(): boolean {
  return typeof navigator === 'undefined' || navigator.onLine !== false;
}

function makeRequestId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  } catch {
    /* ignore */
  }
  return `req-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/* ------------------------------------------------------------------ *
 * Electron 桥类型（由 src/lib/global.d.ts 声明 window.starcheck）
 * ------------------------------------------------------------------ */
interface BridgeErrorShape {
  code?: string;
  message?: string;
  status?: number | null;
  retryAfterAt?: string | null;
}

function bridgeErrorToAppError(e: BridgeErrorShape | undefined | null, fallback: AppErrorCode = 'PLATFORM_ERROR'): AppError {
  if (!e || typeof e.code !== 'string') return appError(fallback);
  const code = normalizeErrorCode(e.code, fallback);
  return appError(code, {
    message: typeof e.message === 'string' ? e.message : undefined,
    status: typeof e.status === 'number' ? e.status : null,
    retryAfterAt: typeof e.retryAfterAt === 'string' ? e.retryAfterAt : null,
  });
}

/* ------------------------------------------------------------------ *
 * web（fetch + localStorage）
 * ------------------------------------------------------------------ */

function createLocalStorageAdapter(): KVAdapter {
  return {
    async get(key: string): Promise<string | null> {
      try {
        return window.localStorage.getItem(key);
      } catch (e) {
        warn('localStorage.get', e instanceof Error ? e.name : 'unknown');
        return null;
      }
    },
    async set(key: string, value: string): Promise<void> {
      // 写入失败向上抛出（storage.ts 统一映射为 STORAGE_ERROR）
      window.localStorage.setItem(key, value);
    },
    async remove(key: string): Promise<void> {
      window.localStorage.removeItem(key);
    },
  };
}

async function webHttp(req: HttpRequestInit): Promise<Result<HttpResponse>> {
  if (!isAllowedApiUrl(req.url)) return err(appError('UNSAFE_URL'));
  if (req.signal?.aborted) return err(appError('CANCELLED'));
  const timeoutMs = resolveTimeout(req.timeoutMs);
  const controller = new AbortController();
  let timedOut = false;
  let abortedBySignal = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onAbort = (): void => {
    abortedBySignal = true;
    controller.abort();
  };
  req.signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const res = await fetch(req.url, {
      method: req.method,
      headers: req.headers ?? {},
      body: req.method === 'GET' ? undefined : (req.body ?? undefined),
      signal: controller.signal,
      credentials: 'omit',
      cache: 'no-store',
    });
    const body = await res.text();
    const headers: Record<string, string> = {};
    res.headers.forEach((value, key) => {
      headers[key.toLowerCase()] = value;
    });
    return ok({ status: res.status, headers, body });
  } catch {
    if (timedOut) return err(appError('TIMEOUT'));
    if (abortedBySignal || req.signal?.aborted) return err(appError('CANCELLED'));
    return err(appError('NETWORK_ERROR'));
  } finally {
    clearTimeout(timer);
    req.signal?.removeEventListener('abort', onAbort);
  }
}

async function webCopyText(text: string): Promise<Result<void>> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return ok<void>(undefined);
    }
  } catch {
    /* fallthrough */
  }
  return err(appError('PLATFORM_ERROR'));
}

function createWebAdapter(): PlatformAdapter {
  const plain = createLocalStorageAdapter();
  return {
    kind: 'web',
    appVersion: '0.0.0-web',
    async openExternal(url: string): Promise<Result<void>> {
      if (!isAllowedExternalUrl(url)) return err(appError('UNSAFE_URL'));
      try {
        window.open(url, '_blank', 'noopener,noreferrer');
        return ok<void>(undefined);
      } catch {
        return err(appError('PLATFORM_ERROR'));
      }
    },
    http: webHttp,
    getPlainStorage: () => plain,
    getSecureStorage: () => plain, // web 预览：安全存储等同明文（仅开发预览，文档标注不安全）
    getSecureStorageKind: () => 'web-localStorage',
    copyText: webCopyText,
    onResume(cb: () => void): () => void {
      if (typeof document === 'undefined') return noopUnsubscribe();
      const handler = (): void => {
        if (document.visibilityState === 'visible') cb();
      };
      document.addEventListener('visibilitychange', handler);
      return () => document.removeEventListener('visibilitychange', handler);
    },
    onOnline(cb: () => void): () => void {
      if (typeof window === 'undefined') return noopUnsubscribe();
      window.addEventListener('online', cb);
      return () => window.removeEventListener('online', cb);
    },
    isOnline: webIsOnline,
    onBackButton: noopUnsubscribe,
  };
}

/* ------------------------------------------------------------------ *
 * Electron（IPC 代理；renderer 不接触 node）
 * ------------------------------------------------------------------ */

function createElectronAdapter(): PlatformAdapter {
  const bridge = window.starcheck;
  if (!bridge) throw new Error('starcheck bridge unavailable');

  let version = APP_VERSION;
  try {
    void Promise.resolve(bridge.appInfo())
      .then((info) => {
        if (info && typeof info.version === 'string' && info.version !== '') version = info.version;
      })
      .catch(() => {
        /* 保持构建版本兜底 */
      });
  } catch {
    /* ignore */
  }

  const plain = createLocalStorageAdapter();

  const secure: KVAdapter = {
    async get(key: string): Promise<string | null> {
      try {
        const r = await bridge.secureGet(key);
        if (r.ok) return r.data;
        warn('secureGet', r.error?.code ?? 'UNKNOWN');
        return null;
      } catch {
        return null;
      }
    },
    async set(key: string, value: string): Promise<void> {
      const r = await bridge.secureSet(key, value);
      if (!r.ok) {
        const e = bridgeErrorToAppError(r.error);
        warn('secureSet', e.code);
        throw new Error(`secure-set-failed:${e.code}`);
      }
    },
    async remove(key: string): Promise<void> {
      const r = await bridge.secureRemove(key);
      if (!r.ok) {
        const e = bridgeErrorToAppError(r.error);
        warn('secureRemove', e.code);
        throw new Error(`secure-remove-failed:${e.code}`);
      }
    },
  };

  return {
    kind: 'electron',
    get appVersion(): string {
      return version;
    },
    async openExternal(url: string): Promise<Result<void>> {
      if (!isAllowedExternalUrl(url)) return err(appError('UNSAFE_URL'));
      try {
        const r = await bridge.openExternal(url);
        if (r.ok) return ok<void>(undefined);
        return err(bridgeErrorToAppError(r.error));
      } catch {
        return err(appError('PLATFORM_ERROR'));
      }
    },
    async http(req: HttpRequestInit): Promise<Result<HttpResponse>> {
      if (!isAllowedApiUrl(req.url)) return err(appError('UNSAFE_URL'));
      if (req.signal?.aborted) return err(appError('CANCELLED'));
      const requestId = makeRequestId();
      const proxyPrefix = typeof req.proxyPrefix === 'string' && req.proxyPrefix !== '' ? req.proxyPrefix : null;
      const payload = {
        requestId,
        url: req.url,
        method: req.method,
        headers: req.headers ?? {},
        body: req.body ?? null,
        timeoutMs: resolveTimeout(req.timeoutMs),
        ...(proxyPrefix !== null ? { proxyPrefix } : {}),
      };
      const onAbort = (): void => {
        try {
          bridge.httpAbort(requestId);
        } catch {
          /* ignore */
        }
      };
      req.signal?.addEventListener('abort', onAbort, { once: true });
      try {
        const r = await bridge.http(payload);
        if (!r.ok) return err(bridgeErrorToAppError(r.error, 'PLATFORM_ERROR'));
        const headers: Record<string, string> = {};
        const rawHeaders = r.data?.headers ?? {};
        for (const k of Object.keys(rawHeaders)) {
          const v = rawHeaders[k];
          if (typeof v === 'string') headers[k.toLowerCase()] = v;
          else if (v !== undefined && v !== null) headers[k.toLowerCase()] = String(v);
        }
        return ok({
          status: typeof r.data?.status === 'number' ? r.data.status : 0,
          headers,
          body: typeof r.data?.body === 'string' ? r.data.body : '',
        });
      } catch {
        return err(appError('PLATFORM_ERROR'));
      } finally {
        req.signal?.removeEventListener('abort', onAbort);
      }
    },
    getPlainStorage: () => plain,
    getSecureStorage: () => secure,
    getSecureStorageKind: () => 'electron-safeStorage',
    copyText: webCopyText,
    onResume(cb: () => void): () => void {
      if (typeof window === 'undefined') return noopUnsubscribe();
      window.addEventListener('focus', cb);
      return () => window.removeEventListener('focus', cb);
    },
    onOnline(cb: () => void): () => void {
      if (typeof window === 'undefined') return noopUnsubscribe();
      window.addEventListener('online', cb);
      return () => window.removeEventListener('online', cb);
    },
    isOnline: webIsOnline,
    onBackButton: noopUnsubscribe,
  };
}

/* ------------------------------------------------------------------ *
 * Capacitor（Android：CapacitorHttp + Preferences + Browser/App）
 * ------------------------------------------------------------------ */

function createPreferencesStorage(prefix: string): KVAdapter {
  return {
    async get(key: string): Promise<string | null> {
      try {
        const { Preferences } = await import('@capacitor/preferences');
        const r = await Preferences.get({ key: prefix + key });
        return typeof r.value === 'string' ? r.value : null;
      } catch (e) {
        warn('preferences.get', e instanceof Error ? e.name : 'unknown');
        return null;
      }
    },
    async set(key: string, value: string): Promise<void> {
      const { Preferences } = await import('@capacitor/preferences');
      await Preferences.set({ key: prefix + key, value });
    },
    async remove(key: string): Promise<void> {
      const { Preferences } = await import('@capacitor/preferences');
      await Preferences.remove({ key: prefix + key });
    },
  };
}

async function capacitorCopyText(text: string): Promise<Result<void>> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return ok<void>(undefined);
    }
  } catch {
    /* fallthrough：尝试 execCommand */
  }
  try {
    if (typeof document !== 'undefined' && document.body) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', 'true');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const done = typeof document.execCommand === 'function' ? document.execCommand('copy') : false;
      document.body.removeChild(ta);
      if (done) return ok<void>(undefined);
    }
  } catch {
    /* ignore */
  }
  return err(appError('PLATFORM_ERROR'));
}

function createCapacitorAdapter(): PlatformAdapter {
  let version = '0.0.0';
  try {
    void import('@capacitor/app')
      .then(({ App }) => App.getInfo())
      .then((info) => {
        if (info && typeof info.version === 'string' && info.version !== '') version = info.version;
      })
      .catch(() => {
        /* 保持 '0.0.0' */
      });
  } catch {
    /* ignore */
  }

  const plain = createPreferencesStorage('');
  const secure = createPreferencesStorage('secure:');

  /* ---- Android 硬件/手势返回键（契约 v1.2 §7.3 / §8.6）：模块级 guard，只注册一次 ----
   * 顺序固定：① 依次调用 onBackButton 登记的观察回调（单个抛错吞掉并 warn，继续后续）→
   * ② 派发 cancelable `starcheck:back` CustomEvent → ③ 未被 preventDefault 则 App.exitApp()。
   * Electron / web 不注册该监听、永不派发 `starcheck:back`。 */
  const backCallbacks = new Set<() => void>();
  let backRegistered = false;
  const ensureBackListener = (): void => {
    if (backRegistered) return;
    backRegistered = true;
    try {
      void import('@capacitor/app')
        .then(({ App }) => {
          void App.addListener('backButton', () => {
            for (const cb of Array.from(backCallbacks)) {
              try {
                cb();
              } catch (e) {
                warn('onBackButton listener', e instanceof Error ? e.name : 'error');
              }
            }
            let prevented = false;
            try {
              const ev = new CustomEvent('starcheck:back', { cancelable: true });
              window.dispatchEvent(ev);
              prevented = ev.defaultPrevented;
            } catch {
              /* ignore */
            }
            if (!prevented) {
              void Promise.resolve()
                .then(() => App.exitApp())
                .catch(() => {
                  /* ignore */
                });
            }
          }).catch(() => {
            /* ignore */
          });
        })
        .catch(() => {
          /* ignore */
        });
    } catch {
      /* ignore */
    }
  };
  ensureBackListener();

  return {
    kind: 'capacitor',
    get appVersion(): string {
      return version;
    },
    async openExternal(url: string): Promise<Result<void>> {
      if (!isAllowedExternalUrl(url)) return err(appError('UNSAFE_URL'));
      try {
        const { Browser } = await import('@capacitor/browser');
        await Browser.open({ url });
        return ok<void>(undefined);
      } catch {
        try {
          window.open(url, '_system', 'noopener');
          return ok<void>(undefined);
        } catch {
          return err(appError('PLATFORM_ERROR'));
        }
      }
    },
    async http(req: HttpRequestInit): Promise<Result<HttpResponse>> {
      if (!isAllowedApiUrl(req.url)) return err(appError('UNSAFE_URL'));
      if (req.signal?.aborted) return err(appError('CANCELLED'));
      const timeoutMs = resolveTimeout(req.timeoutMs);
      return new Promise<Result<HttpResponse>>((resolve) => {
        let settled = false;
        let timer: ReturnType<typeof setTimeout> | null = null;
        const finish = (r: Result<HttpResponse>): void => {
          if (settled) return;
          settled = true;
          if (timer !== null) clearTimeout(timer);
          req.signal?.removeEventListener('abort', onAbort);
          resolve(r);
        };
        const onAbort = (): void => finish(err(appError('CANCELLED')));
        timer = setTimeout(() => finish(err(appError('TIMEOUT'))), timeoutMs);
        req.signal?.addEventListener('abort', onAbort, { once: true });

        void import('@capacitor/core')
          .then(({ CapacitorHttp }) =>
            CapacitorHttp.request({
              url: req.url,
              method: req.method,
              headers: req.headers ?? {},
              data: req.method === 'GET' ? undefined : (req.body ?? undefined),
              responseType: 'text',
            }),
          )
          .then((res) => {
            const headers: Record<string, string> = {};
            const rawHeaders = (res.headers ?? {}) as Record<string, unknown>;
            for (const k of Object.keys(rawHeaders)) {
              const v = rawHeaders[k];
              headers[k.toLowerCase()] = typeof v === 'string' ? v : String(v);
            }
            let body = '';
            if (typeof res.data === 'string') body = res.data;
            else if (res.data === null || res.data === undefined) body = '';
            else {
              try {
                body = JSON.stringify(res.data);
              } catch {
                body = '';
              }
            }
            finish(ok({ status: typeof res.status === 'number' ? res.status : 0, headers, body }));
          })
          .catch(() => {
            finish(err(appError('NETWORK_ERROR')));
          });
      });
    },
    getPlainStorage: () => plain,
    getSecureStorage: () => secure,
    getSecureStorageKind: () => 'capacitor-preferences',
    copyText: capacitorCopyText,
    onResume(cb: () => void): () => void {
      let disposed = false;
      let remove: (() => void) | null = null;
      try {
        void import('@capacitor/app')
          .then(({ App }) =>
            App.addListener('appStateChange', (state) => {
              if (state && state.isActive) cb();
            }),
          )
          .then((handle) => {
            if (disposed) {
              void Promise.resolve(handle.remove()).catch(() => {
                /* ignore */
              });
            } else {
              remove = () => {
                void Promise.resolve(handle.remove()).catch(() => {
                  /* ignore */
                });
              };
            }
          })
          .catch(() => {
            /* ignore */
          });
      } catch {
        /* ignore */
      }
      return () => {
        disposed = true;
        if (remove) remove();
      };
    },
    onOnline(cb: () => void): () => void {
      if (typeof window === 'undefined') return noopUnsubscribe();
      window.addEventListener('online', cb);
      return () => window.removeEventListener('online', cb);
    },
    isOnline: webIsOnline,
    onBackButton(cb: () => void): () => void {
      ensureBackListener();
      backCallbacks.add(cb);
      return () => {
        backCallbacks.delete(cb);
      };
    },
  };
}

/* ------------------------------------------------------------------ *
 * 单例 + 测试替身
 * ------------------------------------------------------------------ */

function detectKind(): PlatformKind {
  if (typeof window === 'undefined') return 'web';
  const w = window as unknown as {
    starcheck?: { isElectron?: boolean };
    Capacitor?: { isNativePlatform?: () => boolean };
  };
  if (w.starcheck && w.starcheck.isElectron) return 'electron';
  try {
    if (w.Capacitor && typeof w.Capacitor.isNativePlatform === 'function' && w.Capacitor.isNativePlatform()) {
      return 'capacitor';
    }
  } catch {
    /* ignore */
  }
  return 'web';
}

let overrideAdapter: PlatformAdapter | null = null;
let realAdapter: PlatformAdapter | null = null;

function createRealAdapter(): PlatformAdapter {
  const kind = detectKind();
  try {
    if (kind === 'electron') return createElectronAdapter();
    if (kind === 'capacitor') return createCapacitorAdapter();
  } catch (e) {
    warn('createRealAdapter', e instanceof Error ? e.message : 'unknown');
  }
  return createWebAdapter();
}

export function getPlatform(): PlatformAdapter {
  if (overrideAdapter) return overrideAdapter;
  if (!realAdapter) realAdapter = createRealAdapter();
  return realAdapter;
}

/** 仅测试用：注入替身；传 null 恢复真实实现。 */
export function __setPlatformForTests(adapter: PlatformAdapter | null): void {
  overrideAdapter = adapter;
}
