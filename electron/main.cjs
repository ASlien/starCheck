/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * starCheck · Electron 主进程（INTERFACE §7.1）
 *
 * 安全基线：
 *  - contextIsolation: true / nodeIntegration: false / sandbox: true / webSecurity: true
 *  - 单实例锁；禁止新窗口（setWindowOpenHandler → deny）；阻止非白名单导航
 *  - 拒绝所有权限请求
 *  - 生产页面经自定义安全协议 `app://starcheck/…` 从 dist/ 提供（不得用 loadFile：
 *    Chromium 会把 file:// 下的 ESM 脚本按 origin 'null' 跨域拦截 → 白屏）；dev 加载 VITE_DEV_SERVER_URL
 *  - 所有网络请求经 `starcheck:http` 代理：仅 https + API_HOST_ALLOWLIST，使用 Electron net.fetch
 *    （Chromium 网络栈，遵循系统代理与系统证书库；Node 内置 fetch 在 Windows 代理/自签证书环境下会报 fetch failed）
 *  - 敏感数据经 `starcheck:secure-*` 使用 safeStorage 加密后落盘（不可用时拒绝，不落明文）
 *
 * 运行：`npm run dev:electron`（开发） / `npm run electron:build`（打包）。无第三方运行时依赖。
 */
'use strict';

const { app, BrowserWindow, dialog, ipcMain, shell, safeStorage, session, protocol, net, Tray, Menu, nativeImage } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const fsp = require('node:fs/promises');
const { spawn } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const {
  APP_SCHEME,
  APP_PRIVILEGES,
  APP_INDEX_URL,
  parseDevServerUrl,
  resolveAppRequest,
  isAllowedNavigationUrl,
} = require('./security.cjs');

/* ------------------------------------------------------------------ *
 * 常量
 * ------------------------------------------------------------------ */
const EXTERNAL_HOST_ALLOWLIST = ['github.com', 'www.github.com', 'docs.github.com'];
const API_HOST_ALLOWLIST = ['api.github.com', 'github.com'];
/* v1.1.5 增量：同步加速代理（仅代理 api.github.com 的 GET 请求；OAuth 设备码端点 github.com 永不代理） */
/** 允许被同步代理的 GitHub API 主机 */
const API_PROXY_HOST = 'api.github.com';
/** 代理尝试占单次请求总超时的比例（剩余时间留给失败后的直连回退） */
const API_PROXY_ATTEMPT_RATIO = 0.6;
/** 单次尝试（代理或直连）的最短超时预算（毫秒） */
const API_PROXY_MIN_BUDGET_MS = 500;
/** 原始 API 地址长度上限 */
const API_URL_MAX_LENGTH = 4096;

/** 生产静态资源根目录（vite build 产物） */
const DIST_ROOT = path.resolve(__dirname, '..', 'dist');

/** 仅未打包（npm run dev:electron / electron .）且显式设 STARCHECK_SMOKE=1 时启用的冒烟自检 */
const SMOKE = process.env.STARCHECK_SMOKE === '1' && !app.isPackaged;

/** 临时诊断开关：STARCHECK_DEBUG=1 时把主进程关键事件追加到临时日志（不进入 renderer / IPC） */
const DEBUG = process.env.STARCHECK_DEBUG === '1';
function debugLog(tag, detail) {
  if (!DEBUG) return;
  try {
    const line = `[starCheck][debug][pid=${process.pid}][${new Date().toISOString()}] ${tag} ${JSON.stringify(detail)}\n`;
    process.stderr.write(line);
    const file = process.env.STARCHECK_DEBUG_OUT || path.join(os.tmpdir(), 'starcheck-debug.log');
    fs.appendFileSync(file, line, 'utf8');
  } catch {
    /* ignore */
  }
}

/* 自定义协议必须在 app ready 之前注册（Electron 要求，且只能注册一次） */
protocol.registerSchemesAsPrivileged([{ scheme: APP_SCHEME, privileges: { ...APP_PRIVILEGES } }]);

const CH = {
  appInfo: 'starcheck:app-info',
  openExternal: 'starcheck:open-external',
  http: 'starcheck:http',
  httpAbort: 'starcheck:http-abort',
  secureGet: 'starcheck:secure-get',
  secureSet: 'starcheck:secure-set',
  secureRemove: 'starcheck:secure-remove',
  // v1.4 增量：托盘 A + 开机自启受控通道（现有 7 条冻结通道零改动）
  trayGet: 'starcheck:tray-get',
  traySet: 'starcheck:tray-set',
  autoLaunchGet: 'starcheck:autolaunch-get',
  autoLaunchSet: 'starcheck:autolaunch-set',
  // v1.5 增量：在线自动更新受控通道（现有 11 条通道零改动）
  updateCapability: 'starcheck:update-capability',
  updateDownload: 'starcheck:update-download',
  updateInstall: 'starcheck:update-install',
  updateCancel: 'starcheck:update-cancel',
  /** 主进程 → 渲染进程的下载进度推送（webContents.send，不注册 ipcMain handler） */
  updateProgress: 'starcheck:update-progress',
};

const WINDOW = {
  width: 1320,
  height: 860,
  minWidth: 960,
  minHeight: 640,
  backgroundColor: '#070B14',
};

const SECURE_KEY_PREFIX = 'sc.v1.';
const DEFAULT_TIMEOUT_MS = 30000;
const MAX_TIMEOUT_MS = 120000;
const MAX_RESPONSE_BYTES = 10 * 1024 * 1024; // 10 MB 防御上限

/* v1.5 增量：应用内自动更新（Windows NSIS 安装版）常量 */
/** 更新包下载允许的 https 主机：初始 URL 为 github.com 的 release 下载地址，重定向由 net.fetch 跟随 */
const UPDATE_HOST_ALLOWLIST = ['github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com'];
/** 更新包文件名：仅 ASCII 安全字符 + .exe 后缀（禁止路径分隔符与 ..） */
const UPDATE_FILE_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*\.exe$/i;
/** 更新包地址的 pathname 前缀（小写比较）：只放行 starCheck 自己的 Release 下载路径 */
const UPDATE_PATH_PREFIX = '/aslien/starcheck/releases/download/';
/** 更新包大小上限：300 MB（当前安装包约 90 MB） */
const UPDATE_MAX_BYTES = 300 * 1024 * 1024;
/** 下载进度推送节流间隔（毫秒） */
const UPDATE_PROGRESS_INTERVAL_MS = 200;
/** 已下载更新包的固定存放目录名（位于系统临时目录下） */
const UPDATE_DIR_NAME = 'starCheck-update';
/* v1.1.4 增量：下载线路与加速代理（前缀式：加在 GitHub 下载地址之前） */
/** 下载线路三态：auto=下载前测速择优 / direct=仅 GitHub 直连 / proxy=仅加速代理 */
const UPDATE_ROUTES = ['auto', 'direct', 'proxy'];
/** 内置加速代理预设（仅内置当前可用的两个；已退役的旧镜像不再内置） */
const UPDATE_PROXY_PRESETS = ['https://gh-proxy.com/', 'https://gh-proxy.org/'];
/** 代理前缀最大长度 */
const UPDATE_PROXY_MAX_LENGTH = 256;
/** 自动模式测速探测读取的字节数（256 KiB 小流量） */
const UPDATE_PROBE_BYTES = 256 * 1024;
/** 单条线路探测超时（毫秒）；超时视为该线路探测失败（探测失败 ≠ 下载不可用：全部探测失败时退化为按候选顺序尝试完整下载） */
const UPDATE_PROBE_TIMEOUT_MS = 6000;

/** @type {BrowserWindow | null} */
let mainWindow = null;

/* ------------------------------------------------------------------ *
 * v1.4：托盘 A + 开机自启状态
 * ------------------------------------------------------------------ */
/** @type {import('electron').Tray | null} */
let tray = null;
/** @type {import('electron').NativeImage | null} */
let trayImage = null;
let trayImageChecked = false;
/** @type {'quit' | 'tray'} */
let exitBehavior = 'quit';
/** @type {'zh-CN' | 'en-US'} */
let trayLocale = 'zh-CN';
/** 当前界面语言（由 tray-set IPC 携带的 locale 更新，避免新增 IPC） */
let currentLocale = 'zh-CN';
let isQuitting = false;
/** 首次关闭窗口提示：非敏感布尔标记，持久化在 userData/close-prompt.json（非安全存储） */
let closePromptDismissed = false;
let closePromptInFlight = false;

