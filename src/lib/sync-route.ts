/**
 * 同步线路（v1.1.5 增量；零依赖纯逻辑，供 storage / UI / github / 测试共用）。
 *
 * 机制：沿用 v1.1.4 下载线路的「前缀式加速代理」，但作用对象是 GitHub API
 * （api.github.com）——把 `https://api.github.com/...` 拼在代理前缀之后，
 * 例如 `https://gh-proxy.com/https://api.github.com/user/starred?per_page=100&page=1`。
 *  - direct（默认）：所有 GitHub API 请求直连 api.github.com；
 *  - proxy：仅当用户显式开启时，api.github.com 请求经配置的代理转发；请求头里的
 *    Authorization Token 会经过该代理服务器，UI 必须给出明确警告；主进程在代理
 *    传输失败 / 代理自身报错时自动回退直连。
 * OAuth 设备码端点（github.com）永不代理；更新检查（匿名请求 api.github.com 的
 * starCheck Release）走独立逻辑，不受同步线路影响。
 *
 * 依赖方向：types ← update-route ← sync-route（**不** import storage / platform / hooks）。
 */
import type { SyncRoute } from './types';
import { DEFAULT_UPDATE_PROXY, UPDATE_PROXY_PRESETS, normalizeProxyPrefix } from './update-route';

export type { SyncRoute } from './types';

/** 同步线路两态（与主进程一致）。 */
export const SYNC_ROUTE_OPTIONS: readonly SyncRoute[] = ['direct', 'proxy'];

/** 默认同步线路：直连（不把 Token 交给第三方代理）。 */
export const DEFAULT_SYNC_ROUTE: SyncRoute = 'direct';

/** 默认同步加速代理前缀（与下载线路默认值一致）。 */
export const DEFAULT_SYNC_PROXY = DEFAULT_UPDATE_PROXY;

/** 同步加速代理预设（与下载线路同一组：已实测支持 api.github.com 前缀代理）。 */
export const SYNC_PROXY_PRESETS: readonly string[] = UPDATE_PROXY_PRESETS;

/** 允许被代理的 GitHub API 主机（仅此主机；github.com 的 OAuth 端点永不代理）。 */
export const PROXIED_API_HOST = 'api.github.com';

/** 原始 API 地址长度上限（与主进程校验一致）。 */
export const MAX_API_URL_LENGTH = 4096;

/**
 * 拼接代理 API 地址：`${normalizedPrefix}${apiUrl}`。
 * apiUrl 必须满足：https、无内嵌凭证、hostname === 'api.github.com'、pathname 以 `/` 开头且非空、
 * 长度 1..4096；prefix 必须经 normalizeProxyPrefix 合法；否则 null。
 * 代理地址只能由「合法 https 前缀 + 已校验的 api.github.com 地址」拼成，不接受任意目标地址。
 */
export function buildProxyApiUrl(apiUrl: string, prefix: string): string | null {
  if (typeof apiUrl !== 'string' || apiUrl.length === 0 || apiUrl.length > MAX_API_URL_LENGTH) return null;
  let target: URL;
  try {
    target = new URL(apiUrl);
  } catch {
    return null;
  }
  if (target.protocol !== 'https:') return null;
  if (target.username !== '' || target.password !== '') return null;
  if (target.hostname.toLowerCase() !== PROXIED_API_HOST) return null;
  if (target.pathname.length <= 1) return null;
  const normalized = normalizeProxyPrefix(prefix);
  if (normalized === null) return null;
  const out = `${normalized}${apiUrl}`;
  if (out.length > MAX_API_URL_LENGTH) return null;
  return out;
}

export interface ApiRouteConfig {
  route: SyncRoute;
  proxy: string;
}

let apiRouteConfig: ApiRouteConfig = { route: DEFAULT_SYNC_ROUTE, proxy: DEFAULT_SYNC_PROXY };

/** 设置当前同步线路配置（非法值回退默认；由 controller 在启动加载与设置变更时调用）。 */
export function setApiRouteConfig(cfg: { route?: unknown; proxy?: unknown }): ApiRouteConfig {
  const route = SYNC_ROUTE_OPTIONS.includes(cfg?.route as SyncRoute)
    ? (cfg.route as SyncRoute)
    : DEFAULT_SYNC_ROUTE;
  const proxy = normalizeProxyPrefix(cfg?.proxy) ?? DEFAULT_SYNC_PROXY;
  apiRouteConfig = { route, proxy };
  return { ...apiRouteConfig };
}

/** 读取当前同步线路配置（副本）。 */
export function getApiRouteConfig(): ApiRouteConfig {
  return { ...apiRouteConfig };
}

/**
 * 当前请求应携带的代理前缀：仅 route==='proxy' 且（未传 url 或 url 指向 api.github.com）时
 * 返回归一化前缀；否则 null（直连）。
 */
export function activeSyncProxyPrefix(url?: string): string | null {
  if (apiRouteConfig.route !== 'proxy') return null;
  if (typeof url === 'string') {
    try {
      if (new URL(url).hostname.toLowerCase() !== PROXIED_API_HOST) return null;
    } catch {
      return null;
    }
  }
  return normalizeProxyPrefix(apiRouteConfig.proxy);
}

/** 仅测试用：恢复默认配置（直连）。 */
export function resetApiRouteConfig(): void {
  apiRouteConfig = { route: DEFAULT_SYNC_ROUTE, proxy: DEFAULT_SYNC_PROXY };
}
