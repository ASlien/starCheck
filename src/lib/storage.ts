/**
 * 本地持久化（INTERFACE §6.2 / §9）。
 * 约定：localStorage 只允许在 platform.ts 内部访问；本模块通过 KVAdapter 读写；读函数永不 reject。
 */
import { appError, err, normalizeErrorCode, ok, type AppErrorCode, type Result } from './errors';
import { getPlatform } from './platform';
import {
  DEFAULT_UPDATE_PROXY,
  DEFAULT_UPDATE_ROUTE,
  UPDATE_ROUTE_OPTIONS,
  normalizeProxyPrefix,
} from './update-route';
import {
  DEFAULT_SYNC_PROXY,
  DEFAULT_SYNC_ROUTE,
  SYNC_ROUTE_OPTIONS,
} from './sync-route';
import {
  SYNC_INTERVAL_OPTIONS,
  type AppSettings,
  type AuthSession,
  type ExitBehavior,
  type IsoDateTime,
  type KVAdapter,
  type Locale,
  type ReleaseInfo,
  type ReleaseSnapshot,
  type RepoMeta,
  type StarredRepo,
  type SyncRoute,
  type SyncSummary,
  type ThemePreference,
  type UpdateRoute,
  type UpdateState,
  type UserProfile,
} from './types';

export const STORAGE_KEYS = {
  settings: 'sc.v1.settings',
  session: 'sc.v1.session', // 安全存储
  profile: 'sc.v1.profile',
  repos: 'sc.v1.repos',
  releases: 'sc.v1.releases',
  meta: 'sc.v1.meta',
  sync: 'sc.v1.sync',
  update: 'sc.v1.update', // v1.5 增量：应用更新检查状态（设备级，不随退出登录清除）
} as const;

/** schemaVersion 非 1 时，原始字符串备份键（仅内部使用，不参与常规读写）。 */
const SETTINGS_BACKUP_KEY = 'sc.v1.settings.bak';

export const DEFAULT_SETTINGS: Readonly<AppSettings> = Object.freeze({
  schemaVersion: 1,
  includePrerelease: true,
  autoSync: true,
  syncIntervalMinutes: 60,
  theme: 'dark',
  locale: 'zh-CN',
  exitBehavior: 'quit',
  autoLaunch: false,
  autoCheckUpdates: true,
  updateRoute: DEFAULT_UPDATE_ROUTE,
  updateProxy: DEFAULT_UPDATE_PROXY,
  syncRoute: DEFAULT_SYNC_ROUTE,
  syncProxy: DEFAULT_SYNC_PROXY,
  clientId: '',
});

/** 更新检查状态的默认值（从未检查 / 未关闭任何版本）。 */
export const DEFAULT_UPDATE_STATE: Readonly<UpdateState> = Object.freeze({
  lastCheckAt: null,
  latestVersion: null,
  dismissedVersion: null,
});

const THEME_OPTIONS: readonly ThemePreference[] = ['dark', 'light', 'system', 'nebula', 'aurora', 'solar'];
const LOCALE_OPTIONS: readonly Locale[] = ['zh-CN', 'en-US'];
const EXIT_BEHAVIOR_OPTIONS: readonly ExitBehavior[] = ['quit', 'tray'];