/* v1.5 增量：应用内自动更新的进行中下载 / 已下载安装包（同一时间只允许一个下载任务） */
/** @type {{ controller: AbortController, fileName: string, partPath: string, finalPath: string } | null} */
let activeUpdate = null;
/** @type {{ fileName: string, filePath: string, bytes: number } | null} */
let downloadedUpdate = null;

const TRAY_TOOLTIP = 'starCheck';
const TRAY_TEXT = {
  'zh-CN': { restore: '恢复', quit: '退出' },
  'en-US': { restore: 'Restore', quit: 'Quit' },
};
const CLOSE_PROMPT_TEXT = {
  'zh-CN': {
    message: '要退出程序还是隐藏到系统托盘？',
    detail: '关闭窗口时可以选择彻底退出，或让 starCheck 继续在后台运行，之后可从右下角托盘恢复。',
    buttons: ['退出程序', '隐藏到系统托盘', '取消'],
    checkboxLabel: '不再提醒我',
  },
  'en-US': {
    message: 'Quit starCheck or hide it to the system tray?',
    detail: 'Closing the window can either quit the app completely or keep it running in the tray so you can restore it later.',
    buttons: ['Quit', 'Hide to tray', 'Cancel'],
    checkboxLabel: "Don't ask me again",
  },
};

function closePromptPath() {
  return path.join(app.getPath('userData'), 'close-prompt.json');
}

function loadClosePromptDismissed() {
  try {
    const raw = fs.readFileSync(closePromptPath(), 'utf8');
    closePromptDismissed = JSON.parse(raw).dismissed === true;
  } catch {
    closePromptDismissed = false;
  }
}

function saveClosePromptDismissed() {
  try {
    fs.writeFileSync(closePromptPath(), JSON.stringify({ dismissed: true }), 'utf8');
  } catch (e) {
    debugLog('close-prompt:persist-error', { message: e instanceof Error ? e.message : String(e) });
  }
}

function isStrictObject(value, allowedKeys) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  for (const key of Object.keys(value)) {
    if (!allowedKeys.includes(key)) return false;
  }
  return true;
}

/* ------------------------------------------------------------------ *
 * v1.5：应用内自动更新（仅 Windows NSIS 安装版；便携版 / macOS / dev 降级为「前往下载页」）
 * ------------------------------------------------------------------ */
/** 更新能力：打包版 + win32 + 非便携版（electron-builder portable 会注入 PORTABLE_EXECUTABLE_DIR/FILE）。 */
function updateCapabilityInfo() {
  const portableDir = typeof process.env.PORTABLE_EXECUTABLE_DIR === 'string' ? process.env.PORTABLE_EXECUTABLE_DIR : '';
  const portableFile = typeof process.env.PORTABLE_EXECUTABLE_FILE === 'string' ? process.env.PORTABLE_EXECUTABLE_FILE : '';
  const portable = portableDir !== '' || portableFile !== '';
  const canAutoUpdate = app.isPackaged === true && process.platform === 'win32' && !portable;
  return { canAutoUpdate, portable, platform: process.platform, version: app.getVersion() };
}

/** 更新包文件名白名单：单段文件名、仅安全字符、必须以 .exe 结尾（禁止 / \ 与 ..）。 */
function isSafeUpdateFileName(name) {
  if (typeof name !== 'string' || name.length === 0 || name.length > 128) return false;
  if (name.includes('/') || name.includes('\\') || name.includes('..')) return false;
  return UPDATE_FILE_NAME_RE.test(name);
}

/** 已下载更新包的固定目录（系统临时目录下 starCheck-update）。 */
function updateDownloadDir() {
  return path.join(app.getPath('temp'), UPDATE_DIR_NAME);
}

/* ------------------------------------------------------------------ *
 * v1.1.4：下载线路（与 src/lib/update-route.ts 同规则，CommonJS 内实现）
 * ------------------------------------------------------------------ */

/**
 * 归一化加速代理前缀：仅接受 https 前缀地址。
 * 规则：trim 后长度 1..256；可被 URL 解析；protocol === 'https:'；无内嵌凭证；无 query / hash；
 * hostname 非空；返回 `origin + pathname` 且确保以 `/` 结尾。非法 → null。
 * @param {unknown} raw
 * @returns {string | null}
 */
