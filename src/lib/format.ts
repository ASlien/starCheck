/**
 * 展示格式化（INTERFACE §6.7 / §11）：北京时间（Asia/Shanghai，UTC+8）与统一文案常量。
 * 纯函数，不读存储/网络；禁止依赖运行环境本地时区。
 */
import type { BaselineStatus, ChangeType, ReleaseStatus, TokenType, UserProfile } from './types';

export { APP_VERSION, APP_NAME } from './platform';
export {
  DEFAULT_LOCALE,
  SUPPORTED_LOCALES,
  categoryLabel,
  getLocale,
  setLocale,
  tLib,
  type LibI18nKey,
  type Locale,
} from './i18n';

export const SHANGHAI_TIME_ZONE = 'Asia/Shanghai';
export const NO_VALUE = '—'; // U+2014
export const NO_RELEASE_TEXT = '暂无 Release';

export const CHANGE_TYPE_LABELS: Record<ChangeType, string> = {
  stable: '正式版',
  prerelease: '测试版',
  none: '无 Release',
};

export const BASELINE_STATUS_LABELS: Record<BaselineStatus, string> = {
  equal: '已是最新',
  behind: '有新版本',
  ahead: '高于最新',
  incomparable: '无法比较',
  unset: '未设基线',
};

export const RELEASE_STATUS_TEXT: Record<ReleaseStatus, string> = {
  ok: '',
  none: '暂无 Release',
  error: '获取失败',
  pending: '同步中…',
};

export const AUTH_METHOD_LABELS: Record<TokenType, string> = {
  oauth: 'OAuth 设备码',
  pat: 'Personal Access Token',
};

/** 中国标准时间固定偏移（中国自 1991 年起无夏令时；与 Intl 'Asia/Shanghai' 等价）。 */
const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;

const pad2 = (n: number): string => (n < 10 ? `0${n}` : String(n));
const pad4 = (n: number): string => String(n).padStart(4, '0');

interface BeijingParts {
  year: string;
  month: string;
  day: string;
  hour: string;
  minute: string;
}

function toMs(value: string | number | null | undefined): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const s = value.trim();
  if (s === '') return null;
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? ms : null;
}

function beijingParts(ms: number): BeijingParts {
  const d = new Date(ms + BEIJING_OFFSET_MS);
  return {
    year: pad4(d.getUTCFullYear()),
    month: pad2(d.getUTCMonth() + 1),
    day: pad2(d.getUTCDate()),
    hour: pad2(d.getUTCHours()),
    minute: pad2(d.getUTCMinutes()),
  };
}

/** 北京时间 'YYYY-MM-DD HH:mm'；null/空/非法 → NO_VALUE；永不抛。 */
export function formatBeijingTime(iso: string | null | undefined): string {
  const ms = toMs(iso);
  if (ms === null) return NO_VALUE;
  try {
    const p = beijingParts(ms);
    return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
  } catch {
    return NO_VALUE;
  }
}

/** 北京时间 'YYYY-MM-DD'；非法 → NO_VALUE。 */
export function formatBeijingDate(iso: string | null | undefined): string {
  const ms = toMs(iso);
  if (ms === null) return NO_VALUE;
  try {
    const p = beijingParts(ms);
    return `${p.year}-${p.month}-${p.day}`;
  } catch {
    return NO_VALUE;
  }
}

/** 北京时间 'HH:mm'；非法 → NO_VALUE。 */
export function formatBeijingClock(iso: string | null | undefined): string {
  const ms = toMs(iso);
  if (ms === null) return NO_VALUE;
  try {
    const p = beijingParts(ms);
    return `${p.hour}:${p.minute}`;
  } catch {
    return NO_VALUE;
  }
}

/** 'YYYY-MM-DD HH:mm' 或 '—'，以 epoch 毫秒输入。 */
export function formatBeijingFromMs(ms: number | null | undefined): string {
  const v = toMs(ms);
  if (v === null) return NO_VALUE;
  try {
    const p = beijingParts(v);
    return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
  } catch {
    return NO_VALUE;
  }
}

/** 千分位整数：1280 → '1,280'；负数/NaN → '0'。 */
export function formatCount(n: number): string {
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) return '0';
  const v = Math.floor(n);
  return String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** 倒计时 mm:ss（秒数下限 0）：754 → '12:34'。 */
export function formatCountdown(totalSeconds: number): string {
  const secs =
    typeof totalSeconds === 'number' && Number.isFinite(totalSeconds) ? Math.max(0, Math.floor(totalSeconds)) : 0;
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${pad2(m)}:${pad2(s)}`;
}

/** 截断加省略号（总长 ≤ max，含省略号）。 */
export function truncate(text: string, max: number): string {
  const src = typeof text === 'string' ? text : '';
  if (typeof max !== 'number' || !Number.isFinite(max) || max <= 0) return '';
  const limit = Math.floor(max);
  if (src.length <= limit) return src;
  if (limit === 1) return '…';
  return `${src.slice(0, limit - 1)}…`;
}

/** 显示名：name 去空白非空优先，否则 login。 */
export function displayName(profile: Pick<UserProfile, 'name' | 'login'>): string {
  const name = typeof profile?.name === 'string' ? profile.name.trim() : '';
  if (name !== '') return name;
  return typeof profile?.login === 'string' ? profile.login : '';
}

/** 首字母头像占位：取 login 首字符大写。 */
export function avatarInitial(login: string): string {
  const s = typeof login === 'string' ? login.trim() : '';
  const ch = s.charAt(0);
  return ch === '' ? '?' : ch.toUpperCase();
}

/** 文案：'上次同步 12-24 08:15' / 无则 '尚未同步'（输入为 iso；展示为北京时间 'MM-DD HH:mm'）。 */
export function formatLastSyncLabel(iso: string | null | undefined, _nowIso?: string): string {
  const ms = toMs(iso);
  if (ms === null) return '尚未同步';
  try {
    const p = beijingParts(ms);
    return `上次同步 ${p.month}-${p.day} ${p.hour}:${p.minute}`;
  } catch {
    return '尚未同步';
  }
}