function warn(context: string, detail?: string): void {
  try {
    console.warn(`[starCheck][storage] ${context}${detail ? `: ${detail}` : ''}`);
  } catch {
    /* ignore */
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function plainKV(): KVAdapter {
  return getPlatform().getPlainStorage();
}

function secureKV(): KVAdapter {
  return getPlatform().getSecureStorage();
}

/* ------------------------------------------------------------------ *
 * settings
 * ------------------------------------------------------------------ */

export function sanitizeSettings(raw: unknown): AppSettings {
  const base = { ...DEFAULT_SETTINGS };
  if (!isRecord(raw)) return base;
  const r = raw;
  const intervals = SYNC_INTERVAL_OPTIONS as readonly number[];
  const interval =
    typeof r.syncIntervalMinutes === 'number' && intervals.includes(r.syncIntervalMinutes)
      ? (r.syncIntervalMinutes as AppSettings['syncIntervalMinutes'])
      : base.syncIntervalMinutes;
  const theme = THEME_OPTIONS.includes(r.theme as ThemePreference) ? (r.theme as ThemePreference) : 'dark';
  const locale = LOCALE_OPTIONS.includes(r.locale as Locale) ? (r.locale as Locale) : 'zh-CN';
  const exitBehavior = EXIT_BEHAVIOR_OPTIONS.includes(r.exitBehavior as ExitBehavior)
    ? (r.exitBehavior as ExitBehavior)
    : 'quit';
  const autoLaunch = typeof r.autoLaunch === 'boolean' ? r.autoLaunch : false;
  // v1.5：旧数据缺 autoCheckUpdates 自动回退默认 true（不升 schemaVersion）
  const autoCheckUpdates = typeof r.autoCheckUpdates === 'boolean' ? r.autoCheckUpdates : true;
  // v1.1.4：下载线路三态白名单与加速代理前缀归一化，非法回退默认（旧数据缺字段同样回退，不升 schemaVersion）
  const updateRoute = UPDATE_ROUTE_OPTIONS.includes(r.updateRoute as UpdateRoute)
    ? (r.updateRoute as UpdateRoute)
    : DEFAULT_UPDATE_ROUTE;
  const updateProxy = normalizeProxyPrefix(r.updateProxy) ?? DEFAULT_UPDATE_PROXY;
  // v1.1.5：同步线路两态白名单（默认直连）与同步加速代理前缀归一化；旧数据缺字段回退默认，不升 schemaVersion
  const syncRoute = SYNC_ROUTE_OPTIONS.includes(r.syncRoute as SyncRoute)
    ? (r.syncRoute as SyncRoute)
    : DEFAULT_SYNC_ROUTE;
  const syncProxy = normalizeProxyPrefix(r.syncProxy) ?? DEFAULT_SYNC_PROXY;
  return {
    schemaVersion: 1,
    includePrerelease: typeof r.includePrerelease === 'boolean' ? r.includePrerelease : base.includePrerelease,
    autoSync: typeof r.autoSync === 'boolean' ? r.autoSync : base.autoSync,
    syncIntervalMinutes: interval,
    theme,
    locale,
    exitBehavior,
    autoLaunch,
    autoCheckUpdates,
    updateRoute,
    updateProxy,
    syncRoute,
    syncProxy,
    clientId: typeof r.clientId === 'string' ? r.clientId.trim() : '',
  };
}

export async function loadSettings(): Promise<AppSettings> {
  try {
    const raw = await plainKV().get(STORAGE_KEYS.settings);
    if (typeof raw !== 'string' || raw === '') return { ...DEFAULT_SETTINGS };
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      warn('loadSettings', 'JSON 解析失败，回退默认设置');
      return { ...DEFAULT_SETTINGS };
    }
    if (!isRecord(parsed)) return { ...DEFAULT_SETTINGS };
    if (parsed.schemaVersion !== 1) {
      // 迁移预留：非 1 时回退默认值并备份原值
      try {
        await plainKV().set(SETTINGS_BACKUP_KEY, raw);
      } catch {
        warn('loadSettings', '备份 settings 失败');
      }
      return { ...DEFAULT_SETTINGS };
    }
    return sanitizeSettings(parsed);
  } catch {
    warn('loadSettings', '读取失败，回退默认设置');
    return { ...DEFAULT_SETTINGS };
  }
}

export async function saveSettings(next: AppSettings): Promise<Result<void>> {
  try {
    await plainKV().set(STORAGE_KEYS.settings, JSON.stringify(sanitizeSettings(next)));
    return ok<void>(undefined);
  } catch {
    warn('saveSettings', 'STORAGE_ERROR');
    return err(appError('STORAGE_ERROR'));
  }
}

/* ------------------------------------------------------------------ *
 * session（安全存储）
 * ------------------------------------------------------------------ */

export async function loadSession(): Promise<AuthSession | null> {
  try {
    const raw = await secureKV().get(STORAGE_KEYS.session);
    if (typeof raw !== 'string' || raw === '') return null;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      warn('loadSession', 'JSON 解析失败');
      return null;
    }
    if (!isRecord(parsed)) return null;
    const token = parsed.token;
    const userId = parsed.githubUserId;
    if (typeof token !== 'string' || token === '') return null;
    if (typeof userId !== 'number' || !Number.isFinite(userId)) return null;
    if (parsed.tokenType !== 'oauth' && parsed.tokenType !== 'pat') return null;
    const login = typeof parsed.login === 'string' ? parsed.login : '';
    if (login === '') return null;
    const obtainedAt: IsoDateTime =
      typeof parsed.obtainedAt === 'string' && parsed.obtainedAt !== '' ? parsed.obtainedAt : new Date().toISOString();
    const scope = typeof parsed.scope === 'string' ? parsed.scope : null;
    return { token, tokenType: parsed.tokenType, scope, obtainedAt, login, githubUserId: userId };
  } catch {
    warn('loadSession', '读取失败');
    return null;
  }
}

