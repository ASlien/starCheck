/**
 * lib 级双语引擎（v1.3 增量；零第三方依赖，后端所有）。
 * 契约：INTERFACE §6.7 / §4；仅显示层映射，不改动 CATEGORY_NAMES 等存储值。
 * 模块级 locale 状态同步、不抛异常；非法取值回退 DEFAULT_LOCALE。
 */
import type { AppErrorCode } from './errors';
import type { Locale } from './types';

export type { Locale } from './types';

export const SUPPORTED_LOCALES = ['zh-CN', 'en-US'] as const;
export const DEFAULT_LOCALE: Locale = 'zh-CN';

let currentLocale: Locale = DEFAULT_LOCALE;

/** 21 条错误默认文案（与 INTERFACE §4 默认文案表逐字一致）。 */
const zhErrors: Record<`errors.${AppErrorCode}`, string> = {
  'errors.NETWORK_ERROR': '网络连接失败，请检查网络后重试',
  'errors.TIMEOUT': '请求超时，请稍后重试',
  'errors.SERVER_ERROR': 'GitHub 服务暂时不可用，请稍后重试',
  'errors.UNAUTHORIZED': '登录凭据无效或已过期，请重新登录',
  'errors.FORBIDDEN': 'GitHub 拒绝了该请求（权限不足或访问受限）',
  'errors.NOT_FOUND': '请求的资源不存在',
  'errors.RATE_LIMITED': 'GitHub API 请求已达上限，请稍后重试',
  'errors.SECONDARY_RATE_LIMITED': '请求过于频繁，请稍后重试',
  'errors.VALIDATION_ERROR': '输入内容不合法',
  'errors.NO_CLIENT_ID': '尚未配置 OAuth Client ID',
  'errors.INVALID_CLIENT_ID': 'OAuth Client ID 无效，请检查后重试',
  'errors.DEVICE_FLOW_DISABLED': '该 OAuth App 未启用 Device Flow，请在 GitHub 应用设置中开启',
  'errors.AUTH_EXPIRED': '授权码已过期，请重新获取',
  'errors.AUTH_DENIED': '你拒绝了授权，未完成登录',
  'errors.CANCELLED': '操作已取消',
  'errors.UNSAFE_URL': '链接不在允许的外部域名白名单内，已阻止打开',
  'errors.STORAGE_ERROR': '本地存储读写失败',
  'errors.PLATFORM_ERROR': '平台能力不可用',
  'errors.SYNC_BUSY': '已有同步正在进行',
  'errors.INVALID_RESPONSE': 'GitHub 返回了无法识别的数据',
  'errors.UNKNOWN': '发生未知错误',
};

const enErrors: Record<`errors.${AppErrorCode}`, string> = {
  'errors.NETWORK_ERROR': 'Network connection failed. Check your connection and try again.',
  'errors.TIMEOUT': 'Request timed out. Please try again later.',
  'errors.SERVER_ERROR': 'GitHub is temporarily unavailable. Please try again later.',
  'errors.UNAUTHORIZED': 'Your sign-in credentials are invalid or expired. Please sign in again.',
  'errors.FORBIDDEN': 'GitHub rejected this request (insufficient permissions or restricted access).',
  'errors.NOT_FOUND': 'The requested resource does not exist.',
  'errors.RATE_LIMITED': 'GitHub API rate limit reached. Please try again later.',
  'errors.SECONDARY_RATE_LIMITED': 'Too many requests. Please try again later.',
  'errors.VALIDATION_ERROR': 'Invalid input.',
  'errors.NO_CLIENT_ID': 'OAuth Client ID is not configured.',
  'errors.INVALID_CLIENT_ID': 'Invalid OAuth Client ID. Check it and try again.',
  'errors.DEVICE_FLOW_DISABLED': 'Device Flow is not enabled for this OAuth App. Enable it in your GitHub app settings.',
  'errors.AUTH_EXPIRED': 'The authorization code has expired. Please request a new one.',
  'errors.AUTH_DENIED': 'You denied the authorization request. Sign-in was not completed.',
  'errors.CANCELLED': 'Operation cancelled.',
  'errors.UNSAFE_URL': 'This link is not in the allowed external domain allowlist and was blocked.',
  'errors.STORAGE_ERROR': 'Failed to read or write local storage.',
  'errors.PLATFORM_ERROR': 'Platform capability is unavailable.',
  'errors.SYNC_BUSY': 'A sync is already in progress.',
  'errors.INVALID_RESPONSE': 'GitHub returned unrecognized data.',
  'errors.UNKNOWN': 'An unknown error occurred.',
};