function normalizeProxyPrefix(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > UPDATE_PROXY_MAX_LENGTH) return null;
  // 严格前缀：`https://` 后必须紧跟主机名首字符（拒绝 `https:///path` 这类空 authority 写法）
  if (!/^https:\/\/[^/?#\s]/i.test(trimmed)) return null;
  /** @type {URL} */
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') return null;
  if (parsed.username !== '' || parsed.password !== '') return null;
  if (parsed.search !== '' || parsed.hash !== '') return null;
  if (parsed.hostname === '') return null;
  // 显式拒绝 .. 路径段（URL 解析虽已归一化，仍避免前缀被当作路径穿越使用）
  if (parsed.pathname.split('/').includes('..')) return null;
  const origin = parsed.origin;
  if (typeof origin !== 'string' || !origin.startsWith('https://')) return null;
  let prefix = `${origin}${parsed.pathname}`;
  if (!prefix.endsWith('/')) prefix += '/';
  if (prefix.length > UPDATE_PROXY_MAX_LENGTH) return null;
  return prefix;
}

/** 代理前缀的显示名（hostname，如 'gh-proxy.com'）；非法 → 'proxy'。 */
function proxyHostLabel(prefix) {
  const normalized = normalizeProxyPrefix(prefix);
  if (normalized === null) return 'proxy';
  try {
    const host = new URL(normalized).hostname;
    return host === '' ? 'proxy' : host;
  } catch {
    return 'proxy';
  }
}

/**
 * 拼接代理下载地址：`${normalizedPrefix}${githubUrl}`。
 * githubUrl 必须指向 github.com 下 starCheck 自己的 Release 下载路径（大小写不敏感）；否则 null。
 * 代理 URL 只能由「合法 https 前缀 + 已校验的原始 URL」拼成，不接受任意目标地址。
 * @param {string} githubUrl
 * @param {string} prefix
 * @returns {string | null}
 */
function buildProxyDownloadUrl(githubUrl, prefix) {
  if (typeof githubUrl !== 'string' || githubUrl.length === 0 || githubUrl.length > 4096) return null;
  /** @type {URL} */
  let target;
  try {
    target = new URL(githubUrl);
  } catch {
    return null;
  }
  if (target.protocol !== 'https:') return null;
  if (target.username !== '' || target.password !== '') return null;
  if (target.hostname.toLowerCase() !== 'github.com') return null;
  const pathname = target.pathname.toLowerCase();
  if (!pathname.startsWith(UPDATE_PATH_PREFIX) || pathname.length <= UPDATE_PATH_PREFIX.length) return null;
  const normalized = normalizeProxyPrefix(prefix);
  if (normalized === null) return null;
  return `${normalized}${githubUrl}`;
}

/* ------------------------------------------------------------------ *
 * v1.1.5：同步加速代理（与 src/lib/sync-route.ts 同规则，CommonJS 内实现）
 * ------------------------------------------------------------------ */

/**
 * 拼接代理 API 地址：`${normalizedPrefix}${apiUrl}`。
 * apiUrl 必须为 https、无内嵌凭证、hostname === 'api.github.com'、pathname 非根、长度 ≤4096；
 * prefix 必须经 normalizeProxyPrefix 合法；否则 null。
 * 代理地址只能由「合法 https 前缀 + 已校验的 api.github.com 地址」拼成，不接受任意目标地址。
 * @param {string} apiUrl
 * @param {string} prefix
 * @returns {string | null}
 */
function buildProxyApiUrl(apiUrl, prefix) {
  if (typeof apiUrl !== 'string' || apiUrl.length === 0 || apiUrl.length > API_URL_MAX_LENGTH) return null;
  /** @type {URL} */
  let target;
  try {
    target = new URL(apiUrl);
  } catch {
    return null;
  }
  if (target.protocol !== 'https:') return null;
  if (target.username !== '' || target.password !== '') return null;
  if (target.hostname.toLowerCase() !== API_PROXY_HOST) return null;
  if (target.pathname.length <= 1) return null;
  const normalized = normalizeProxyPrefix(prefix);
  if (normalized === null) return null;
  const out = `${normalized}${apiUrl}`;
  if (out.length > API_URL_MAX_LENGTH) return null;
  return out;
}

/**
 * 单次 API 请求尝试（直连或代理）：独立 AbortController + 超时预算；外层取消（outerSignal）立即中止本次尝试。
 * @param {string} fetchUrl
 * @param {{ method: 'GET' | 'POST', headers: Record<string, string>, body?: string, budgetMs: number, outerSignal: AbortSignal }} opts
 * @returns {Promise<
 *   | { kind: 'response', status: number, headers: Record<string, string>, body: string }
 *   | { kind: 'too-large' }
 *   | { kind: 'timeout' }
 *   | { kind: 'cancelled' }
 *   | { kind: 'network', certFailure: boolean, cause: string }
 * >}
 */
async function attemptApiFetch(fetchUrl, opts) {
  const { method, headers, body, budgetMs, outerSignal } = opts;
  const attemptController = new AbortController();
  let attemptTimedOut = false;
  const timer = setTimeout(() => {
    attemptTimedOut = true;
    try {
      attemptController.abort();
    } catch {
      /* ignore */
    }
  }, Math.max(1, Math.floor(budgetMs)));
  if (typeof timer.unref === 'function') timer.unref();
  const onOuterAbort = () => {
    try {
      attemptController.abort();
    } catch {
      /* ignore */
    }
  };
  if (outerSignal) {
    if (outerSignal.aborted) onOuterAbort();
    else outerSignal.addEventListener('abort', onOuterAbort, { once: true });
  }
  try {
    // 必须用 Electron net.fetch：Node 22 内置 fetch（undici）不读 Windows 系统代理/证书库，
    // 在需要代理或企业根证书的网络下会直接抛 TypeError: fetch failed（UNABLE_TO_GET_ISSUER_CERT_LOCALLY）。
    const res = await net.fetch(fetchUrl, { method, headers, body, signal: attemptController.signal, redirect: 'follow' });
    const lenHeader = res.headers.get('content-length');
    if (lenHeader !== null && Number(lenHeader) > MAX_RESPONSE_BYTES) {
      try {
        attemptController.abort();
      } catch {
        /* ignore */
      }
      return { kind: 'too-large' };
    }
    const text = await res.text();
    if (text.length > MAX_RESPONSE_BYTES) return { kind: 'too-large' };
    /** @type {Record<string, string>} */
    const outHeaders = {};
    res.headers.forEach((value, key) => {
      outHeaders[key.toLowerCase()] = value;
    });
    return { kind: 'response', status: res.status, headers: outHeaders, body: text };
  } catch (e) {
    if (outerSignal && outerSignal.aborted) return { kind: 'cancelled' };
    if (attemptTimedOut) return { kind: 'timeout' };
    const name = e && typeof e === 'object' && 'name' in e ? String(e.name) : '';
    if (name === 'AbortError') return { kind: 'cancelled' };
    const cause =
      e && typeof e === 'object' && 'cause' in e && e.cause && typeof e.cause === 'object' && 'code' in e.cause
        ? String(e.cause.code)
        : '';
    const certFailure =
      cause === 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY' ||
      cause === 'CERT_HAS_EXPIRED' ||
      cause === 'DEPTH_ZERO_SELF_SIGNED_CERT' ||
      cause === 'ERR_CERT_AUTHORITY_INVALID';
    return { kind: 'network', certFailure, cause };
  } finally {
    clearTimeout(timer);
    if (outerSignal) outerSignal.removeEventListener('abort', onOuterAbort);
  }
}

/**
 * 代理响应是否可视为「代理成功」：2xx/3xx 一律成功；4xx/5xx 仅当响应带 GitHub 的
 * x-github-request-id 头（说明是 GitHub 本体返回的业务错误，如 401/404/限流）才交给渲染层，
 * 否则视为代理自身错误页 → 回退直连。
 * @param {{ status: number, headers: Record<string, string> }} res
 */
function isProxyResponseUsable(res) {
  if (res.status < 400) return true;
  const requestId = res.headers['x-github-request-id'];
  return typeof requestId === 'string' && requestId !== '';
}

/**
 * 构造候选线路列表（按尝试顺序）：
 *  - direct → [GitHub 直连]；
 *  - proxy  → [配置的加速代理]（前缀非法 → null，由调用方返回 VALIDATION_ERROR）；
 *  - auto   → [GitHub 直连, 配置的加速代理, …其它内置预设]，按 URL 去重（实际顺序由测速决定）。
 * @param {string} originalUrl 已通过 github.com + Release 路径校验的原始下载地址
 * @param {'auto' | 'direct' | 'proxy' | string} route
 * @param {string} proxy 已归一化的代理前缀（route==='direct' 时忽略）
 * @returns {Array<{ kind: 'direct' | 'proxy', label: string, url: string }> | null}
 */
function buildRouteCandidates(originalUrl, route, proxy) {
  /** @type {Array<{ kind: 'direct' | 'proxy', label: string, url: string }>} */
  const candidates = [];
  /** @type {Set<string>} */
  const seen = new Set();
  const add = (kind, label, url) => {
    if (typeof url !== 'string' || url === '' || seen.has(url)) return;
    seen.add(url);
    candidates.push({ kind, label, url });
  };
  if (route === 'direct') {
    add('direct', 'GitHub', originalUrl);
    return candidates;
  }
  const configured = normalizeProxyPrefix(proxy);
  if (route === 'proxy') {
    if (configured === null) return null;
    add('proxy', proxyHostLabel(configured), buildProxyDownloadUrl(originalUrl, configured));
    return candidates.length === 0 ? null : candidates;
  }
  // auto：直连 + 配置的代理 + 其它内置预设（去重）
  add('direct', 'GitHub', originalUrl);
  if (configured !== null) add('proxy', proxyHostLabel(configured), buildProxyDownloadUrl(originalUrl, configured));
  for (const preset of UPDATE_PROXY_PRESETS) {
    const normalized = normalizeProxyPrefix(preset);
    if (normalized === null) continue;
    add('proxy', proxyHostLabel(normalized), buildProxyDownloadUrl(originalUrl, normalized));
  }
  return candidates;
}

/**
 * 释放探测响应体，避免连接悬挂（探测失败路径用；不影响外层下载取消）。
 * @param {any} res
 */
async function cancelProbeBody(res) {
  try {
    if (res && res.body && typeof res.body.cancel === 'function') await res.body.cancel();
  } catch {
    /* ignore */
  }
}

/**
 * 单条线路的小流量测速探测：Range 取前 UPDATE_PROBE_BYTES 字节，读到上限或流结束即停。
 * 每个探测独立 AbortController + UPDATE_PROBE_TIMEOUT_MS（6s）超时；外层（用户取消）abort 时同样中止。
 * @param {{ kind: string, label: string, url: string }} candidate
 * @param {AbortSignal} outerSignal
 * @returns {Promise<number | null>} 成功 → 速度（字节/毫秒，>0）；失败/超时/取消 → null
 */
async function probeRouteCandidate(candidate, outerSignal) {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    try {
      controller.abort();
    } catch {
      /* ignore */
    }
  }, UPDATE_PROBE_TIMEOUT_MS);
  if (typeof timer.unref === 'function') timer.unref();
  const abortSelf = () => {
    try {
      controller.abort();
    } catch {
      /* ignore */
    }
  };
  if (outerSignal) {
    if (outerSignal.aborted) abortSelf();
    else outerSignal.addEventListener('abort', abortSelf);
  }
  const startedAt = Date.now();
  let bytes = 0;
  try {
    const res = await net.fetch(candidate.url, {
      method: 'GET',
      headers: { Range: `bytes=0-${UPDATE_PROBE_BYTES - 1}` },
      signal: controller.signal,
      redirect: 'follow',
    });
    if (!res || res.ok !== true) {
      await cancelProbeBody(res);
      return null;
    }
    if (res.status !== 200 && res.status !== 206) {
      await cancelProbeBody(res);
      return null;
    }
    const body = res.body;
    if (body && typeof body.getReader === 'function') {
      const reader = body.getReader();
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        const value = chunk.value;
        if (value && value.byteLength > 0) bytes += value.byteLength;
        if (bytes >= UPDATE_PROBE_BYTES) break;
      }
      try {
        // 仅取消读取器自身，不触发外层下载取消
        await reader.cancel();
      } catch {
        /* ignore */
      }
    } else if (typeof res.arrayBuffer === 'function') {
      const buf = Buffer.from(await res.arrayBuffer());
      bytes = buf.byteLength;
    } else {
      await cancelProbeBody(res);
      return null;
    }
    if (timedOut || (outerSignal && outerSignal.aborted)) return null;
    if (bytes <= 0) return null;
    const elapsedMs = Math.max(Date.now() - startedAt, 1);
    return bytes / elapsedMs;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    if (outerSignal) outerSignal.removeEventListener('abort', abortSelf);
  }
}