export async function saveSession(session: AuthSession | null): Promise<Result<void>> {
  try {
    if (session === null) {
      await secureKV().remove(STORAGE_KEYS.session);
      return ok<void>(undefined);
    }
    await secureKV().set(STORAGE_KEYS.session, JSON.stringify(session));
    return ok<void>(undefined);
  } catch {
    warn('saveSession', 'STORAGE_ERROR');
    return err(appError('STORAGE_ERROR'));
  }
}

/* ------------------------------------------------------------------ *
 * profile
 * ------------------------------------------------------------------ */

export async function loadProfile(): Promise<UserProfile | null> {
  try {
    const raw = await plainKV().get(STORAGE_KEYS.profile);
    if (typeof raw !== 'string' || raw === '') return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return null;
    if (typeof parsed.login !== 'string' || parsed.login === '') return null;
    if (typeof parsed.githubUserId !== 'number' || !Number.isFinite(parsed.githubUserId)) return null;
    return {
      login: parsed.login,
      githubUserId: parsed.githubUserId,
      name: typeof parsed.name === 'string' ? parsed.name : null,
      avatarUrl: typeof parsed.avatarUrl === 'string' ? parsed.avatarUrl : '',
      htmlUrl: typeof parsed.htmlUrl === 'string' ? parsed.htmlUrl : '',
    };
  } catch {
    warn('loadProfile', '读取失败');
    return null;
  }
}

export async function saveProfile(profile: UserProfile | null): Promise<Result<void>> {
  try {
    if (profile === null) {
      await plainKV().remove(STORAGE_KEYS.profile);
      return ok<void>(undefined);
    }
    await plainKV().set(STORAGE_KEYS.profile, JSON.stringify(profile));
    return ok<void>(undefined);
  } catch {
    warn('saveProfile', 'STORAGE_ERROR');
    return err(appError('STORAGE_ERROR'));
  }
}

/* ------------------------------------------------------------------ *
 * repos
 * ------------------------------------------------------------------ */

