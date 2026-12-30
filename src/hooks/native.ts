/**
 * Electron 原生能力（托盘 A + 开机自启 + v1.5 应用内自动更新）的 fail-safe 包装。
 * 独立模块避免 controller.ts ↔ hooks/index.ts 循环依赖；由 hooks/index.ts 统一对外导出。
 * 约定：非 Electron 平台返回 { ok:false, error } 或安全降级值，永不抛。
 */
import { appError, normalizeErrorCode, type Result } from '@/lib/errors';
import type { Locale } from '@/lib/format';
import type {
  StarcheckBridge,
  StarcheckUpdateCapability,
  StarcheckUpdateDownloadPayload,
  StarcheckUpdateProgress,
} from '@/lib/global';

export interface Capabilities {
  electron: boolean;
  tray: boolean;
  autoLaunch: boolean;
  /** v1.5 增量：Electron 桥是否提供应用内自动更新通道 */
  updater: boolean;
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
  if (!b) return { electron: false, tray: false, autoLaunch: false, updater: false };
  return {
    electron: true,
    tray: typeof b.trayGet === 'function' && typeof b.traySet === 'function',
    autoLaunch: typeof b.autoLaunchGet === 'function' && typeof b.autoLaunchSet === 'function',
    // 五个更新桥方法全部存在才视为可用（避免半套桥导致 UI 显示自动更新却无法取消/订阅进度）
    updater:
      typeof b.updateCapability === 'function' &&
      typeof b.updateDownload === 'function' &&
      typeof b.updateInstall === 'function' &&
      typeof b.updateCancel === 'function' &&
      typeof b.onUpdateProgress === 'function',
  };
})();

async function callBridge<T>(
  fn: (b: StarcheckBridge) => Promise<{ ok: true; data: T } | { ok: false; error: { code: string; message?: string } }> | undefined,
): Promise<Result<T>> {
  const b = getBridge();
  if (!b) return { ok: false, error: appError('PLATFORM_ERROR', { message: '当前平台不支持该原生能力' }) };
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

/* ------------------------------------------------------------------ *
 * v1.5 增量：应用内自动更新（仅 Electron Windows NSIS 安装版）
 * ------------------------------------------------------------------ */

/** 查询主进程更新能力（canAutoUpdate / portable / platform / version）；非 Electron → PLATFORM_ERROR。 */
export function getUpdateCapability(): Promise<Result<StarcheckUpdateCapability>> {
  return callBridge((b) => (typeof b.updateCapability === 'function' ? b.updateCapability() : undefined));
}

/** 下载更新包到系统临时目录（url / fileName / size / route / proxy 由主进程再次严格校验）。 */
export function downloadUpdate(
  payload: StarcheckUpdateDownloadPayload,
): Promise<Result<{ fileName: string; bytes: number }>> {
  return callBridge((b) => {
    if (typeof b.updateDownload !== 'function') return undefined;
    return b.updateDownload({
      url: payload.url,
      fileName: payload.fileName,
      size: payload.size,
      route: payload.route,
      proxy: payload.proxy,
    });
  });
}

/** 静默启动已下载的安装包并退出应用（零参数）。 */
export function installUpdate(): Promise<Result<null>> {
  return callBridge((b) => (typeof b.updateInstall === 'function' ? b.updateInstall() : undefined));
}

/** 取消进行中的更新包下载并清理临时文件（零参数）。 */
export function cancelUpdateDownload(): Promise<Result<null>> {
  return callBridge((b) => (typeof b.updateCancel === 'function' ? b.updateCancel() : undefined));
}

/** 订阅更新包下载进度；返回取消订阅函数（非 Electron 环境为空函数，永不抛）。 */
export function onUpdateProgress(callback: (progress: StarcheckUpdateProgress) => void): () => void {
  const noop = (): void => {
    /* no-op */
  };
  const b = getBridge();
  if (!b || typeof b.onUpdateProgress !== 'function' || typeof callback !== 'function') return noop;
  try {
    const unsubscribe = b.onUpdateProgress((progress) => {
      try {
        callback(progress);
      } catch {
        /* 单个回调异常不影响进度推送 */
      }
    });
    return typeof unsubscribe === 'function' ? unsubscribe : noop;
  } catch {
    return noop;
  }
}