/** 向渲染进程推送下载进度（节流由调用方控制；窗口已销毁则忽略）。 */
function sendUpdateProgress(sender, progress) {
  /** @type {import('electron').WebContents | null} */
  let target = null;
  try {
    if (sender && typeof sender.isDestroyed === 'function' && !sender.isDestroyed() && typeof sender.send === 'function') {
      target = sender;
    } else if (mainWindow && !mainWindow.isDestroyed()) {
      target = mainWindow.webContents;
    }
  } catch {
    target = null;
  }
  if (!target) return;
  try {
    target.send(CH.updateProgress, progress);
  } catch {
    /* ignore */
  }
}

/** 托盘图标：首选 exe 内嵌默认图标，回退 build/icon.ico；均失败则视为 Tray 不可用。 */
function resolveTrayImage() {
  if (trayImageChecked) return trayImage;
  trayImageChecked = true;
  try {
    const fromExe = nativeImage.createFromPath(process.execPath);
    if (fromExe && typeof fromExe.isEmpty === 'function' && !fromExe.isEmpty()) {
      trayImage = fromExe;
      return trayImage;
    }
  } catch {
    /* ignore */
  }
  try {
    const fallback = path.join(__dirname, '..', 'build', 'icon.ico');
    if (fs.existsSync(fallback)) {
      const img = nativeImage.createFromPath(fallback);
      if (img && typeof img.isEmpty === 'function' && !img.isEmpty()) {
        trayImage = img;
        return trayImage;
      }
    }
  } catch {
    /* ignore */
  }
  return null;
}

