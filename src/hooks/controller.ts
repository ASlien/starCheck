/**
 * 模块级控制器：把 lib 层（storage/auth/sync/meta）接到 React 外部 store。
 * 全部对外方法不抛异常：失败写 authError / dataError / state.error 并返回 false/null。
 */
import * as authLib from '@/lib/auth';
import { appError, err, isRateLimitError, type AppError, type AppErrorCode, type Result } from '@/lib/errors';
import { fetchAllReleases } from '@/lib/github';
import { getLocale, setLocale, tLib } from '@/lib/i18n';
import { getPlatform } from '@/lib/platform';
import { buildRepoRows, summarizeRows } from '@/lib/selectors';
import { clearAccountData, loadMetaMap, loadReleases, loadRepos, loadSession, loadSettings, loadSyncSummary, sanitizeSettings, saveReleases, saveSettings } from '@/lib/storage';
import { isSyncRunning, runSync } from '@/lib/sync';
import { setApiRouteConfig } from '@/lib/sync-route';
import * as metaLib from '@/lib/meta';
import type { AppSettings, Locale, ReleaseSnapshot, RepoMeta, SyncEvent, SyncMode, SyncResult, ThemePreference, RepoRow } from '@/lib/types';
import { capabilities, getAutoLaunch, getTrayState, setAutoLaunch, setTrayEnabled } from './native';
import {
  getState,
  initialDataSlice,
  initialSyncSlice,
  setAuthSlice,
  setDataSlice,
  setSettingsSlice,
  setSyncSlice,
} from './store';
import type { DataSlice, SyncSlice } from './store';

/* ------------------------------------------------------------------ *
 * 模块级私有状态
 * ------------------------------------------------------------------ */
let bootstrapped = false;
let deviceAbort: AbortController | null = null;
let syncAbort: AbortController | null = null;
let activeSyncPromise: Promise<SyncResult | null> | null = null;
let lastRateLimitCode: AppErrorCode = 'RATE_LIMITED';
let backoffUntil = 0;
let themeMedia: MediaQueryList | null = null;
let themeMediaHandler: (() => void) | null = null;
let autoSyncRefs = 0;
let autoSyncTimer: ReturnType<typeof setTimeout> | null = null;
let autoSyncUnsubs: Array<() => void> = [];
/** v1.4：原生状态同步串行队列，避免 bootstrap 与 updateSettings 并发写系统状态 */
let nativeSyncPromise: Promise<void> = Promise.resolve();

const AUTO_SYNC_TICK_MS = 30_000;

function warn(context: string, detail?: string): void {
  try {
    console.warn(`[starCheck][hooks] ${context}${detail ? `: ${detail}` : ''}`);
  } catch {
    /* ignore */
  }
}

/* ------------------------------------------------------------------ *
 * 主题
 * ------------------------------------------------------------------ */
/** 决定原生控件 color-scheme 的暗色主题集合（v1.3：新增 nebula / aurora）。 */
const DARK_THEMES: readonly ThemePreference[] = ['dark', 'nebula', 'aurora'];
const ALL_THEMES: readonly ThemePreference[] = ['dark', 'light', 'system', 'nebula', 'aurora', 'solar'];

export function applyTheme(pref: ThemePreference): void {
  if (typeof document === 'undefined') return;
  let resolved: Exclude<ThemePreference, 'system'>;
  if (pref === 'system') {
    let dark = true;
    try {
      if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
        dark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      }
    } catch {
      dark = true;
    }
    resolved = dark ? 'dark' : 'light';
  } else {
    resolved = ALL_THEMES.includes(pref) ? pref : 'dark';
  }
  const root = document.documentElement;
  root.setAttribute('data-theme', resolved);
  root.style.colorScheme = DARK_THEMES.includes(resolved) ? 'dark' : 'light';
}

/** 同步双语引擎、html[lang] 与 document.title（v1.3 增量；非法 locale 由 setLocale 回退默认）。 */
export function applyLocale(locale: Locale): void {
  setLocale(locale);
  try {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = getLocale();
      document.title = tLib('common.appTitle');
    }
  } catch {
    /* ignore */
  }
}

