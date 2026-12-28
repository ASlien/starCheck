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
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        controller.abort();
      } catch {
        /* ignore */
      }
    }, timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();

    try {
      // 必须用 Electron net.fetch：Node 22 内置 fetch（undici）不读 Windows 系统代理/证书库，
      // 在需要代理或企业根证书的网络下会直接抛 TypeError: fetch failed（UNABLE_TO_GET_ISSUER_CERT_LOCALLY）。
      const res = await net.fetch(u.toString(), { method, headers, body, signal: controller.signal, redirect: 'follow' });
      const lenHeader = res.headers.get('content-length');
      if (lenHeader !== null && Number(lenHeader) > MAX_RESPONSE_BYTES) {
        try {
          controller.abort();
        } catch {
          /* ignore */
        }
        return fail('UNKNOWN', '响应体过大，已中止');
      }
      const text = await res.text();
      if (text.length > MAX_RESPONSE_BYTES) return fail('UNKNOWN', '响应体过大，已中止');
      /** @type {Record<string, string>} */
      const outHeaders = {};
      res.headers.forEach((value, key) => {
        outHeaders[key.toLowerCase()] = value;
      });
      return ok({ status: res.status, headers: outHeaders, body: text });
    } catch (e) {
      const name = e && typeof e === 'object' && 'name' in e ? String(e.name) : '';
      const cause =
        e && typeof e === 'object' && 'cause' in e && e.cause && typeof e.cause === 'object' && 'code' in e.cause
          ? String(e.cause.code)
          : '';
      // 诊断码仅写主进程日志，不把原始英文 `fetch failed` 抛给渲染层
      if (cause !== '') console.error('[starCheck][main] http failed:', cause);
      if (timedOut) return fail('TIMEOUT', '请求超时，请稍后重试');
      if (controller.signal.aborted || name === 'AbortError') return fail('CANCELLED', '请求已取消');
      const certFailure =
        cause === 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY' ||
        cause === 'CERT_HAS_EXPIRED' ||
        cause === 'DEPTH_ZERO_SELF_SIGNED_CERT' ||
        cause === 'ERR_CERT_AUTHORITY_INVALID';
      return fail(
        'NETWORK_ERROR',
        certFailure ? 'GitHub 证书校验失败，请检查网络代理或系统时间' : '无法连接 GitHub，请检查网络或代理设置',
      );
    } finally {
      clearTimeout(timer);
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