/** 中文词条表（唯一 key 源；编译期强制 errors.* 覆盖全部 AppErrorCode）。 */
export const zhCN = {
  ...zhErrors,

  'label.changeType.stable': '正式版',
  'label.changeType.prerelease': '测试版',
  'label.changeType.none': '无 Release',

  'label.baselineStatus.equal': '已是最新',
  'label.baselineStatus.behind': '有新版本',
  'label.baselineStatus.ahead': '高于最新',
  'label.baselineStatus.incomparable': '无法比较',
  'label.baselineStatus.unset': '未设基线',

  'common.appTitle': 'starCheck · 观星台',
  'common.noValue': '—',
  'common.noRelease': '暂无 Release',
  'common.releaseStatus.error': '获取失败',
  'common.releaseStatus.pending': '同步中…',
  'common.authMethod.oauth': 'OAuth 设备码',
  'common.authMethod.pat': 'Personal Access Token',
  'common.lastSync': '上次同步 {month}-{day} {hour}:{minute}',
  'common.neverSynced': '尚未同步',
  'common.auth.noClientIdInSettings': '尚未配置 OAuth Client ID，请先在设置中填写',
  'common.auth.userInfoFailed': '授权已通过但无法读取 GitHub 用户信息，请重试',
  'common.auth.invalidPatFormat': 'Token 格式不正确，请检查后重试',
  'common.auth.invalidPat': 'Token 无效或已过期，请重新生成',
  'common.meta.repoNotFound': '仓库不存在，请先同步',
  'common.meta.categoryOutOfRange': '分类不在预置范围内',
  'common.meta.invalidBaseline': '版本号只能包含字母、数字与 . _ - + /，且不超过 64 个字符',
  'common.meta.notesTooLong': '更新记录过长，无法保存',

  /* v1.5 增量：在线检查更新（lib 层错误文案，随 AppError.message 一起本地化） */
  'update.noRelease': '还没有可用的 Release 版本，稍后再试',
  'update.rateLimited': 'GitHub API 请求已达上限，请稍后重试',
  'update.forbidden': 'GitHub 拒绝了更新检查请求（可能受网络代理或访问频率限制）',
  'update.serverError': 'GitHub 服务暂时不可用，请稍后重试',
  'update.invalidResponse': '更新信息无法解析，请稍后重试',
  'update.httpError': '检查更新失败（HTTP {status}）',

  'category.learning': '学习与资源',
  'category.ai': 'AI 与应用',
  'category.mobile': '移动与跨端',
  'category.frontend': '前端与 UI',
  'category.backend': '后端与云原生',
  'category.data': '数据与算法',
  'category.devtools': '开发工具',
  'category.security': '安全与网络',
  'category.uncategorized': '未分类',
} as const;

export type LibI18nKey = keyof typeof zhCN;

/** 英文词条表：Record<LibI18nKey, string> 编译期强制 100% 对齐。 */
export const enUS: Record<LibI18nKey, string> = {
  ...enErrors,

  'label.changeType.stable': 'Stable',
  'label.changeType.prerelease': 'Prerelease',
  'label.changeType.none': 'No Release',

  'label.baselineStatus.equal': 'Up to date',
  'label.baselineStatus.behind': 'Update available',
  'label.baselineStatus.ahead': 'Ahead of latest',
  'label.baselineStatus.incomparable': 'Not comparable',
  'label.baselineStatus.unset': 'No baseline',

  'common.appTitle': 'starCheck · Star Observatory',
  'common.noValue': '—',
  'common.noRelease': 'No Release',
  'common.releaseStatus.error': 'Fetch failed',
  'common.releaseStatus.pending': 'Syncing…',
  'common.authMethod.oauth': 'OAuth Device Code',
  'common.authMethod.pat': 'Personal Access Token',
  'common.lastSync': 'Last sync {month}-{day} {hour}:{minute}',
  'common.neverSynced': 'Never synced',
  'common.auth.noClientIdInSettings': 'OAuth Client ID is not configured. Set it in Settings first.',
  'common.auth.userInfoFailed': 'Authorization succeeded, but GitHub user info could not be read. Please try again.',
  'common.auth.invalidPatFormat': 'Invalid token format. Check it and try again.',
  'common.auth.invalidPat': 'Token is invalid or expired. Please generate a new one.',
  'common.meta.repoNotFound': 'Repository not found. Sync first.',
  'common.meta.categoryOutOfRange': 'Category is not in the preset list.',
  'common.meta.invalidBaseline': 'Version may only contain letters, digits and . _ - + /, up to 64 characters.',
  'common.meta.notesTooLong': 'Release notes are too long to save.',

  /* v1.5 */
  'update.noRelease': 'No release is available yet. Please try again later.',
  'update.rateLimited': 'GitHub API rate limit reached. Please try again later.',
  'update.forbidden': 'GitHub rejected the update check (network proxy or access frequency limits may apply).',
  'update.serverError': 'GitHub is temporarily unavailable. Please try again later.',
  'update.invalidResponse': 'The update information could not be parsed. Please try again later.',
  'update.httpError': 'Update check failed (HTTP {status})',

  'category.learning': 'Learning & Resources',
  'category.ai': 'AI & Apps',
  'category.mobile': 'Mobile & Cross-Platform',
  'category.frontend': 'Frontend & UI',
  'category.backend': 'Backend & Cloud Native',
  'category.data': 'Data & Algorithms',
  'category.devtools': 'Dev Tools',
  'category.security': 'Security & Networking',
  'category.uncategorized': 'Uncategorized',
};