function setupThemeWatcher(): void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
  if (themeMedia) return;
  try {
    themeMedia = window.matchMedia('(prefers-color-scheme: dark)');
    themeMediaHandler = () => {
      if (getState().settings.theme === 'system') applyTheme('system');
    };
    if (typeof themeMedia.addEventListener === 'function') themeMedia.addEventListener('change', themeMediaHandler);
    else if (typeof themeMedia.addListener === 'function') themeMedia.addListener(themeMediaHandler);
  } catch {
    /* ignore */
  }
}

/* ------------------------------------------------------------------ *
 * v1.4：托盘 A + 开机自启的原生状态对齐（以 OS / 主进程真实状态为准）
 * ------------------------------------------------------------------ */
function enqueueNativeSync(task: () => Promise<void>): void {
  nativeSyncPromise = nativeSyncPromise.then(task, task);
}

/** 托盘是主进程内存态，重启后需重建；创建失败则降级为 quit 并回写设置。 */
async function alignTray(settings: AppSettings): Promise<AppSettings> {
  if (!capabilities.tray) return settings;
  const state = await getTrayState();
  if (!state.ok) return settings;
  const want = settings.exitBehavior === 'tray' && state.data.available;
  if (!want && !state.data.enabled) return settings;
  const applied = await setTrayEnabled(want, settings.locale);
  if (applied.ok && !applied.data.enabled && want) {
    const next = sanitizeSettings({ ...settings, exitBehavior: 'quit' });
    setSettingsSlice(next);
    await saveSettings(next);
    warn('alignTray', 'tray unavailable, degraded to quit');
    return next;
  }
  return settings;
}

/** bootstrap：开机自启以 OS 真实状态为准，仅回写镜像，不主动改系统状态。 */
async function alignAutoLaunchOnBootstrap(settings: AppSettings): Promise<AppSettings> {
  if (!capabilities.autoLaunch) return settings;
  const actual = await getAutoLaunch();
  if (!actual.ok) {
    warn('alignAutoLaunchOnBootstrap', actual.error.code);
    return settings;
  }
  if (actual.data.openAtLogin === settings.autoLaunch) return settings;
  const next = sanitizeSettings({ ...settings, autoLaunch: actual.data.openAtLogin });
  setSettingsSlice(next);
  await saveSettings(next);
  return next;
}

/** updateSettings：仅用户显式改动 autoLaunch 时下发；读取失败绝不静默改系统状态。 */
async function alignAutoLaunchOnUpdate(settings: AppSettings, patch: Partial<AppSettings>): Promise<AppSettings> {
  if (!capabilities.autoLaunch || patch.autoLaunch === undefined) return settings;
  const actual = await getAutoLaunch();
  if (!actual.ok) {
    warn('alignAutoLaunchOnUpdate', `read failed: ${actual.error.code}`);
    return settings;
  }
  if (actual.data.openAtLogin === settings.autoLaunch) return settings;
  const applied = await setAutoLaunch(settings.autoLaunch);
  if (!applied.ok) warn('alignAutoLaunchOnUpdate', `write failed: ${applied.error.code}`);
  const truth = applied.ok ? applied.data.openAtLogin : actual.data.openAtLogin;
  if (truth === settings.autoLaunch) return settings;
  const next = sanitizeSettings({ ...settings, autoLaunch: truth });
  setSettingsSlice(next);
  await saveSettings(next);
  return next;
}

/* ------------------------------------------------------------------ *
 * 数据加载
 * ------------------------------------------------------------------ */
export async function reloadData(): Promise<void> {
  try {
    const [repos, releases, meta] = await Promise.all([loadRepos(), loadReleases(), loadMetaMap()]);
    const rows = buildRepoRows({ repos, releases, meta });
    const summary = summarizeRows(rows);
    setDataSlice({ ready: true, repos, releases, meta, rows, summary });
  } catch {
    const rows: RepoRow[] = [];
    const empty: DataSlice = { ...initialDataSlice(), ready: true };
    setDataSlice({ ...empty, dataError: appError('STORAGE_ERROR') });
  }
}

function resetSyncAfterAccountCleared(): void {
  setSyncSlice({ ...initialSyncSlice() });
  lastRateLimitCode = 'RATE_LIMITED';
  backoffUntil = 0;
}