function reviveRepo(v: unknown): StarredRepo | null {
  if (!isRecord(v)) return null;
  if (typeof v.repoId !== 'number' || !Number.isFinite(v.repoId)) return null;
  if (typeof v.fullName !== 'string' || v.fullName === '') return null;
  const fullName = v.fullName;
  const [ownerFromFullName, nameFromFullName] = fullName.split('/');
  return {
    repoId: v.repoId,
    fullName,
    owner: typeof v.owner === 'string' ? v.owner : (ownerFromFullName ?? ''),
    name: typeof v.name === 'string' ? v.name : (nameFromFullName ?? fullName),
    description: typeof v.description === 'string' ? v.description : null,
    htmlUrl: typeof v.htmlUrl === 'string' ? v.htmlUrl : `https://github.com/${fullName}`,
    language: typeof v.language === 'string' ? v.language : null,
    topics: Array.isArray(v.topics) ? v.topics.filter((t): t is string => typeof t === 'string') : [],
    stargazersCount: typeof v.stargazersCount === 'number' && Number.isFinite(v.stargazersCount) ? v.stargazersCount : 0,
    archived: v.archived === true,
    fork: v.fork === true,
    isPrivate: v.isPrivate === true,
    defaultBranch: typeof v.defaultBranch === 'string' ? v.defaultBranch : '',
    pushedAt: typeof v.pushedAt === 'string' ? v.pushedAt : null,
    starredAt: typeof v.starredAt === 'string' ? v.starredAt : null,
  };
}

export async function loadRepos(): Promise<StarredRepo[]> {
  try {
    const raw = await plainKV().get(STORAGE_KEYS.repos);
    if (typeof raw !== 'string' || raw === '') return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: StarredRepo[] = [];
    for (const item of parsed) {
      const repo = reviveRepo(item);
      if (repo) out.push(repo);
    }
    return out;
  } catch {
    warn('loadRepos', '读取失败');
    return [];
  }
}

export async function saveRepos(repos: StarredRepo[]): Promise<Result<void>> {
  try {
    await plainKV().set(STORAGE_KEYS.repos, JSON.stringify(Array.isArray(repos) ? repos : []));
    return ok<void>(undefined);
  } catch {
    warn('saveRepos', 'STORAGE_ERROR');
    return err(appError('STORAGE_ERROR'));
  }
}

/* ------------------------------------------------------------------ *
 * releases
 * ------------------------------------------------------------------ */

function reviveSnapshot(v: unknown): ReleaseSnapshot | null {
  if (!isRecord(v)) return null;
  if (typeof v.releaseId !== 'number' || !Number.isFinite(v.releaseId)) return null;
  if (typeof v.tagName !== 'string' || v.tagName === '') return null;
  if (typeof v.htmlUrl !== 'string' || v.htmlUrl === '') return null;
  const createdAt = typeof v.createdAt === 'string' ? v.createdAt : '';
  const publishedAt = typeof v.publishedAt === 'string' && v.publishedAt !== '' ? v.publishedAt : createdAt;
  if (publishedAt === '') return null;
  return {
    releaseId: v.releaseId,
    tagName: v.tagName,
    title: typeof v.title === 'string' && v.title !== '' ? v.title : null,
    htmlUrl: v.htmlUrl,
    publishedAt,
    createdAt: createdAt === '' ? publishedAt : createdAt,
    prerelease: v.prerelease === true,
    ...(typeof v.body === 'string' ? { body: v.body } : {}),
  };
}

function reviveReleaseInfo(v: unknown): ReleaseInfo | null {
  if (!isRecord(v)) return null;
  const status = v.status;
  if (status !== 'ok' && status !== 'none' && status !== 'error' && status !== 'pending') return null;
  const errorCode: AppErrorCode | null =
    typeof v.errorCode === 'string' ? normalizeErrorCode(v.errorCode, 'UNKNOWN') : null;
  return {
    status,
    latest: reviveSnapshot(v.latest),
    latestStable: reviveSnapshot(v.latestStable),
    latestPrerelease: reviveSnapshot(v.latestPrerelease),
    fetchedAt: typeof v.fetchedAt === 'string' ? v.fetchedAt : null,
    includePrerelease: typeof v.includePrerelease === 'boolean' ? v.includePrerelease : true,
    basedOnPushedAt: typeof v.basedOnPushedAt === 'string' ? v.basedOnPushedAt : null,
    errorCode,
    history: Array.isArray(v.history)
      ? v.history.map(reviveSnapshot).filter((s): s is ReleaseSnapshot => s !== null)
      : undefined,
  };
}

