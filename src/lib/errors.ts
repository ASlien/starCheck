/**
 * 错误模型（INTERFACE §4）。
 * 注意：本文件不得 import `./types`（避免循环），`types.ts` 只以 `import type` 引用这里的 `AppErrorCode`。
 * v1.3：默认文案改由 `./i18n` 的 `tLib` 提供；`i18n` 仅以 `import type` 引用本文件，无运行时环。
 */
import { tLib } from './i18n';

export type AppErrorCode =
  | 'NETWORK_ERROR' // transport 失败（离线/DNS/连接中断）
  | 'TIMEOUT' // 单次请求超过 30s 未完成
  | 'SERVER_ERROR' // HTTP 5xx
  | 'UNAUTHORIZED' // HTTP 401：凭据无效/过期/撤销
  | 'FORBIDDEN' // HTTP 403 且非限流
  | 'NOT_FOUND' // HTTP 404
  | 'RATE_LIMITED' // 主限额：403/429 且 x-ratelimit-remaining: 0
  | 'SECONDARY_RATE_LIMITED' // 次级限额：403/429 且带 retry-after
  | 'VALIDATION_ERROR' // 本地输入校验失败 / HTTP 422
  | 'NO_CLIENT_ID' // 未配置 OAuth Client ID
  | 'INVALID_CLIENT_ID' // device/code 返回错误 client id
  | 'DEVICE_FLOW_DISABLED' // error=device_flow_disabled
  | 'AUTH_EXPIRED' // error=expired_token（授权码过期）
  | 'AUTH_DENIED' // error=access_denied（用户拒绝）
  | 'CANCELLED' // 调用方 abort / 用户取消
  | 'UNSAFE_URL' // 外链不在白名单
  | 'STORAGE_ERROR' // 本地存储写失败
  | 'PLATFORM_ERROR' // 原生桥不可用/返回异常
  | 'SYNC_BUSY' // 并发 runSync
  | 'INVALID_RESPONSE' // 响应不是预期 JSON 形状
  | 'UNKNOWN';

export interface AppError {
  code: AppErrorCode;
  message: string;
  status: number | null;
  retryAfterAt: string | null;
}

export type Result<T> = { ok: true; data: T } | { ok: false; error: AppError };

export const ok = <T>(data: T): Result<T> => ({ ok: true, data });

export const err = <T = never>(error: AppError): Result<T> => ({ ok: false, error });

const ALL_CODES: readonly AppErrorCode[] = [
  'NETWORK_ERROR',
  'TIMEOUT',
  'SERVER_ERROR',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'NOT_FOUND',
  'RATE_LIMITED',
  'SECONDARY_RATE_LIMITED',
  'VALIDATION_ERROR',
  'NO_CLIENT_ID',
  'INVALID_CLIENT_ID',
  'DEVICE_FLOW_DISABLED',
  'AUTH_EXPIRED',
  'AUTH_DENIED',
  'CANCELLED',
  'UNSAFE_URL',
  'STORAGE_ERROR',
  'PLATFORM_ERROR',
  'SYNC_BUSY',
  'INVALID_RESPONSE',
  'UNKNOWN',
];

export function defaultErrorMessage(code: AppErrorCode): string {
  return tLib(`errors.${code}`);
}

export function appError(
  code: AppErrorCode,
  extra?: { message?: string; status?: number | null; retryAfterAt?: string | null },
): AppError {
  const message =
    typeof extra?.message === 'string' && extra.message !== '' ? extra.message : defaultErrorMessage(code);
  return {
    code,
    message,
    status: typeof extra?.status === 'number' ? extra.status : null,
    retryAfterAt: typeof extra?.retryAfterAt === 'string' && extra.retryAfterAt !== '' ? extra.retryAfterAt : null,
  };
}

const FATAL_SYNC_ERRORS: readonly AppErrorCode[] = ['UNAUTHORIZED', 'RATE_LIMITED', 'SECONDARY_RATE_LIMITED'];

/** 判断是否应中止本次同步并引导重新登录/等待的致命错误。 */
export function isFatalSyncError(code: AppErrorCode): boolean {
  return FATAL_SYNC_ERRORS.includes(code);
}

/** 是否是限流类错误（主限额 / 次级限额）。 */
export function isRateLimitError(code: AppErrorCode): boolean {
  return code === 'RATE_LIMITED' || code === 'SECONDARY_RATE_LIMITED';
}

/** 把原生桥/未知来源的字符串错误码收敛为合法的 `AppErrorCode`（未知 → fallback）。 */
export function normalizeErrorCode(raw: unknown, fallback: AppErrorCode = 'UNKNOWN'): AppErrorCode {
  return typeof raw === 'string' && (ALL_CODES as readonly string[]).includes(raw) ? (raw as AppErrorCode) : fallback;
}