/* ------------------------------------------------------------------ *
 * 认证
 * ------------------------------------------------------------------ */
export async function runRestore(autoInitialSync: boolean): Promise<void> {
  let outcome: authLib.RestoreOutcome;
  try {
    outcome = await authLib.restoreSession();
  } catch {
    setAuthSlice({ status: 'signed_out', session: null, profile: null });
    return;
  }

  if (outcome.state === 'signed_in') {
    setAuthSlice({
      status: 'signed_in',
      session: outcome.session,
      profile: outcome.profile,
      deviceCode: null,
      deviceExpiresAt: null,
      authError: null,
    });
    await reloadData();
    autoSyncRefresh();
    if (autoInitialSync && getState().sync.lastSuccessAt === null) {
      void syncNow('full');
    }
    return;
  }
  if (outcome.state === 'offline') {
    setAuthSlice({
      status: 'offline_signed_in',
      session: outcome.session,
      profile: outcome.profile,
      deviceCode: null,
      deviceExpiresAt: null,
    });
    await reloadData();
    autoSyncRefresh();
    return;
  }
  if (outcome.state === 'expired') {
    resetSyncAfterAccountCleared();
    await reloadData();
    setAuthSlice({
      status: 'signed_out',
      session: null,
      profile: null,
      deviceCode: null,
      deviceExpiresAt: null,
      expiredNotice: true,
    });
    autoSyncRefresh();
    return;
  }
  resetSyncAfterAccountCleared();
  await reloadData();
  setAuthSlice({ status: 'signed_out', session: null, profile: null, deviceCode: null, deviceExpiresAt: null });
  autoSyncRefresh();
}

export async function bootstrap(): Promise<void> {
  if (bootstrapped) return;
  bootstrapped = true;
  try {
    const settings = await loadSettings();
    setSettingsSlice(settings);
    // v1.1.5：把同步线路配置同步给 github 请求层（默认直连；proxy 仅在用户显式开启后生效）
    setApiRouteConfig({ route: settings.syncRoute, proxy: settings.syncProxy });
    applyTheme(settings.theme);
    applyLocale(settings.locale);
    setupThemeWatcher();
    try {
      if (typeof document !== 'undefined') document.documentElement.setAttribute('data-platform', getPlatform().kind);
    } catch {
      /* ignore */
    }
    enqueueNativeSync(async () => {
      const trayAligned = await alignTray(settings);
      await alignAutoLaunchOnBootstrap(trayAligned);
    });
    const summary = await loadSyncSummary();
    setSyncSlice({ lastSuccessAt: summary.lastSuccessAt, lastAttemptAt: summary.lastAttemptAt });
    await runRestore(true);
  } catch {
    setAuthSlice({ status: 'signed_out' });
  }
}

async function afterSignedIn(result: authLib.SignInResult): Promise<void> {
  const summary = await loadSyncSummary();
  setSyncSlice({
    ...initialSyncSlice(),
    lastSuccessAt: summary.lastSuccessAt,
    lastAttemptAt: summary.lastAttemptAt,
  });
  lastRateLimitCode = 'RATE_LIMITED';
  backoffUntil = 0;
  setAuthSlice({
    status: 'signed_in',
    session: result.session,
    profile: result.profile,
    deviceCode: null,
    deviceExpiresAt: null,
    authError: null,
    expiredNotice: false,
  });
  await reloadData();
  // 首次登录自动触发一次全量同步（不阻塞 UI）
  void syncNow('full');
}

