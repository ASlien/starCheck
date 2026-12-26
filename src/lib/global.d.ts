/**
 * Electron preload 暴露的 window.starcheck 桥类型（INTERFACE §7.1）。
 * 仅 platform.ts 使用；前端不得直接访问。
 */
export interface StarcheckHttpRequest {
  requestId: string;
  url: string;
  method: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string | null;
  timeoutMs?: number;
}

export interface StarcheckErrorPayload {
  code: string;
  message?: string;
  status?: number | null;
  retryAfterAt?: string | null;
}

export type StarcheckResult<T> = { ok: true; data: T } | { ok: false; error: StarcheckErrorPayload };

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
}

declare global {
  interface Window {
    starcheck?: StarcheckBridge;
  }
}