/** 9 个中文 CATEGORY_NAMES 存储值 → 词条 key（仅显示层映射）。 */
const CATEGORY_KEY: Readonly<Record<string, LibI18nKey>> = {
  学习与资源: 'category.learning',
  'AI 与应用': 'category.ai',
  移动与跨端: 'category.mobile',
  '前端与 UI': 'category.frontend',
  后端与云原生: 'category.backend',
  数据与算法: 'category.data',
  开发工具: 'category.devtools',
  安全与网络: 'category.security',
  未分类: 'category.uncategorized',
};

export function getLocale(): Locale {
  return currentLocale;
}

/** 同步设置模块级 locale；非法输入回退 DEFAULT_LOCALE，绝不抛。 */
export function setLocale(locale: Locale): void {
  try {
    currentLocale = (SUPPORTED_LOCALES as readonly string[]).includes(locale as string)
      ? (locale as Locale)
      : DEFAULT_LOCALE;
  } catch {
    currentLocale = DEFAULT_LOCALE;
  }
}

function interpolate(template: string, vars?: Record<string, string | number>): string {
  if (!vars || typeof vars !== 'object') return template;
  return template.replace(/\{([A-Za-z0-9_.-]+)\}/g, (match, name: string) => {
    if (!Object.prototype.hasOwnProperty.call(vars, name)) return match;
    const value = vars[name];
    if (value === undefined || value === null) return match;
    return String(value);
  });
}

function translate(key: string, locale: Locale, vars?: Record<string, string | number>): string {
  const target = locale === 'en-US' ? (enUS as Record<string, string>) : (zhCN as Record<string, string>);
  const fallback = zhCN as Record<string, string>;
  let template: string | undefined;
  if (Object.prototype.hasOwnProperty.call(target, key)) template = target[key];
  else if (Object.prototype.hasOwnProperty.call(fallback, key)) template = fallback[key];
  if (typeof template !== 'string') return key;
  return interpolate(template, vars);
}

/** 按当前 locale 取词条并插值 `{name}`；缺失回退 zh-CN 再回退 key，绝不抛。 */
export function tLib(key: LibI18nKey, vars?: Record<string, string | number>): string {
  try {
    return translate(String(key), currentLocale, vars);
  } catch {
    return typeof key === 'string' ? key : '';
  }
}

/** 显示层把 9 个中文 CATEGORY_NAMES 映射为当前/指定 locale 文案；未知值原样返回。 */
export function categoryLabel(canonical: string, locale?: Locale): string {
  try {
    if (typeof canonical !== 'string' || canonical === '') return canonical;
    const effective: Locale =
      locale === 'en-US' || locale === 'zh-CN'
        ? locale
        : (SUPPORTED_LOCALES as readonly string[]).includes(currentLocale)
          ? currentLocale
          : DEFAULT_LOCALE;
    if (effective === 'zh-CN') return canonical;
    const key = CATEGORY_KEY[canonical];
    if (!key) return canonical;
    return translate(key, effective);
  } catch {
    return typeof canonical === 'string' ? canonical : '';
  }
}