export async function startDeviceFlow(): Promise<void> {
  const st = getState().auth;
  if (
    st.status === 'device_pending' ||
    st.status === 'pat_verifying' ||
    st.status === 'signed_in' ||
    st.status === 'offline_signed_in'
  ) {
    return;
  }
  const previous = deviceAbort;
  const ac = new AbortController();
  deviceAbort = ac;
  if (previous) {
    try {
      previous.abort();
    } catch {
      /* ignore */
    }
  }
  setAuthSlice({ status: 'device_pending', deviceCode: null, deviceExpiresAt: null, authError: null });
  try {
    const res = await authLib.signInWithDeviceFlow({
      signal: ac.signal,
      onCode: (code) => {
        if (deviceAbort !== ac) return;
        const expiresMs = (code.expiresIn > 0 ? code.expiresIn : 900) * 1000;
        setAuthSlice({
          status: 'device_pending',
          deviceCode: code,
          deviceExpiresAt: new Date(Date.now() + expiresMs).toISOString(),
        });
      },
      onStatus: () => {
        /* 状态行由前端按 deviceCode 展示 */
      },
    });
    if (deviceAbort !== ac) return; // 已取消或被新流程替换
    deviceAbort = null;
    if (res.ok) {
      await afterSignedIn(res.data);
      return;
    }
    if (res.error.code === 'CANCELLED') {
      setAuthSlice({ status: 'signed_out', deviceCode: null, deviceExpiresAt: null });
      return;
    }
    setAuthSlice({ status: 'signed_out', deviceCode: null, deviceExpiresAt: null, authError: res.error });
  } catch {
    if (deviceAbort === ac) {
      deviceAbort = null;
      setAuthSlice({
        status: 'signed_out',
        deviceCode: null,
        deviceExpiresAt: null,
        authError: appError('UNKNOWN'),
      });
    }
  }
}

export function cancelDeviceFlow(): void {
  const ac = deviceAbort;
  deviceAbort = null;
  try {
    ac?.abort();
  } catch {
    /* ignore */
  }
  const st = getState().auth;
  if (st.status === 'device_pending') {
    setAuthSlice({ status: 'signed_out', deviceCode: null, deviceExpiresAt: null, authError: null });
  }
}

export async function signInWithPat(pat: string): Promise<boolean> {
  const st = getState().auth;
  if (
    st.status === 'device_pending' ||
    st.status === 'pat_verifying' ||
    st.status === 'signed_in' ||
    st.status === 'offline_signed_in'
  ) {
    return false;
  }
  const trimmed = typeof pat === 'string' ? pat.trim() : '';
  if (!authLib.PAT_RE.test(trimmed)) {
    setAuthSlice({
      authError: appError('VALIDATION_ERROR', { message: tLib('common.auth.invalidPatFormat') }),
    });
    return false;
  }
  setAuthSlice({ status: 'pat_verifying', authError: null, deviceCode: null, deviceExpiresAt: null });
  try {
    const res = await authLib.signInWithPat(trimmed);
    if (res.ok) {
      await afterSignedIn(res.data);
      return true;
    }
    setAuthSlice({ status: 'signed_out', authError: res.error });
    return false;
  } catch {
    setAuthSlice({ status: 'signed_out', authError: appError('UNKNOWN') });
    return false;
  }
}

export async function signOut(): Promise<void> {
  const ac = deviceAbort;
  deviceAbort = null;
  try {
    ac?.abort();
  } catch {
    /* ignore */
  }
  // 取消进行中的同步并等待其收尾
  if (getState().sync.phase === 'syncing' || isSyncRunning() || activeSyncPromise) {
    syncAbort?.abort();
    const p = activeSyncPromise;
    if (p) {
      try {
        await p;
      } catch {
        /* ignore */
      }
    }
  }
  await authLib.signOutAndClear();
  resetSyncAfterAccountCleared();
  await reloadData();
  setAuthSlice({
    status: 'signed_out',
    session: null,
    profile: null,
    deviceCode: null,
    deviceExpiresAt: null,
    authError: null,
    expiredNotice: false,
  });
  autoSyncRefresh();
}

export function clearAuthError(): void {
  setAuthSlice({ authError: null });
}

export function dismissExpiredNotice(): void {
  setAuthSlice({ expiredNotice: false });
}

export async function openVerificationPage(): Promise<void> {
  const code = getState().auth.deviceCode;
  const url = code?.verificationUri ?? 'https://github.com/login/device';
  try {
    await getPlatform().openExternal(url);
  } catch {
    /* ignore */
  }
}

/** 401 等导致的会话过期：清账号数据、回登录页、置过期提示。 */
async function handleExpired(): Promise<void> {
  try {
    await clearAccountData();
  } catch {
    /* clearAccountData 不抛；兜底 */
  }
  resetSyncAfterAccountCleared();
  await reloadData();
  setAuthSlice({
    status: 'signed_out',
    session: null,
    profile: null,
    deviceCode: null,
    deviceExpiresAt: null,
    expiredNotice: true,
  });
}

