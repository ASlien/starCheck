/**
 * Electron preload 暴露的 window.starcheck 桥类型（INTERFACE §7.1）。
 * 仅 platform.ts 使用；前端不得直接访问。
 */
import type { UpdateRoute } from './types';

export interface StarcheckHttpRequest {
  requestId: string;
  url: string;
  method: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string | null;
  timeoutMs?: number;
  /** v1.1.5 增量：同步加速代理 https 前缀（仅对 api.github.com 生效；省略 = 直连） */
  proxyPrefix?: string | null;
}

export interface StarcheckErrorPayload {
  code: string;
  message?: string;
  status?: number | null;
  retryAfterAt?: string | null;
}

export type StarcheckResult<T> = { ok: true; data: T } | { ok: false; error: StarcheckErrorPayload };

/** v1.5 增量：主进程更新能力（仅 Windows NSIS 安装版 canAutoUpdate=true）。 */
export interface StarcheckUpdateCapability {
  canAutoUpdate: boolean;
  portable: boolean;
  platform: string;
  version: string;
}

/** v1.5 增量：更新包下载进度推送（主进程 → 渲染进程）。 */
export interface StarcheckUpdateProgress {
  phase: 'downloading' | 'downloaded' | 'error' | 'cancelled';
  received: number;
  total: number;
  /** v1.1.4 增量：当前下载线路标签（'GitHub' 或加速代理 hostname）；未知/非法时省略 */
  route?: string;
  error?: string;
}

/** v1.5 增量：update-download 的入参（严格五字段，主进程二次校验）。 */
export interface StarcheckUpdateDownloadPayload {
  url: string;
  fileName: string;
  size: number;
  /** v1.1.4 增量：下载线路（auto / direct / proxy） */
  route: UpdateRoute;
  /** v1.1.4 增量：加速代理 https 前缀（route === 'direct' 时忽略，可为空串） */
  proxy: string;
}

export interface StarcheckBridge {
  isElectron: true;
  appInfo(): Promise<{ version: string; platform: string }>;
  openExternal(url: string): Promise<StarcheckResult<null>>;
  http(
    req: StarcheckHttpRequest,
  ): Promise<StarcheckResult<{ status: number; headers: Record<string, string>; body: string }>>;
  httpAbort(requestId: string): void;
  secureGet(key: string): Promise<StarcheckResult<string | null>>;
  secureSet(key: string, value: string): Promise<StarcheckResult<null>>;
  secureRemove(key: string): Promise<StarcheckResult<null>>;
  /** v1.4 增量：托盘状态查询（零参数） */
  trayGet(): Promise<StarcheckResult<{ available: boolean; enabled: boolean }>>;
  /** v1.4 增量：托盘开关（严格白名单，不接受 path/图标路径/菜单文案） */
  traySet(payload: { enabled: boolean; locale?: 'zh-CN' | 'en-US' }): Promise<StarcheckResult<{ enabled: boolean }>>;
  /** v1.4 增量：开机自启真实状态（零参数，以 OS 为准） */
  autoLaunchGet(): Promise<StarcheckResult<{ openAtLogin: boolean }>>;
  /** v1.4 增量：开机自启开关（path 恒取 process.execPath，不接受 renderer 传入 path/args） */
  autoLaunchSet(payload: { openAtLogin: boolean }): Promise<StarcheckResult<{ openAtLogin: boolean }>>;
  /** v1.5 增量：更新能力查询（零参数） */
  updateCapability(): Promise<StarcheckResult<StarcheckUpdateCapability>>;
  /** v1.5 增量：下载更新包到系统临时目录（url 必须 https + GitHub 下载域名白名单；fileName 仅 *.exe） */
  updateDownload(
    payload: StarcheckUpdateDownloadPayload,
  ): Promise<StarcheckResult<{ fileName: string; bytes: number }>>;
  /** v1.5 增量：静默启动已下载的安装包并退出应用（零参数，不接受路径） */
  updateInstall(): Promise<StarcheckResult<null>>;
  /** v1.5 增量：取消进行中的下载并清理 .part（零参数） */
  updateCancel(): Promise<StarcheckResult<null>>;
  /** v1.5 增量：订阅下载进度；返回取消订阅函数（非 Electron 环境为空函数） */
  onUpdateProgress(callback: (progress: StarcheckUpdateProgress) => void): () => void;
}

declare global {
  interface Window {
    starcheck?: StarcheckBridge;
  }
}