export async function loadReleases(): Promise<Record<string, ReleaseInfo>> {
  try {
    const raw = await plainKV().get(STORAGE_KEYS.releases);
    if (typeof raw !== 'string' || raw === '') return {};
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return {};
    const out: Record<string, ReleaseInfo> = {};
    for (const key of Object.keys(parsed)) {
      const info = reviveReleaseInfo(parsed[key]);
      if (info) out[key] = info;
    }
    return out;
  } catch {
    warn('loadReleases', '读取失败');
    return {};
  }
}

export async function saveReleases(map: Record<string, ReleaseInfo>): Promise<Result<void>> {
  try {
    await plainKV().set(STORAGE_KEYS.releases, JSON.stringify(isRecord(map) ? map : {}));
    return ok<void>(undefined);
  } catch {
    warn('saveReleases', 'STORAGE_ERROR');
    return err(appError('STORAGE_ERROR'));
  }
}

/* ------------------------------------------------------------------ *
 * meta
 * ------------------------------------------------------------------ */

function reviveMeta(v: unknown): RepoMeta | null {
  if (!isRecord(v)) return null;
  if (typeof v.repoId !== 'number' || !Number.isFinite(v.repoId)) return null;
  if (typeof v.category !== 'string' || v.category === '') return null;
  const categorySource = v.categorySource === 'manual' ? 'manual' : 'auto';
  const baselineSource: RepoMeta['baselineSource'] =
    v.baselineSource === 'init' || v.baselineSource === 'manual' || v.baselineSource === 'unset'
      ? v.baselineSource
      : 'unset';
  return {
    repoId: v.repoId,
    category: v.category,
    categorySource,
    baselineVersion: typeof v.baselineVersion === 'string' && v.baselineVersion !== '' ? v.baselineVersion : null,
    baselineSource,
    baselineInitialized: v.baselineInitialized === true,
    ...(typeof v.baselineNotes === 'string' ? { baselineNotes: v.baselineNotes } : {}),
    updatedAt: typeof v.updatedAt === 'string' ? v.updatedAt : '',
  };
}

export async function loadMetaMap(): Promise<Record<string, RepoMeta>> {
  try {
    const raw = await plainKV().get(STORAGE_KEYS.meta);
    if (typeof raw !== 'string' || raw === '') return {};
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return {};
    const out: Record<string, RepoMeta> = {};
    for (const key of Object.keys(parsed)) {
      const meta = reviveMeta(parsed[key]);
      if (meta) out[key] = meta;
    }
    return out;
  } catch {
    warn('loadMetaMap', '读取失败');
    return {};
  }
}

export async function saveMetaMap(map: Record<string, RepoMeta>): Promise<Result<void>> {
  try {
    await plainKV().set(STORAGE_KEYS.meta, JSON.stringify(isRecord(map) ? map : {}));
    return ok<void>(undefined);
  } catch {
    warn('saveMetaMap', 'STORAGE_ERROR');
    return err(appError('STORAGE_ERROR'));
  }
}

/* ------------------------------------------------------------------ *
 * sync summary
 * ------------------------------------------------------------------ */

const EMPTY_SUMMARY: SyncSummary = { lastSuccessAt: null, lastAttemptAt: null, lastPhase: null };

export async function loadSyncSummary(): Promise<SyncSummary> {
  try {
    const raw = await plainKV().get(STORAGE_KEYS.sync);
    if (typeof raw !== 'string' || raw === '') return { ...EMPTY_SUMMARY };
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return { ...EMPTY_SUMMARY };
    const phase = parsed.lastPhase;
    return {
      lastSuccessAt: typeof parsed.lastSuccessAt === 'string' ? parsed.lastSuccessAt : null,
      lastAttemptAt: typeof parsed.lastAttemptAt === 'string' ? parsed.lastAttemptAt : null,
      lastPhase: phase === 'success' || phase === 'partial' || phase === 'error' || phase === 'cancelled' ? phase : null,
    };
  } catch {
    warn('loadSyncSummary', '读取失败');
    return { ...EMPTY_SUMMARY };
  }
}