/* ------------------------------------------------------------------ *
 * 同步
 * ------------------------------------------------------------------ */
function handleSyncEvent(event: SyncEvent): void {
  switch (event.type) {
    case 'sync:start':
      setSyncSlice({
        phase: 'syncing',
        mode: event.mode,
        startedAt: event.at,
        finishedAt: null,
        total: 0,
        completed: 0,
        failed: 0,
        currentRepo: null,
        error: null,
        result: null,
      });
      break;
    case 'sync:profile': {
      const auth = getState().auth;
      if (auth.status === 'signed_in' || auth.status === 'offline_signed_in') {
        const cur = auth.profile;
        const next = event.profile;
        if (
          !cur ||
          cur.login !== next.login ||
          cur.githubUserId !== next.githubUserId ||
          cur.name !== next.name ||
          cur.avatarUrl !== next.avatarUrl ||
          cur.htmlUrl !== next.htmlUrl
        ) {
          setAuthSlice({ profile: next });
        }
      }
      break;
    }
    case 'sync:reconcile':
      setSyncSlice({ total: event.toFetch });
      break;
    case 'sync:progress':
      setSyncSlice({ completed: event.completed, failed: event.failed, currentRepo: event.repoFullName });
      break;
    case 'sync:rate-limit':
      lastRateLimitCode = event.error.code;
      setSyncSlice({ rateLimitedUntil: event.retryAfterAt });
      break;
    case 'sync:done': {
      const r = event.result;
      const patch: Partial<SyncSlice> = {
        phase: r.phase,
        mode: r.mode,
        startedAt: r.startedAt,
        finishedAt: r.finishedAt,
        error: r.error,
        result: r,
      };
      if (r.error && isRateLimitError(r.error.code)) {
        lastRateLimitCode = r.error.code;
        patch.rateLimitedUntil = r.error.retryAfterAt ?? r.finishedAt;
      }
      setSyncSlice(patch);
      break;
    }
    default:
      break;
  }
}

function scheduleBackoff(): void {
  const { settings } = getState();
  const intervalMs = settings.syncIntervalMinutes * 60_000;
  backoffUntil = Date.now() + Math.max(5 * 60_000, intervalMs / 4);
}

async function afterSyncDone(result: SyncResult): Promise<void> {
  if (result.phase === 'success') {
    setSyncSlice({ lastSuccessAt: result.finishedAt, lastAttemptAt: result.finishedAt });
    backoffUntil = 0;
  } else if (result.phase === 'partial') {
    setSyncSlice({ lastSuccessAt: result.finishedAt, lastAttemptAt: result.finishedAt });
    if (result.error && isRateLimitError(result.error.code)) scheduleBackoff();
    else backoffUntil = 0;
  } else if (result.phase === 'error') {
    setSyncSlice({ lastAttemptAt: result.finishedAt });
    scheduleBackoff();
  } else {
    // cancelled：不当作成功；稍作退避避免自动同步立刻重试
    scheduleBackoff();
  }

  if (result.error && isRateLimitError(result.error.code)) {
    lastRateLimitCode = result.error.code;
    setSyncSlice({ rateLimitedUntil: result.error.retryAfterAt ?? result.finishedAt });
  }

  if (result.error?.code === 'UNAUTHORIZED') {
    await handleExpired();
    return;
  }
  await reloadData();
}

