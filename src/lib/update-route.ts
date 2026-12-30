/**
 * 更新包下载线路（v1.1.4 增量；零依赖纯逻辑，供 storage / UI / 测试共用）。
 *
 * 机制（借鉴 Argus 的下载线路与加速代理）：
 *  - 加速代理是「加在 GitHub 下载地址之前的前缀」，例如 `https://gh-proxy.com/` + GitHub 直链；
 *  - `auto`：主进程在下载前对直连与各代理做小流量测速探测，选最快线路，失败按速度降序回退；
 *  - `direct`：只走 GitHub 直连；`proxy`：只走加速代理。
 *
 * 依赖方向：types ← update-route（**不** import storage / platform，避免循环依赖）。
 */
import type { UpdateRoute } from './types';

export type { UpdateRoute } from './types';

/** 线路三态（与主进程 UPDATE_ROUTES 一致）。 */
export const UPDATE_ROUTE_OPTIONS: readonly UpdateRoute[] = ['auto', 'direct', 'proxy'];

/** 内置加速代理预设（前缀式；ghfast.top 已退役，不再内置）。 */
export const UPDATE_PROXY_PRESETS: readonly string[] = ['https://gh-proxy.com/', 'https://gh-proxy.org/'];

/** 默认线路：自动（测速择优）。 */
export const DEFAULT_UPDATE_ROUTE: UpdateRoute = 'auto';

/** 默认加速代理前缀。 */
export const DEFAULT_UPDATE_PROXY = 'https://gh-proxy.com/';

/** 代理前缀最大长度（与主进程校验一致）。 */
export const UPDATE_PROXY_MAX_LENGTH = 256;

/** 无法解析前缀时的回退显示名。 */
export const PROXY_FALLBACK_LABEL = 'proxy';

/** starCheck 自己的 Release 下载路径前缀（小写比较）。 */
const STARCHECK_DOWNLOAD_PREFIX = '/aslien/starcheck/releases/download/';

/**
 * 归一化加速代理前缀：仅接受 https 前缀地址。
 * 规则：trim 后长度 1..256；可被 URL 解析；protocol === 'https:'；无内嵌凭证；
 * 无 query / hash；hostname 非空；返回 `origin + pathname` 且确保以 `/` 结尾。
 * 非法 → null。
 */
export function normalizeProxyPrefix(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > UPDATE_PROXY_MAX_LENGTH) return null;
  // 严格前缀：`https://` 后必须紧跟主机名首字符（拒绝 `https:///path` 这类空 authority 写法）
  if (!/^https:\/\/[^/?#\s]/i.test(trimmed)) return null;
  let parsed: URL;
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

/**
 * 拼接代理下载地址：`${normalizedPrefix}${githubUrl}`。
 * githubUrl 必须指向 `https://github.com/ASlien/starCheck/releases/download/…`（大小写不敏感），
 * 前缀必须经 normalizeProxyPrefix 合法；否则 null。
 */
export function buildProxyDownloadUrl(githubUrl: string, prefix: string): string | null {
  if (typeof githubUrl !== 'string' || githubUrl.length === 0 || githubUrl.length > 4096) return null;
  let target: URL;
  try {
    target = new URL(githubUrl);
  } catch {
    return null;
  }
  if (target.protocol !== 'https:') return null;
  if (target.username !== '' || target.password !== '') return null;
  if (target.hostname.toLowerCase() !== 'github.com') return null;
  const pathname = target.pathname.toLowerCase();
  if (!pathname.startsWith(STARCHECK_DOWNLOAD_PREFIX) || pathname.length <= STARCHECK_DOWNLOAD_PREFIX.length) return null;
  const normalized = normalizeProxyPrefix(prefix);
  if (normalized === null) return null;
  return `${normalized}${githubUrl}`;
}

/** 代理前缀的显示名（hostname，如 'gh-proxy.com'）；非法 → 'proxy'。 */
export function proxyHostLabel(prefix: string): string {
  const normalized = normalizeProxyPrefix(prefix);
  if (normalized === null) return PROXY_FALLBACK_LABEL;
  try {
    const host = new URL(normalized).hostname;
    return host === '' ? PROXY_FALLBACK_LABEL : host;
  } catch {
    return PROXY_FALLBACK_LABEL;
  }
}
