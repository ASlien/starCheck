/**
 * 错误模型（INTERFACE §4）。
 * 注意：本文件不得 import `./types`（避免循环），`types.ts` 只以 `import type` 引用这里的 `AppErrorCode`。
 */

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

const DEFAULT_MESSAGES: Record<AppErrorCode, string> = {
  NETWORK_ERROR: '网络连接失败，请检查网络后重试',
  TIMEOUT: '请求超时，请稍后重试',
  SERVER_ERROR: 'GitHub 服务暂时不可用，请稍后重试',
  UNAUTHORIZED: '登录凭据无效或已过期，请重新登录',
  FORBIDDEN: 'GitHub 拒绝了该请求（权限不足或访问受限）',
  NOT_FOUND: '请求的资源不存在',
  RATE_LIMITED: 'GitHub API 请求已达上限，请稍后重试',
  SECONDARY_RATE_LIMITED: '请求过于频繁，请稍后重试',
  VALIDATION_ERROR: '输入内容不合法',
  NO_CLIENT_ID: '尚未配置 OAuth Client ID',
  INVALID_CLIENT_ID: 'OAuth Client ID 无效，请检查后重试',
  DEVICE_FLOW_DISABLED: '该 OAuth App 未启用 Device Flow，请在 GitHub 应用设置中开启',
  AUTH_EXPIRED: '授权码已过期，请重新获取',
  AUTH_DENIED: '你拒绝了授权，未完成登录',
  CANCELLED: '操作已取消',
  UNSAFE_URL: '链接不在允许的外部域名白名单内，已阻止打开',
  STORAGE_ERROR: '本地存储读写失败',
  PLATFORM_ERROR: '平台能力不可用',
  SYNC_BUSY: '已有同步正在进行',
  INVALID_RESPONSE: 'GitHub 返回了无法识别的数据',
  UNKNOWN: '发生未知错误',
};

export function defaultErrorMessage(code: AppErrorCode): string {
  return DEFAULT_MESSAGES[code] ?? DEFAULT_MESSAGES.UNKNOWN;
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

const ALL_CODES: readonly AppErrorCode[] = Object.keys(DEFAULT_MESSAGES) as AppErrorCode[];

/** 把原生桥/未知来源的字符串错误码收敛为合法的 `AppErrorCode`（未知 → fallback）。 */
export function normalizeErrorCode(raw: unknown, fallback: AppErrorCode = 'UNKNOWN'): AppErrorCode {
  return typeof raw === 'string' && (ALL_CODES as readonly string[]).includes(raw) ? (raw as AppErrorCode) : fallback;
}