export async function syncNow(mode: SyncMode = 'full'): Promise<SyncResult | null> {
  const { auth, sync } = getState();
  if (auth.status !== 'signed_in') return null;
  if (sync.phase === 'syncing' || isSyncRunning() || activeSyncPromise) return null;

  let online = true;
  try {
    online = getPlatform().isOnline();
  } catch {
    online = true;
  }
  if (!online) {
    const e = appError('NETWORK_ERROR');
    if (sync.lastSuccessAt === null) setSyncSlice({ phase: 'error', error: e });
    else setSyncSlice({ error: e });
    return null;
  }

  if (sync.rateLimitedUntil) {
    const until = Date.parse(sync.rateLimitedUntil);
    if (Number.isFinite(until) && until > Date.now()) {
      setSyncSlice({ error: appError(lastRateLimitCode, { retryAfterAt: sync.rateLimitedUntil }) });
      return null;
    }
  }

  const ac = new AbortController();
  syncAbort = ac;
  const startedAtIso = new Date().toISOString();
  setSyncSlice({
    phase: 'syncing',
    mode,
    startedAt: startedAtIso,
    finishedAt: null,
    total: 0,
    completed: 0,
    failed: 0,
    currentRepo: null,
    error: null,
    result: null,
  });

  const p = (async (): Promise<SyncResult | null> => {
    try {
      return await runSync({ mode, signal: ac.signal, onEvent: handleSyncEvent });
    } catch {
      return null;
    }
  })();
  activeSyncPromise = p;
  const result = await p;
  if (activeSyncPromise === p) activeSyncPromise = null;
  if (syncAbort === ac) syncAbort = null;
  if (result) {
    try {
      await afterSyncDone(result);
    } catch {
      /* ignore */
    }
  }
  autoSyncRefresh();
  return result;
}

export function cancelSync(): void {
  if (getState().sync.phase !== 'syncing') return;
  try {
    syncAbort?.abort();
  } catch {
    /* ignore */
  }
}

export function clearSyncNotice(): void {
  setSyncSlice({ error: null });
}

/* ------------------------------------------------------------------ *
 * RepoData：分类 / 基线编辑
 * ------------------------------------------------------------------ */
async function runMetaEdit(repoId: number, fn: (id: number) => Promise<Result<RepoMeta>>): Promise<boolean> {
  const cur = getState().data.metaUpdatingRepoIds;
  if (cur.includes(repoId)) return false;
  setDataSlice({ metaUpdatingRepoIds: [...cur, repoId], dataError: null });
  try {
    const r = await fn(repoId);
    if (!r.ok) {
      setDataSlice({ dataError: r.error });
      return false;
    }
    await reloadData();
    return true;
  } catch {
    setDataSlice({ dataError: appError('UNKNOWN') });
    return false;
  } finally {
    const cur2 = getState().data.metaUpdatingRepoIds;
    setDataSlice({ metaUpdatingRepoIds: cur2.filter((id) => id !== repoId) });
  }
}

export async function setCategory(repoId: number, category: string): Promise<boolean> {
  return runMetaEdit(repoId, (id) => metaLib.setRepoCategory(id, category));
}

export async function resetCategory(repoId: number): Promise<boolean> {
  return runMetaEdit(repoId, (id) => metaLib.resetRepoCategory(id));
}

export async function setBaseline(repoId: number, version: string, notes?: string | null): Promise<boolean> {
  const v = typeof version === 'string' ? version.trim() : '';
  if (v === '') return resetBaseline(repoId);
  return runMetaEdit(repoId, (id) => metaLib.setRepoBaseline(id, v, notes));
}

export async function resetBaseline(repoId: number): Promise<boolean> {
  return runMetaEdit(repoId, (id) => metaLib.resetRepoBaselineToLatest(id));
}

/**
 * 按需抓取某个已 Star 仓库的全部已发布版本（含更新记录），并缓存到 sc.v1.releases.history。
 * 供基线版本选择弹层与版本号悬浮更新记录使用；失败不抛异常。
 */
export async function loadRepoReleases(repoId: number): Promise<Result<ReleaseSnapshot[]>> {
  try {
    const session = await loadSession();
    if (!session) return err(appError('UNAUTHORIZED'));
    const row = getState().data.rows.find((r) => r.repoId === repoId);
    const repos = await loadRepos();
    const repo = repos.find((r) => r.repoId === repoId);
    const fullName = row?.fullName ?? repo?.fullName;
    if (!fullName) return err(appError('NOT_FOUND', { message: tLib('common.meta.repoNotFound') }));
    const res = await fetchAllReleases(session.token, fullName);
    if (!res.ok) return res;
    const releases = await loadReleases();
    const key = String(repoId);
    const prev = releases[key];
    if (prev) {
      releases[key] = { ...prev, history: res.data };
    } else {
      releases[key] = {
        status: res.data.length > 0 ? 'ok' : 'none',
        latest: res.data[0] ?? null,
        latestStable: res.data.find((s) => !s.prerelease) ?? null,
        latestPrerelease: res.data.find((s) => s.prerelease) ?? null,
        fetchedAt: new Date().toISOString(),
        includePrerelease: true,
        basedOnPushedAt: repo?.pushedAt ?? null,
        errorCode: null,
        history: res.data,
      };
    }
    const saved = await saveReleases(releases);
    if (!saved.ok) return err(saved.error);
    await reloadData();
    return res;
  } catch {
    return err(appError('UNKNOWN'));
  }
}