function buildTrayMenu(locale) {
  const text = TRAY_TEXT[locale] || TRAY_TEXT['zh-CN'];
  return Menu.buildFromTemplate([
    { label: text.restore, click: () => restoreWindow() },
    { type: 'separator' },
    {
      label: text.quit,
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
}

function destroyTray() {
  if (!tray) return;
  const instance = tray;
  tray = null;
  try {
    if (!instance.isDestroyed()) instance.destroy();
  } catch {
    /* ignore */
  }
}

/** 应用托盘开关；返回是否真正启用（图标不可用时降级为 false）。 */
function applyTrayState(enabled) {
  if (!enabled) {
    exitBehavior = 'quit';
    destroyTray();
    return false;
  }
  if (tray && !tray.isDestroyed()) {
    try {
      tray.setToolTip(TRAY_TOOLTIP);
    } catch {
      /* ignore */
    }
    exitBehavior = 'tray';
    return true;
  }
  const image = resolveTrayImage();
  if (!image) {
    exitBehavior = 'quit';
    destroyTray();
    return false;
  }
  const instance = new Tray(image);
  tray = instance;
  instance.setToolTip(TRAY_TOOLTIP);
  // Windows 下双击会先触发 click，故只绑 click，避免重复恢复
  instance.on('click', restoreWindow);
  instance.on('right-click', () => {
    try {
      if (tray === instance && !instance.isDestroyed()) instance.popUpContextMenu(buildTrayMenu(trayLocale));
    } catch {
      /* ignore */
    }
  });
  exitBehavior = 'tray';
  return true;
}

function restoreWindow() {
  debugLog('restoreWindow:enter', {
    argv: process.argv,
    execPath: process.execPath,
    userData: app.getPath('userData'),
    portableDir: process.env.PORTABLE_EXECUTABLE_DIR || null,
    hasWindow: !!mainWindow,
    destroyed: mainWindow ? mainWindow.isDestroyed() : null,
    minimized: mainWindow && !mainWindow.isDestroyed() ? mainWindow.isMinimized() : null,
    visible: mainWindow && !mainWindow.isDestroyed() ? mainWindow.isVisible() : null,
  });
  if (!mainWindow || mainWindow.isDestroyed()) {
    debugLog('restoreWindow:createWindow', {});
    createWindow();
    return;
  }
  try {
    if (mainWindow.isMinimized()) mainWindow.restore();
    if (!mainWindow.isVisible()) mainWindow.show();
    mainWindow.focus();
    debugLog('restoreWindow:done', {
      minimized: mainWindow.isMinimized(),
      visible: mainWindow.isVisible(),
      focused: typeof mainWindow.isFocused === 'function' ? mainWindow.isFocused() : null,
    });
  } catch (e) {
    debugLog('restoreWindow:error', { message: e instanceof Error ? e.message : String(e) });
  }
}

/* ------------------------------------------------------------------ *
 * 通用：返回形状与 URL 校验
 * ------------------------------------------------------------------ */
function ok(data) {
  return { ok: true, data };
}

function fail(code, message, extra) {
  const error = { code: typeof code === 'string' ? code : 'UNKNOWN' };
  if (typeof message === 'string' && message !== '') error.message = message;
  if (extra && typeof extra === 'object') {
    if (extra.status !== undefined) error.status = extra.status;
    if (extra.retryAfterAt !== undefined) error.retryAfterAt = extra.retryAfterAt;
  }
  return { ok: false, error };
}

/**
 * 校验 URL：必须 https、无内嵌凭证、hostname ∈ allowlist（大小写不敏感）。
 * @returns {URL | null}
 */
function parseAllowedUrl(raw, allowlist) {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 4096) return null;
  let u;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:') return null;
  if (u.username !== '' || u.password !== '') return null;
  if (u.port !== '' && u.port !== '443') return null;
  const host = u.hostname.toLowerCase();
  if (!allowlist.includes(host)) return null;
  return u;
}

/* ------------------------------------------------------------------ *
 * 安全存储：userData/secure-store.json（base64(safeStorage.encryptString(value))）
 * ------------------------------------------------------------------ */
function secureStorePath() {
  return path.join(app.getPath('userData'), 'secure-store.json');
}

function isValidSecureKey(key) {
  return typeof key === 'string' && key.startsWith(SECURE_KEY_PREFIX) && key.length <= 128 && !/[\s\u0000-\u001f]/.test(key);
}

/** 读取整表；文件缺失/损坏 → {}（损坏不致命，解密失败的单条按无值处理）。 */
async function readSecureStore() {
  try {
    const raw = await fsp.readFile(secureStorePath(), 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      /** @type {Record<string, unknown>} */
      const out = {};
      for (const k of Object.keys(parsed)) {
        if (typeof parsed[k] === 'string') out[k] = parsed[k];
      }
      return out;
    }
    return {};
  } catch (e) {
    if (e && e.code === 'ENOENT') return {};
    return {};
  }
}

/** 原子写：临时文件（0o600）→ rename 覆盖；目录不存在则先创建。 */
async function writeSecureStore(map) {
  const file = secureStorePath();
  const dir = path.dirname(file);
  await fsp.mkdir(dir, { recursive: true });
  const tmp = path.join(dir, `.secure-store.${process.pid}.${Date.now().toString(36)}.${Math.random().toString(36).slice(2, 8)}.tmp`);
  const body = JSON.stringify(map);
  await fsp.writeFile(tmp, body, { encoding: 'utf8', mode: 0o600 });
  try {
    await fsp.rename(tmp, file);
  } catch (e) {
    try {
      await fsp.unlink(tmp);
    } catch {
      /* ignore */
    }
    throw e;
  }
  // 某些平台 rename 后 mode 受 umask 影响，显式收紧（失败忽略）
  try {
    await fsp.chmod(file, 0o600);
  } catch {
    /* ignore */
  }
}

function encryptionAvailable() {
  try {
    return safeStorage.isEncryptionAvailable() === true;
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ *
 * IPC 注册
 * ------------------------------------------------------------------ */
/** @type {Map<string, AbortController>} */
const inflight = new Map();

function registerIpc() {
  ipcMain.handle(CH.appInfo, () => ({ version: app.getVersion(), platform: process.platform }));

  ipcMain.handle(CH.openExternal, async (_event, rawUrl) => {
    const u = parseAllowedUrl(rawUrl, EXTERNAL_HOST_ALLOWLIST);
    if (!u) return fail('UNSAFE_URL', '仅允许打开 GitHub 官方页面（https）');
    try {
      await shell.openExternal(u.toString());
      return ok(null);
    } catch (e) {
      return fail('PLATFORM_ERROR', e instanceof Error ? e.message : '无法打开外部浏览器');
    }
  });

  ipcMain.handle(CH.http, async (_event, req) => {
    if (!req || typeof req !== 'object') return fail('VALIDATION_ERROR', '请求参数无效');
    const requestId = typeof req.requestId === 'string' ? req.requestId : '';
    if (requestId === '' || requestId.length > 128) return fail('VALIDATION_ERROR', 'requestId 无效');
    const u = parseAllowedUrl(req.url, API_HOST_ALLOWLIST);
    if (!u) return fail('UNSAFE_URL', '仅允许访问 GitHub API 白名单地址（https）');
    const method = req.method === 'POST' ? 'POST' : 'GET';
    /** @type {Record<string, string>} */
    const headers = {};
    if (req.headers && typeof req.headers === 'object') {
      for (const k of Object.keys(req.headers).slice(0, 64)) {
        const v = req.headers[k];
        if (typeof v === 'string') headers[k] = v;
      }
    }
    if (typeof headers['User-Agent'] !== 'string' && typeof headers['user-agent'] !== 'string') {
      headers['User-Agent'] = 'starCheck';
    }
    let body;
    if (method === 'POST') {
      body = typeof req.body === 'string' ? req.body : undefined;
    }
    const rawTimeout = Number(req.timeoutMs);
    const timeoutMs =
      Number.isFinite(rawTimeout) && rawTimeout > 0 ? Math.min(Math.floor(rawTimeout), MAX_TIMEOUT_MS) : DEFAULT_TIMEOUT_MS;

    // v1.1.5：同步加速代理前缀（可选）。仅 api.github.com 的请求可被代理；其它主机（如 github.com 的
    // OAuth 端点）忽略该字段走直连。前缀本身非法 → VALIDATION_ERROR（不发起任何网络请求）；
    // 前缀合法但该请求不适用代理（如地址过长）→ 记日志并直连，不当作参数错误。
    let proxyUrl = null;
    const rawProxyPrefix = typeof req.proxyPrefix === 'string' ? req.proxyPrefix : '';
    if (rawProxyPrefix !== '' && u.hostname.toLowerCase() === API_PROXY_HOST) {
      if (normalizeProxyPrefix(rawProxyPrefix) === null) return fail('VALIDATION_ERROR', '同步加速代理前缀无效');
      proxyUrl = buildProxyApiUrl(u.toString(), rawProxyPrefix);
      if (proxyUrl === null) console.error('[starCheck][main] api proxy skipped: inapplicable target');
    }

    // 同一 requestId 重复发起：先取消旧的
    const existing = inflight.get(requestId);
    if (existing) {
      try {
        existing.abort();
      } catch {
        /* ignore */
      }
      inflight.delete(requestId);
    }

    const controller = new AbortController();
    inflight.set(requestId, controller);
    const deadline = Date.now() + timeoutMs;
    try {
      if (proxyUrl !== null) {
        // 代理尝试最多占 timeoutMs 的 60%（且至少给直连回退留 API_PROXY_MIN_BUDGET_MS）；
        // 极小 timeoutMs 下夹紧到 timeoutMs 内，保证单次尝试不会超出调用方给定的超时。
        const proxyBudget = Math.min(
          timeoutMs,
          Math.max(
            API_PROXY_MIN_BUDGET_MS,
            Math.min(Math.floor(timeoutMs * API_PROXY_ATTEMPT_RATIO), timeoutMs - API_PROXY_MIN_BUDGET_MS),
          ),
        );
        const proxyResult = await attemptApiFetch(proxyUrl, {
          method,
          headers,
          body,
          budgetMs: proxyBudget,
          outerSignal: controller.signal,
        });
        if (proxyResult.kind === 'cancelled') return fail('CANCELLED', '请求已取消');
        if (proxyResult.kind === 'response' && isProxyResponseUsable(proxyResult)) {
          return ok({ status: proxyResult.status, headers: proxyResult.headers, body: proxyResult.body });
        }
        // 代理失败（传输错误 / 超时 / 响应体过大 / 代理自身错误页）→ 回退直连（Token 只发往 GitHub，始终安全）
        const reason = proxyResult.kind === 'response' ? `status ${proxyResult.status}` : proxyResult.kind;
        console.error('[starCheck][main] api proxy fallback:', reason);
      }
      const directBudget =
        proxyUrl !== null ? Math.min(timeoutMs, Math.max(deadline - Date.now(), API_PROXY_MIN_BUDGET_MS)) : timeoutMs;
      const directResult = await attemptApiFetch(u.toString(), {
        method,
        headers,
        body,
        budgetMs: directBudget,
        outerSignal: controller.signal,
      });
      if (directResult.kind === 'response') {
        return ok({ status: directResult.status, headers: directResult.headers, body: directResult.body });
      }
      if (directResult.kind === 'too-large') return fail('UNKNOWN', '响应体过大，已中止');
      if (directResult.kind === 'cancelled') return fail('CANCELLED', '请求已取消');
      if (directResult.kind === 'timeout') return fail('TIMEOUT', '请求超时，请稍后重试');
      // 诊断码仅写主进程日志，不把原始英文 `fetch failed` 抛给渲染层
      if (directResult.cause !== '') console.error('[starCheck][main] http failed:', directResult.cause);
      return fail(
        'NETWORK_ERROR',
        directResult.certFailure ? 'GitHub 证书校验失败，请检查网络代理或系统时间' : '无法连接 GitHub，请检查网络或代理设置',
      );
    } finally {
      if (inflight.get(requestId) === controller) inflight.delete(requestId);
    }
  });

  ipcMain.on(CH.httpAbort, (_event, requestId) => {
    if (typeof requestId !== 'string') return;
    const controller = inflight.get(requestId);
    if (!controller) return;
    inflight.delete(requestId);
    try {
      controller.abort();
    } catch {
      /* ignore */
    }
  });

  ipcMain.handle(CH.secureGet, async (_event, key) => {
    if (!isValidSecureKey(key)) return fail('VALIDATION_ERROR', '存储键不合法（必须以 sc.v1. 开头）');
    try {
      const map = await readSecureStore();
      const encoded = map[key];
      if (typeof encoded !== 'string' || encoded === '') return ok(null);
      if (!encryptionAvailable()) return ok(null);
      const plain = safeStorage.decryptString(Buffer.from(encoded, 'base64'));
      return ok(typeof plain === 'string' && plain !== '' ? plain : null);
    } catch {
      // 解密失败（换机器/换用户/数据损坏）→ 视作无值
      return ok(null);
    }
  });

  ipcMain.handle(CH.secureSet, async (_event, key, value) => {
    if (!isValidSecureKey(key)) return fail('VALIDATION_ERROR', '存储键不合法（必须以 sc.v1. 开头）');
    if (typeof value !== 'string') return fail('VALIDATION_ERROR', '值必须为字符串');
    if (!encryptionAvailable()) {
      return fail('PLATFORM_ERROR', '系统安全存储不可用，无法保存敏感信息（不会以明文保存）');
    }
    try {
      const encrypted = safeStorage.encryptString(value).toString('base64');
      const map = await readSecureStore();
      map[key] = encrypted;
      await writeSecureStore(map);
      return ok(null);
    } catch (e) {
      return fail('PLATFORM_ERROR', e instanceof Error ? e.message : '安全存储写入失败');
    }
  });

  ipcMain.handle(CH.secureRemove, async (_event, key) => {
    if (!isValidSecureKey(key)) return fail('VALIDATION_ERROR', '存储键不合法（必须以 sc.v1. 开头）');
    try {
      const map = await readSecureStore();
      if (!(key in map)) return ok(null);
      delete map[key];
      await writeSecureStore(map);
      return ok(null);
    } catch (e) {
      return fail('PLATFORM_ERROR', e instanceof Error ? e.message : '安全存储写入失败');
    }
  });

  /* ---------------------------------------------------------------- *
   * v1.4 增量：4 条受控通道（严格白名单，绝不接收 path / args / 命令）
   * ---------------------------------------------------------------- */
  ipcMain.handle(CH.trayGet, () => {
    const enabled = tray !== null && !tray.isDestroyed();
    const available = enabled || resolveTrayImage() !== null;
    return ok({ available, enabled });
  });

  ipcMain.handle(CH.traySet, (_event, payload) => {
    if (!isStrictObject(payload, ['enabled', 'locale']) || typeof payload.enabled !== 'boolean') {
      return fail('VALIDATION_ERROR', 'tray-set 仅接受 enabled 布尔值与可选 locale');
    }
    if (payload.locale !== undefined && payload.locale !== 'zh-CN' && payload.locale !== 'en-US') {
      return fail('VALIDATION_ERROR', 'locale 仅支持 zh-CN 或 en-US');
    }
    if (payload.locale === 'zh-CN' || payload.locale === 'en-US') {
      trayLocale = payload.locale;
      currentLocale = payload.locale;
    }
    try {
      const enabled = applyTrayState(payload.enabled);
      debugLog('tray-set', { requested: payload.enabled, enabled, exitBehavior });
      return ok({ enabled });
    } catch {
      destroyTray();
      return ok({ enabled: false });
    }
  });

  ipcMain.handle(CH.autoLaunchGet, () => {
    try {
      return ok({ openAtLogin: app.getLoginItemSettings().openAtLogin === true });
    } catch (e) {
      return fail('PLATFORM_ERROR', e instanceof Error ? e.message : '读取开机自启状态失败');
    }
  });

  ipcMain.handle(CH.autoLaunchSet, (_event, payload) => {
    if (!isStrictObject(payload, ['openAtLogin']) || typeof payload.openAtLogin !== 'boolean') {
      return fail('VALIDATION_ERROR', 'autolaunch-set 仅接受 openAtLogin 布尔字段');
    }
    try {
      // path 恒取 process.execPath，绝不从 renderer 接收 path/args
      app.setLoginItemSettings({ openAtLogin: payload.openAtLogin, path: process.execPath });
      const actual = app.getLoginItemSettings().openAtLogin === true;
      // 含空格便携版路径下 Electron 37 不加引号可能导致写入不生效 → 以 OS 读回值为真相
      if (actual !== payload.openAtLogin) {
        return fail('PLATFORM_ERROR', '系统开机自启设置未生效（便携版路径含空格或系统策略限制）');
      }
      return ok({ openAtLogin: actual });
    } catch (e) {
      return fail('PLATFORM_ERROR', e instanceof Error ? e.message : '设置开机自启失败');
    }
  });

  /* ---------------------------------------------------------------- *
   * v1.5 增量：4 条受控更新通道（严格白名单；绝不接收任意路径 / 命令 / 参数）
   * ---------------------------------------------------------------- */
  ipcMain.handle(CH.updateCapability, () => ok(updateCapabilityInfo()));

  ipcMain.handle(CH.updateDownload, async (event, payload) => {
    if (!isStrictObject(payload, ['url', 'fileName', 'size', 'route', 'proxy'])) {
      return fail('VALIDATION_ERROR', 'update-download 仅接受 url、fileName、size、route、proxy 五个字段');
    }
    const u = parseAllowedUrl(payload.url, UPDATE_HOST_ALLOWLIST);
    if (!u) return fail('UNSAFE_URL', '更新包地址不在允许的下载域名白名单内（https）');
    // 仅放行 github.com 下 starCheck 自己的 Release 下载路径（URL 解析已归一化 .. 段）
    const uPath = u.pathname.toLowerCase();
    if (!uPath.startsWith(UPDATE_PATH_PREFIX) || uPath.length <= UPDATE_PATH_PREFIX.length) {
      return fail('UNSAFE_URL', '更新包地址必须指向 starCheck 的 Release 下载路径');
    }
    if (!isSafeUpdateFileName(payload.fileName)) return fail('VALIDATION_ERROR', '更新包文件名不合法');
    const declaredSize = payload.size;
    if (typeof declaredSize !== 'number' || !Number.isFinite(declaredSize) || declaredSize <= 0 || declaredSize > UPDATE_MAX_BYTES) {
      return fail('VALIDATION_ERROR', '更新包大小不合法');
    }
    // v1.1.4：下载线路（auto / direct / proxy）与加速代理前缀校验
    const route = payload.route;
    if (typeof route !== 'string' || !UPDATE_ROUTES.includes(route)) {
      return fail('VALIDATION_ERROR', '下载线路不合法（仅支持 auto / direct / proxy）');
    }
    if (typeof payload.proxy !== 'string' || payload.proxy.length > UPDATE_PROXY_MAX_LENGTH) {
      return fail('VALIDATION_ERROR', '加速代理地址无效');
    }
    let proxyPrefix = '';
    if (route !== 'direct') {
      const normalized = normalizeProxyPrefix(payload.proxy);
      if (normalized === null) return fail('VALIDATION_ERROR', '加速代理地址无效');
      proxyPrefix = normalized;
    }
    const originalUrl = u.toString();
    const candidates = buildRouteCandidates(originalUrl, route, proxyPrefix);
    if (!candidates || candidates.length === 0) return fail('VALIDATION_ERROR', '加速代理地址无效');
    if (!updateCapabilityInfo().canAutoUpdate) {
      return fail('PLATFORM_ERROR', '当前版本不支持应用内自动更新，请前往下载页');
    }
    if (activeUpdate !== null) return fail('PLATFORM_ERROR', '已有更新包正在下载，请稍候');

    const dir = updateDownloadDir();
    const fileName = payload.fileName;
    const partPath = path.join(dir, `${fileName}.part`);
    const finalPath = path.join(dir, fileName);
    const controller = new AbortController();
    const task = { controller, fileName, partPath, finalPath };
    activeUpdate = task;

    const sender = event && typeof event === 'object' ? event.sender : null;
    let received = 0;
    let total = declaredSize;
    // 当前线路标签（'GitHub' 或代理 hostname）：每次进度推送都带上，便于渲染层展示
    let routeLabel = candidates[0].label;
    let lastPushAt = 0;
    const push = (phase, error) => {
      const now = Date.now();
      if (phase === 'downloading' && now - lastPushAt < UPDATE_PROGRESS_INTERVAL_MS) return;
      lastPushAt = now;
      /** @type {{ phase: string, received: number, total: number, route: string, error?: string }} */
      const progress = { phase, received, total, route: routeLabel };
      if (typeof error === 'string' && error !== '') progress.error = error;
      sendUpdateProgress(sender, progress);
    };

    /** @type {import('node:fs/promises').FileHandle | null} */
    let handle = null;
    try {
      await fsp.mkdir(dir, { recursive: true });

      // 自动模式：先对各候选线路做小流量测速探测，按速度降序尝试完整下载；
      // 探测全部失败 ≠ 下载不可用（如直连探测超时但完整下载仍可成功）→ 退化为按候选顺序（直连优先）尝试
      /** @type {Array<{ kind: 'direct' | 'proxy', label: string, url: string }>} */
      let order = candidates;
      if (route === 'auto' && candidates.length > 1) {
        const probed = await Promise.all(
          candidates.map(async (candidate) => ({ candidate, speed: await probeRouteCandidate(candidate, controller.signal) })),
        );
        if (controller.signal.aborted) {
          push('cancelled');
          return fail('CANCELLED', '已取消下载更新包');
        }
        const usable = probed.filter((item) => typeof item.speed === 'number' && Number.isFinite(item.speed) && item.speed > 0);
        if (usable.length === 0) {
          // 探测全失败：保持原始候选顺序（直连优先）继续走完整下载，全部完整下载都失败才 NETWORK_ERROR
          debugLog('update-download:probe-failed-fallback-direct', { candidates: candidates.map((c) => c.label) });
        } else {
          usable.sort((a, b) => Number(b.speed) - Number(a.speed));
          order = usable.map((item) => item.candidate);
        }
      }

      // 按候选顺序逐个尝试完整下载（每个候选失败即清理 .part 并尝试下一条）
      /** @type {unknown} */
      let lastError = null;
      for (const candidate of order) {
        if (controller.signal.aborted) break;
        routeLabel = candidate.label;
        received = 0;
        total = declaredSize;
        try {
          push('downloading');
          const res = await net.fetch(candidate.url, { method: 'GET', signal: controller.signal, redirect: 'follow' });
          if (!res || res.ok !== true) throw new Error(`http-${res && typeof res.status === 'number' ? res.status : 0}`);
          const lenHeader = res.headers && typeof res.headers.get === 'function' ? res.headers.get('content-length') : null;
          const declared = lenHeader === null || lenHeader === '' ? NaN : Number(lenHeader);
          if (Number.isFinite(declared) && declared > 0) {
            if (declared > UPDATE_MAX_BYTES) throw new Error('too-large');
            total = declared;
          }
          // 'w' 会截断已有 .part（上一次尝试失败后已清理，双保险）
          handle = await fsp.open(partPath, 'w');
          const body = res.body;
          if (body && typeof body.getReader === 'function') {
            const reader = body.getReader();
            for (;;) {
              const chunk = await reader.read();
              if (chunk.done) break;
              const buf = chunk.value;
              if (!buf || buf.byteLength === 0) continue;
              received += buf.byteLength;
              if (received > UPDATE_MAX_BYTES) throw new Error('too-large');
              await handle.write(buf);
              push('downloading');
            }
          } else {
            const buf = Buffer.from(await res.arrayBuffer());
            received = buf.byteLength;
            if (received > UPDATE_MAX_BYTES) throw new Error('too-large');
            await handle.write(buf);
          }
          // 完整性：响应声明了 content-length 时，实收字节数必须与声明一致（截断包不得 rename 成完整包）
          if (Number.isFinite(declared) && declared > 0 && received !== declared) {
            throw new Error(`incomplete-${received}/${declared}`);
          }
          await handle.close();
          handle = null;
          await fsp.rename(partPath, finalPath);
          downloadedUpdate = { fileName, filePath: finalPath, bytes: received };
          push('downloaded');
          return ok({ fileName, bytes: received });
        } catch (e) {
          lastError = e;
          if (handle) {
            try {
              await handle.close();
            } catch {
              /* ignore */
            }
            handle = null;
          }
          try {
            await fsp.unlink(partPath);
          } catch {
            /* ignore */
          }
          const abortedHere = controller.signal.aborted === true || (e && e.name === 'AbortError');
          debugLog('update-download:attempt-failed', {
            route: candidate.label,
            message: e instanceof Error ? e.message : String(e),
            aborted: abortedHere,
          });
          if (abortedHere) break;
          // 该线路失败 → 继续尝试下一条候选
        }
      }

      const aborted = controller.signal.aborted === true || (lastError && lastError.name === 'AbortError');
      if (aborted) {
        push('cancelled');
        return fail('CANCELLED', '已取消下载更新包');
      }
      debugLog('update-download:error', { message: lastError instanceof Error ? lastError.message : String(lastError) });
      push('error', 'download-failed');
      return fail('NETWORK_ERROR', '更新包下载失败，请检查网络后重试');
    } catch (e) {
      // 兜底：mkdir / 探测等未在上方处理的异常
      if (handle) {
        try {
          await handle.close();
        } catch {
          /* ignore */
        }
      }
      try {
        await fsp.unlink(partPath);
      } catch {
        /* ignore */
      }
      const aborted = controller.signal.aborted === true || (e && e.name === 'AbortError');
      if (aborted) {
        push('cancelled');
        return fail('CANCELLED', '已取消下载更新包');
      }
      debugLog('update-download:error', { message: e instanceof Error ? e.message : String(e) });
      push('error', 'download-failed');
      return fail('NETWORK_ERROR', '更新包下载失败，请检查网络后重试');
    } finally {
      if (activeUpdate === task) activeUpdate = null;
    }
  });

  ipcMain.handle(CH.updateCancel, () => {
    if (activeUpdate === null) return ok(null);
    try {
      activeUpdate.controller.abort();
    } catch {
      /* ignore */
    }
    return ok(null);
  });

  ipcMain.handle(CH.updateInstall, async () => {
    if (!downloadedUpdate) return fail('PLATFORM_ERROR', '尚未下载更新包');
    const dir = path.resolve(updateDownloadDir());
    const filePath = path.resolve(downloadedUpdate.filePath);
    if (path.dirname(filePath) !== dir || path.basename(filePath) !== downloadedUpdate.fileName) {
      return fail('VALIDATION_ERROR', '更新包路径不合法');
    }
    if (!isSafeUpdateFileName(downloadedUpdate.fileName)) return fail('VALIDATION_ERROR', '更新包文件名不合法');
    try {
      const stat = await fsp.stat(filePath);
      if (!stat.isFile() || stat.size <= 0) return fail('PLATFORM_ERROR', '更新包不存在或已损坏');
    } catch {
      return fail('PLATFORM_ERROR', '更新包不存在或已损坏');
    }
    // 用后即清：防止 150ms 退出窗口内重复点击 spawn 多个安装器；spawn 失败也保持清空（重新下载即可）
    downloadedUpdate = null;
    /** @type {import('node:child_process').ChildProcess | null} */
    let child = null;
    try {
      // 静默安装：仅传固定参数 /S（NSIS），不接收 renderer 传入的路径或参数
      child = spawn(filePath, ['/S'], { detached: true, stdio: 'ignore' });
    } catch (e) {
      return fail('PLATFORM_ERROR', e instanceof Error ? e.message : '无法启动安装程序');
    }
    if (!child) return fail('PLATFORM_ERROR', '无法启动安装程序');
    // spawn 失败是「异步 error 事件」（安全软件拦截 / 文件被锁 / CreateProcess 失败），try/catch 捕不到：
    // 必须等真实启动结果再决定是否退出（不加超时兜底：Node 保证成功发 'spawn'、失败发 'error'）。
    // 真实 ChildProcess 启动成功时同步即有 pid，故 pid 存在即可判定已启动，无 pid 时等待事件结果。
    const started = await new Promise((resolve) => {
      let settled = false;
      /** @param {boolean} value */
      const done = (value) => {
        if (settled) return;
        settled = true;
        resolve(value);
      };
      if (typeof child.once === 'function') {
        child.once('spawn', () => done(true));
        child.once('error', () => done(false));
      }
      if (typeof child.pid === 'number' && child.pid > 0) done(true);
    });
    // 未成功启动：不置 isQuitting、不 quit、不 unref，渲染层据失败结果给出提示
    if (started !== true) return fail('PLATFORM_ERROR', '无法启动安装程序');
    if (typeof child.unref === 'function') child.unref();
    // 走「真正退出」路径：置 isQuitting 避免首次关闭提示 / 托盘隐藏拦截
    isQuitting = true;
    setTimeout(() => {
      try {
        app.quit();
      } catch {
        /* ignore */
      }
    }, 150);
    return ok(null);
  });
}

/* ------------------------------------------------------------------ *
 * 生产静态资源：自定义安全协议 app://starcheck/…（替代 loadFile，规避 file:// 的 ESM CORS 拦截）
 * ------------------------------------------------------------------ */
function textResponse(status, body) {
  return new Response(body, { status, headers: { 'content-type': 'text/plain; charset=utf-8' } });
}

function registerAppProtocol() {
  protocol.handle(APP_SCHEME, async (request) => {
    try {
      const resolved = resolveAppRequest(DIST_ROOT, request.url);
      if (resolved.status === 'bad-request') return textResponse(400, 'Bad Request');
      if (resolved.status === 'forbidden') return textResponse(403, 'Forbidden');
      if (resolved.status === 'not-found') return textResponse(404, 'Not Found');

      // 仅提供 dist 内的普通文件；目录 / 缺失 / 非文件 → 404
      let stat;
      try {
        stat = await fsp.stat(resolved.filePath);
      } catch {
        return textResponse(404, 'Not Found');
      }
      if (!stat.isFile()) return textResponse(404, 'Not Found');

      // net.fetch(file://…) 读取本地文件并带正确 MIME / 流式返回
      const res = await net.fetch(pathToFileURL(resolved.filePath).toString());
      return res;
    } catch {
      return textResponse(404, 'Not Found');
    }
  });
}

/* ------------------------------------------------------------------ *
 * 窗口
 * ------------------------------------------------------------------ */
function resolveDevServerUrl() {
  const u = parseDevServerUrl(process.env.VITE_DEV_SERVER_URL);
  return u === null ? null : u.toString();
}

function isAllowedNavigation(target) {
  return isAllowedNavigationUrl(target, { devServerUrl: process.env.VITE_DEV_SERVER_URL ?? null });
}

/**
 * 冒烟自检（仅 STARCHECK_SMOKE=1 且未打包时）：加载完成后输出渲染结果摘要并退出。
 * Windows 下 GUI 子系统的 electron.exe 常拿不到父进程 stdout，因此同时把报告写到
 * `STARCHECK_SMOKE_OUT`（默认系统临时目录 starcheck-smoke.json）便于读取。
 */
function attachSmoke(wc) {
  if (!SMOKE) return;
  /** @type {string[]} */
  const errors = [];
  let finished = false;
  const finish = (report) => {
    if (finished) return;
    finished = true;
    const json = JSON.stringify(report, null, 2);
    console.log(`[starcheck-smoke] ${JSON.stringify(report)}`);
    try {
      const outFile = process.env.STARCHECK_SMOKE_OUT || path.join(os.tmpdir(), 'starcheck-smoke.json');
      fs.writeFileSync(outFile, json, 'utf8');
    } catch {
      /* 写报告失败不影响退出码 */
    }
    setTimeout(() => app.exit(report.ok ? 0 : 1), 100);
  };
  wc.on('console-message', (...args) => {
    // Electron 35+：单参数事件对象 { level, message, lineNumber, sourceId, frame }；旧签名：(event, level, message, line, sourceId)
    const first = args[0];
    let level = '';
    let message = '';
    if (first && typeof first === 'object' && 'message' in first) {
      level = String(first.level ?? '');
      message = String(first.message ?? '');
    } else {
      level = String(args[1] ?? '');
      message = String(args[2] ?? '');
    }
    if (level === 'error' || level === '3' || level === '2') errors.push(message);
  });
  wc.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (isMainFrame === false) return;
    finish({ ok: false, stage: 'did-fail-load', errorCode, errorDescription, url: validatedURL, errors });
  });
  wc.once('did-finish-load', () => {
    setTimeout(() => {
      const probe =
        "(() => { const root = document.getElementById('root'); return { href: location.href, title: document.title," +
        " rootChildren: root ? root.childElementCount : -1, text: (document.body ? document.body.innerText : '').replace(/\\s+/g, ' ').slice(0, 120) }; })()";
      Promise.resolve(wc.executeJavaScript(probe))
        .then((info) => {
          finish({ ok: errors.length === 0 && info && info.rootChildren > 0, info, errors });
        })
        .catch((e) => finish({ ok: false, stage: 'executeJavaScript', error: String(e), errors }));
    }, 2500);
  });
  setTimeout(() => finish({ ok: false, stage: 'timeout', errors }), 25000);
}

function createWindow() {
  const win = new BrowserWindow({
    width: WINDOW.width,
    height: WINDOW.height,
    minWidth: WINDOW.minWidth,
    minHeight: WINDOW.minHeight,
    backgroundColor: WINDOW.backgroundColor,
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
      devTools: !app.isPackaged,
    },
  });
  mainWindow = win;

  win.once('ready-to-show', () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.show();
  });

  // 首次关闭窗口：原生提示框让用户选择「退出程序 / 隐藏到系统托盘 / 取消」，并可勾选「不再提醒我」
  // 勾选后持久化 close-prompt.json；后续关闭完全沿用托盘模式逻辑
  win.on('close', (event) => {
    debugLog('window:close', { isQuitting, exitBehavior, hasTray: !!tray, closePromptDismissed });
    if (isQuitting) return;
    if (!closePromptDismissed && !closePromptInFlight) {
      event.preventDefault();
      closePromptInFlight = true;
      const text = CLOSE_PROMPT_TEXT[currentLocale] || CLOSE_PROMPT_TEXT['zh-CN'];
      const options = {
        type: 'question',
        message: text.message,
        detail: text.detail,
        buttons: text.buttons,
        defaultId: exitBehavior === 'tray' ? 1 : 0,
        cancelId: 2,
        noLink: true,
        checkboxLabel: text.checkboxLabel,
      };
      Promise.resolve()
        .then(() => dialog.showMessageBox(win, options))
        .then((result) => {
          const response = result && typeof result.response === 'number' ? result.response : 2;
          const checkboxChecked = !!(result && result.checkboxChecked === true);
          if (checkboxChecked) {
            closePromptDismissed = true;
            saveClosePromptDismissed();
          }
          debugLog('close-prompt', { locale: currentLocale, response, checkboxChecked });
          if (response === 0) {
            isQuitting = true;
            app.quit();
          } else if (response === 1) {
            if (!applyTrayState(true)) {
              debugLog('close-prompt:tray-unavailable', { locale: currentLocale });
              isQuitting = true;
              app.quit();
              return;
            }
            if (!win.isDestroyed()) win.hide();
            debugLog('window:hidden', { visible: win.isVisible(), fromPrompt: true });
          }
          // response === 2（取消）：保持窗口打开，不隐藏也不退出
        })
        .catch((e) => {
          debugLog('close-prompt:error', { message: e instanceof Error ? e.message : String(e) });
        })
        .finally(() => {
          closePromptInFlight = false;
        });
      return;
    }
    if (exitBehavior === 'tray' && tray && !tray.isDestroyed()) {
      event.preventDefault();
      if (!win.isDestroyed()) win.hide();
      debugLog('window:hidden', { visible: win.isVisible() });
    }
  });

  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null;
  });

  const wc = mainWindow.webContents;
  // 禁止页面自行打开新窗口（外链统一由 IPC + 系统浏览器处理）
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  // 阻止导航离开应用：仅放行 app://starcheck/…（同源）与 dev server 同源
  wc.on('will-navigate', (event, url) => {
    const target = typeof url === 'string' && url !== '' ? url : event && typeof event.url === 'string' ? event.url : '';
    if (!isAllowedNavigation(target)) event.preventDefault();
  });

  const devUrl = resolveDevServerUrl();
  if (devUrl !== null) {
    void mainWindow.loadURL(devUrl);
  } else {
    // 生产：自定义安全协议（不得改用 loadFile：file:// 下 ESM 会被 CORS 拦截导致白屏）
    void mainWindow.loadURL(APP_INDEX_URL);
  }
  attachSmoke(wc);
}

