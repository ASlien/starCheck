import { t } from '@/hooks';
import { formatBeijingClock } from '@/lib/format';

export function isFutureIso(iso: string | null | undefined, nowMs: number = Date.now()): boolean {
  if (!iso) return false;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) && ms > nowMs;
}

export function isRateLimitCode(code: string | null | undefined): boolean {
  return code === 'RATE_LIMITED' || code === 'SECONDARY_RATE_LIMITED';
}

/**
 * 限流横幅文案（PRD §5.4 / §7）：
 * 主限额「GitHub API 请求已达上限，将于北京时间 HH:mm 后恢复，可稍后重试」；
 * 次级限额「请求过于频繁，请稍后重试（北京时间 HH:mm 后恢复）」。
 */
export function rateLimitMessage(
  code: string | null | undefined,
  untilIso: string | null | undefined,
  partial: boolean = false,
): string {
  const clock = untilIso ? formatBeijingClock(untilIso) : null;
  const saved = partial ? t('console.rateLimitSaved') : '';
  if (code === 'SECONDARY_RATE_LIMITED') {
    return clock
      ? t('console.rateLimitSecondary', { clock }) + saved
      : t('console.rateLimitSecondaryNoClock') + saved;
  }
  return clock
    ? t('console.rateLimitPrimary', { clock }) + saved
    : t('console.rateLimitPrimaryNoClock') + saved;
}