export function clearDataError(): void {
  setDataSlice({ dataError: null });
}

/* ------------------------------------------------------------------ *
 * 设置
 * ------------------------------------------------------------------ */
export async function updateSettings(patch: Partial<Omit<AppSettings, 'schemaVersion'>>): Promise<void> {
  try {
    const cur = getState().settings;
    const merged = {
      ...cur,
      ...patch,
      clientId: patch && patch.clientId !== undefined ? String(patch.clientId).trim() : cur.clientId,
    };
    const next = sanitizeSettings(merged);
    const saved = await saveSettings(next);
    if (!saved.ok) warn('saveSettings', saved.error.code);
    setSettingsSlice(next);
    // v1.1.5：同步线路变更立即对后续 GitHub API 请求生效（无需重启或重新登录）
    setApiRouteConfig({ route: next.syncRoute, proxy: next.syncProxy });
    applyTheme(next.theme);
    applyLocale(next.locale);
    setupThemeWatcher();
    autoSyncRefresh();
    enqueueNativeSync(async () => {
      const trayAligned =
        patch.exitBehavior !== undefined || patch.locale !== undefined ? await alignTray(next) : next;
      await alignAutoLaunchOnUpdate(trayAligned, patch);
    });
  } catch {
    /* ignore */
  }
}

export async function resetClientIdOverride(): Promise<void> {
  await updateSettings({ clientId: '' });
}

/* ------------------------------------------------------------------ *
 * 自动同步调度（PRD §8.3 / INTERFACE §8.4）
 * ------------------------------------------------------------------ */
export function computeNextAutoSyncMs(now: number): number | null {
  const { auth, settings, sync } = getState();
  if (auth.status !== 'signed_in' || !settings.autoSync) return null;
  const intervalMs = settings.syncIntervalMinutes * 60_000;
  let due: number;
  if (sync.lastSuccessAt) {
    const t = Date.parse(sync.lastSuccessAt);
    due = Number.isFinite(t) ? t + intervalMs : now;
  } else {
    due = now; // 尚无成功记录 → 视为立即到期（由退避/限流/忙状态拦截）
  }
  if (backoffUntil > due) due = backoffUntil;
  if (sync.rateLimitedUntil) {
    const rl = Date.parse(sync.rateLimitedUntil);
    if (Number.isFinite(rl) && rl > due) due = rl;
  }
  return due;
}

function maybeAutoTrigger(): void {
  const { auth, settings, sync } = getState();
  if (auth.status !== 'signed_in' || !settings.autoSync) return;
  if (sync.phase === 'syncing' || isSyncRunning() || activeSyncPromise) return;
  let online = true;
  try {
    online = getPlatform().isOnline();
  } catch {
    online = true;
  }
  if (!online) return;
  if (sync.rateLimitedUntil) {
    const rl = Date.parse(sync.rateLimitedUntil);
    if (Number.isFinite(rl) && rl > Date.now()) return;
  }
  void syncNow('incremental');
}

function clearAutoSyncTimer(): void {
  if (autoSyncTimer !== null) {
    clearTimeout(autoSyncTimer);
    autoSyncTimer = null;
  }
}

