/**
 * v1.4 增量：Electron 原生能力（托盘 A + 开机自启）的 fail-safe 包装。
 * 独立模块避免 controller.ts ↔ hooks/index.ts 循环依赖；由 hooks/index.ts 统一对外导出。
 * 约定：非 Electron 平台返回 { ok:false, error } 或安全降级值，永不抛。
 */
import { appError, normalizeErrorCode, type Result } from '@/lib/errors';
import type { Locale } from '@/lib/format';
import type { StarcheckBridge } from '@/lib/global';

export interface Capabilities {
  electron: boolean;
  tray: boolean;
  autoLaunch: boolean;
}

function getBridge(): StarcheckBridge | null {
  try {
    const b = typeof window !== 'undefined' ? window.starcheck : undefined;
    return b && b.isElectron === true ? b : null;
  } catch {
    return null;
  }
}

export const capabilities: Capabilities = (() => {
  const b = getBridge();
  if (!b) return { electron: false, tray: false, autoLaunch: false };
  return {
    electron: true,
    tray: typeof b.trayGet === 'function' && typeof b.traySet === 'function',
    autoLaunch: typeof b.autoLaunchGet === 'function' && typeof b.autoLaunchSet === 'function',
  };
})();

async function callBridge<T>(
  fn: (b: StarcheckBridge) => Promise<{ ok: true; data: T } | { ok: false; error: { code: string; message?: string } }> | undefined,
): Promise<Result<T>> {
  const b = getBridge();
  if (!b) return { ok: false, error: appError('PLATFORM_ERROR', { message: '当前平台不支持原生托盘/开机自启' }) };
  try {
    const res = await fn(b);
    if (!res || typeof res.ok !== 'boolean') return { ok: false, error: appError('PLATFORM_ERROR') };
    if (!res.ok) {
      const code = normalizeErrorCode(res.error && res.error.code, 'PLATFORM_ERROR');
      const message = res.error && typeof res.error.message === 'string' ? res.error.message : undefined;
      return { ok: false, error: appError(code, message ? { message } : undefined) };
    }
    return { ok: true, data: res.data };
  } catch {
    return { ok: false, error: appError('PLATFORM_ERROR') };
  }
}

export function getTrayState(): Promise<Result<{ available: boolean; enabled: boolean }>> {
  return callBridge((b) => (typeof b.trayGet === 'function' ? b.trayGet() : undefined));
}

export function setTrayEnabled(enabled: boolean, locale?: Locale): Promise<Result<{ enabled: boolean }>> {
  return callBridge((b) =>
    typeof b.traySet === 'function' ? b.traySet(locale ? { enabled, locale } : { enabled }) : undefined,
  );
}

export function getAutoLaunch(): Promise<Result<{ openAtLogin: boolean }>> {
  return callBridge((b) => (typeof b.autoLaunchGet === 'function' ? b.autoLaunchGet() : undefined));
}

export function setAutoLaunch(openAtLogin: boolean): Promise<Result<{ openAtLogin: boolean }>> {
  return callBridge((b) => (typeof b.autoLaunchSet === 'function' ? b.autoLaunchSet({ openAtLogin }) : undefined));
}
