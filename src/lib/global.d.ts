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
}

declare global {
  interface Window {
    starcheck?: StarcheckBridge;
  }
}
