/**
 * starCheck · Electron 主进程安全辅助（纯函数，无 electron 依赖 → 可在 Node/Vitest 中直接单测）
 *
 * 背景：Chromium 对 file:// 下的 ES Module 脚本按跨域（origin 'null'）处理并拦截
 * （`Access to script at 'file:///…/assets/index-*.js' from origin 'null' has been blocked by CORS policy`），
 * 因此生产包不能用 loadFile() 直接加载 dist/index.html；改用自定义安全协议 `app://starcheck/…`
 * 提供 dist 静态资源（standard + secure + supportFetchAPI + corsEnabled + stream），同源即可正常加载 ESM。
 *
 * 本文件提供：
 *  - 协议常量：APP_SCHEME / APP_HOST / APP_ORIGIN / APP_INDEX_URL / APP_PRIVILEGES
 *  - resolveAppRequest(distRoot, url)：把 app://starcheck/... 映射到 dist 内文件路径，带目录穿越防护
 *  - parseDevServerUrl(raw) / isAllowedNavigationUrl(target, { devServerUrl })：导航白名单判定
 */
'use strict';

const path = require('node:path');

const APP_SCHEME = 'app';
const APP_HOST = 'starcheck';
const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`;
const APP_INDEX_URL = `${APP_ORIGIN}/index.html`;

/** 自定义协议特权：standard 让相对路径按 URL 语义解析；secure 视作安全上下文（等同 https）；corsEnabled 允许渲染层 fetch */
const APP_PRIVILEGES = Object.freeze({
  standard: true,
  secure: true,
  supportFetchAPI: true,
  corsEnabled: true,
  stream: true,
});

/** 开发服务器仅允许本机回环地址 */
const DEV_ORIGIN_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

/**
 * 解析 VITE_DEV_SERVER_URL：仅接受 http://localhost|127.0.0.1|::1[:port]；其它返回 null。
 * @param {unknown} raw
 * @returns {URL | null}
 */
function parseDevServerUrl(raw) {
  if (typeof raw !== 'string' || raw === '') return null;
  let u;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== 'http:') return null;
  if (!DEV_ORIGIN_HOSTS.includes(u.hostname)) return null;
  if (u.username !== '' || u.password !== '') return null;
  return u;
}

/**
 * target 是否位于 root 目录内（含相等）。
 * @param {string} root
 * @param {string} target
 */
function isWithinDir(root, target) {
  const r = path.resolve(root);
  const t = path.resolve(target);
  if (t === r) return true;
  return t.startsWith(r + path.sep);
}

/**
 * 把 `app://starcheck/<path>` 解析为 dist 目录内的绝对文件路径（纯路径运算，不触碰文件系统）。
 * 规则（从严，失败即拒）：
 *  - 仅接受 scheme=app、host=starcheck 且无端口；其它 → not-found（404）
 *  - 空路径 / '/' → index.html
 *  - decodeURIComponent 失败或含 NUL → bad-request（400）
 *  - 解码后含反斜杠、点段（`.` / `..`）、盘符段（`C:`）→ forbidden（403）
 *  - 解析结果必须落在 distRoot 内（含相等），否则 forbidden（403）
 *
 * 注：WHATWG URL 在解析阶段已把「完整段」的 `%2e%2e/` 归一化（`app://starcheck/%2e%2e/%2e%2e/x`
 * 得到的 pathname 就是 `/x`），因此这类输入到达这里时已不含 `..`，不会逃出 dist；
 * 而 `%2e%2e%2f` / `%2e%2e%5c` / `..%5c` 这类「解码后才显形」的穿越会被下面的段检查与 isWithinDir 双重拦下。
 * @param {string} distRoot
 * @param {string} rawUrl
 * @returns {{ status: 'ok', filePath: string } | { status: 'bad-request' } | { status: 'forbidden' } | { status: 'not-found' }}
 */
function resolveAppRequest(distRoot, rawUrl) {
  const root = path.resolve(distRoot);
  if (typeof rawUrl !== 'string' || rawUrl === '') return { status: 'bad-request' };
  let u;
  try {
    u = new URL(rawUrl);
  } catch {
    return { status: 'bad-request' };
  }
  if (u.protocol !== `${APP_SCHEME}:` || u.hostname !== APP_HOST) return { status: 'not-found' };
  // app:// 协议无端口语义，带端口的一律不属于合法应用源
  if (u.port !== '') return { status: 'not-found' };

  let decoded;
  try {
    decoded = decodeURIComponent(u.pathname);
  } catch {
    return { status: 'bad-request' };
  }
  if (decoded.includes('\u0000')) return { status: 'bad-request' };
  // 浏览器 URL 的 pathname 不会出现裸反斜杠；一旦出现即视为路径穿越尝试
  if (decoded.includes('\\')) return { status: 'forbidden' };

  if (decoded === '' || decoded === '/') decoded = '/index.html';

  const segments = decoded.split('/').filter((s) => s !== '');
  // 显式拒绝点段与盘符段（编码分隔符解码后才现形的情况）
  for (const seg of segments) {
    if (seg === '.' || seg === '..') return { status: 'forbidden' };
    if (/^[A-Za-z]:$/.test(seg) || /^[A-Za-z]:/.test(seg)) return { status: 'forbidden' };
  }

  const rel = decoded.startsWith('/') ? `.${decoded}` : `./${decoded}`;
  const target = path.resolve(root, rel);

  if (target === root) return { status: 'ok', filePath: path.join(root, 'index.html') };
  if (!isWithinDir(root, target)) return { status: 'forbidden' };
  return { status: 'ok', filePath: target };
}

/**
 * 导航白名单：
 *  - `app://starcheck/...`（同源，任意 pathname）放行
 *  - dev 模式下放行 VITE_DEV_SERVER_URL 同源
 *  - 其它（file:、https 外部站、其它 host 的 app: 等）一律拒绝
 * @param {string} target
 * @param {{ devServerUrl?: string | null }} [opts]
 */
function isAllowedNavigationUrl(target, opts) {
  if (typeof target !== 'string' || target === '') return false;
  let u;
  try {
    u = new URL(target);
  } catch {
    return false;
  }
  if (u.protocol === `${APP_SCHEME}:`) return u.hostname === APP_HOST && u.port === '';
  const dev = parseDevServerUrl(opts && opts.devServerUrl);
  if (dev === null) return false;
  return u.origin === dev.origin;
}

module.exports = {
  APP_SCHEME,
  APP_HOST,
  APP_ORIGIN,
  APP_INDEX_URL,
  APP_PRIVILEGES,
  DEV_ORIGIN_HOSTS,
  parseDevServerUrl,
  isWithinDir,
  resolveAppRequest,
  isAllowedNavigationUrl,
};