function autoSyncTick(): void {
  clearAutoSyncTimer();
  const now = Date.now();

  // 限流恢复时刻到点后自动清空
  const cur = getState().sync;
  if (cur.rateLimitedUntil) {
    const rl = Date.parse(cur.rateLimitedUntil);
    if (Number.isFinite(rl) && rl <= now) setSyncSlice({ rateLimitedUntil: null });
  }

  const due = computeNextAutoSyncMs(now);
  if (due === null) {
    if (getState().sync.nextAutoSyncAt !== null) setSyncSlice({ nextAutoSyncAt: null });
    return;
  }
  const dueIso = new Date(due).toISOString();
  if (getState().sync.nextAutoSyncAt !== dueIso) setSyncSlice({ nextAutoSyncAt: dueIso });

  if (due <= now) maybeAutoTrigger();

  if (autoSyncRefs <= 0) return;
  const nowAfter = Date.now();
  const after = computeNextAutoSyncMs(nowAfter);
  let delay = AUTO_SYNC_TICK_MS;
  if (after !== null && after > nowAfter) delay = Math.min(AUTO_SYNC_TICK_MS, after - nowAfter);
  autoSyncTimer = setTimeout(() => {
    autoSyncTimer = null;
    autoSyncTick();
  }, Math.max(1000, delay));
}

/** 任一相关状态变化后重新评估（仅在 useAutoSync 挂载期间生效）。 */
export function autoSyncRefresh(): void {
  if (autoSyncRefs <= 0) return;
  try {
    autoSyncTick();
  } catch {
    /* ignore */
  }
}

async function handleWake(): Promise<void> {
  const auth = getState().auth;
  if (auth.status === 'offline_signed_in') {
    let outcome: authLib.RestoreOutcome;
    try {
      outcome = await authLib.restoreSession();
    } catch {
      autoSyncRefresh();
      return;
    }
    if (outcome.state === 'signed_in') {
      setAuthSlice({ status: 'signed_in', session: outcome.session, profile: outcome.profile, authError: null });
      await reloadData();
    } else if (outcome.state === 'expired') {
      await handleExpired();
      autoSyncRefresh();
      return;
    } else if (outcome.state === 'signed_out') {
      resetSyncAfterAccountCleared();
      await reloadData();
      setAuthSlice({ status: 'signed_out', session: null, profile: null });
      autoSyncRefresh();
      return;
    } else {
      autoSyncRefresh();
      return; // 仍离线
    }
  }
  autoSyncRefresh();
}

export function mountAutoSync(): void {
  autoSyncRefs += 1;
  if (autoSyncUnsubs.length === 0) {
    try {
      const platform = getPlatform();
      const onResume = platform.onResume(() => {
        void handleWake();
      });
      if (typeof onResume === 'function') autoSyncUnsubs.push(onResume);
      const onOnline = platform.onOnline(() => {
        void handleWake();
      });
      if (typeof onOnline === 'function') autoSyncUnsubs.push(onOnline);
    } catch {
      /* ignore */
    }
  }
  autoSyncTick();
}

export function unmountAutoSync(): void {
  autoSyncRefs = Math.max(0, autoSyncRefs - 1);
  if (autoSyncRefs > 0) return;
  clearAutoSyncTimer();
  for (const u of autoSyncUnsubs) {
    try {
      u();
    } catch {
      /* ignore */
    }
  }
  autoSyncUnsubs = [];
}

/* ------------------------------------------------------------------ *
 * 仅测试用
 * ------------------------------------------------------------------ */
export function __resetHooksForTests(): void {
  autoSyncRefs = 0;
  clearAutoSyncTimer();
  for (const u of autoSyncUnsubs) {
    try {
      u();
    } catch {
      /* ignore */
    }
  }
  autoSyncUnsubs = [];
  bootstrapped = false;
  try {
    deviceAbort?.abort();
  } catch {
    /* ignore */
  }
  try {
    syncAbort?.abort();
  } catch {
    /* ignore */
  }
  deviceAbort = null;
  syncAbort = null;
  activeSyncPromise = null;
  lastRateLimitCode = 'RATE_LIMITED';
  backoffUntil = 0;
  if (themeMedia && themeMediaHandler) {
    try {
      if (typeof themeMedia.removeEventListener === 'function') {
        themeMedia.removeEventListener('change', themeMediaHandler);
      } else if (typeof themeMedia.removeListener === 'function') {
        themeMedia.removeListener(themeMediaHandler);
      }
    } catch {
      /* ignore */
    }
  }
  themeMedia = null;
  themeMediaHandler = null;
}