export async function saveSyncSummary(s: SyncSummary): Promise<Result<void>> {
  try {
    await plainKV().set(STORAGE_KEYS.sync, JSON.stringify(s));
    return ok<void>(undefined);
  } catch {
    warn('saveSyncSummary', 'STORAGE_ERROR');
    return err(appError('STORAGE_ERROR'));
  }
}

/* ------------------------------------------------------------------ *
 * 应用更新状态（v1.5 增量；设备级，不随退出登录清除）
 * ------------------------------------------------------------------ */

function readNullableString(v: unknown): string | null {
  return typeof v === 'string' && v.trim() !== '' ? v : null;
}

export async function loadUpdateState(): Promise<UpdateState> {
  try {
    const raw = await plainKV().get(STORAGE_KEYS.update);
    if (typeof raw !== 'string' || raw === '') return { ...DEFAULT_UPDATE_STATE };
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return { ...DEFAULT_UPDATE_STATE };
    return {
      lastCheckAt: readNullableString(parsed.lastCheckAt),
      latestVersion: readNullableString(parsed.latestVersion),
      dismissedVersion: readNullableString(parsed.dismissedVersion),
    };
  } catch {
    warn('loadUpdateState', '读取失败');
    return { ...DEFAULT_UPDATE_STATE };
  }
}

export async function saveUpdateState(state: UpdateState): Promise<Result<void>> {
  try {
    const clean: UpdateState = {
      lastCheckAt: readNullableString(state?.lastCheckAt),
      latestVersion: readNullableString(state?.latestVersion),
      dismissedVersion: readNullableString(state?.dismissedVersion),
    };
    await plainKV().set(STORAGE_KEYS.update, JSON.stringify(clean));
    return ok<void>(undefined);
  } catch {
    warn('saveUpdateState', 'STORAGE_ERROR');
    return err(appError('STORAGE_ERROR'));
  }
}

/* ------------------------------------------------------------------ *
 * 清理
 * ------------------------------------------------------------------ */

/** 清除账号级数据：session、profile、repos、releases、meta、sync；保留 settings 与 update（设备级）。尽力清除全部键。 */
export async function clearAccountData(): Promise<Result<void>> {
  const secure = secureKV();
  const plain = plainKV();
  const tasks: Array<Promise<void>> = [
    Promise.resolve().then(() => secure.remove(STORAGE_KEYS.session)),
    Promise.resolve().then(() => plain.remove(STORAGE_KEYS.profile)),
    Promise.resolve().then(() => plain.remove(STORAGE_KEYS.repos)),
    Promise.resolve().then(() => plain.remove(STORAGE_KEYS.releases)),
    Promise.resolve().then(() => plain.remove(STORAGE_KEYS.meta)),
    Promise.resolve().then(() => plain.remove(STORAGE_KEYS.sync)),
  ];
  const results = await Promise.allSettled(tasks);
  let failed = false;
  for (const r of results) {
    if (r.status === 'rejected') failed = true;
  }
  if (failed) {
    warn('clearAccountData', 'STORAGE_ERROR');
    return err(appError('STORAGE_ERROR'));
  }
  return ok<void>(undefined);
}

/** clearAccountData + 删除 settings 与 update。 */
export async function clearAllData(): Promise<Result<void>> {
  const account = await clearAccountData();
  let settingsOk = true;
  try {
    await plainKV().remove(STORAGE_KEYS.settings);
  } catch {
    settingsOk = false;
    warn('clearAllData', 'settings 删除失败');
  }
  try {
    await plainKV().remove(STORAGE_KEYS.update);
  } catch {
    settingsOk = false;
    warn('clearAllData', 'update 删除失败');
  }
  if (!account.ok || !settingsOk) return err(appError('STORAGE_ERROR'));
  return ok<void>(undefined);
}