/* ------------------------------------------------------------------ *
 * 生命周期
 * ------------------------------------------------------------------ */
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (event, commandLine, workingDirectory) => {
    debugLog('second-instance', {
      argv: process.argv,
      commandLine,
      workingDirectory,
      execPath: process.execPath,
      userData: app.getPath('userData'),
      portableDir: process.env.PORTABLE_EXECUTABLE_DIR || null,
      hasWindow: !!mainWindow,
    });
    // v1.4：含托盘隐藏态 / 最小化态统一恢复
    restoreWindow();
  });

  app.whenReady().then(() => {
    debugLog('app:ready', {
      argv: process.argv,
      execPath: process.execPath,
      userData: app.getPath('userData'),
      portableDir: process.env.PORTABLE_EXECUTABLE_DIR || null,
    });
    try {
      session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
    } catch {
      /* ignore */
    }
    try {
      registerAppProtocol();
    } catch (e) {
      console.error('[starCheck][main] registerAppProtocol failed:', e && e.message ? e.message : e);
    }
    registerIpc();
    loadClosePromptDismissed();
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
      else restoreWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('before-quit', () => {
    isQuitting = true;
    for (const controller of Array.from(inflight.values())) {
      try {
        controller.abort();
      } catch {
        /* ignore */
      }
    }
    inflight.clear();
  });

  // v1.4：退出前销毁托盘，防止 Windows 通知区域残留幽灵图标
  app.on('will-quit', () => {
    destroyTray();
  });
}

// 主进程兜底：未捕获异常只记录，不让进程静默退出
process.on('uncaughtException', (err) => {
  try {
    console.error('[starCheck][main] uncaughtException:', err && err.message ? err.message : err);
  } catch {
    /* ignore */
  }
});
process.on('unhandledRejection', (reason) => {
  try {
    console.error('[starCheck][main] unhandledRejection:', reason);
  } catch {
    /* ignore */
  }
});
