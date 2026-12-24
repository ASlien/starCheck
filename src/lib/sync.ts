/**
 * 同步引擎（INTERFACE §6.9 / §10）：整表对账 + 并发抓最新 Release + 分类/基线初始化 + 原子落盘。
 * 不变量：
 *  - cancelled / 401：0 写入（不调用任何 save）；
 *  - 限流致命：已成功部分按 partial 落盘；
 *  - 单仓失败不覆盖已有 ok/none 数据；
 *  - 手动分类/基线永不被同步覆盖。
 */
import { appError, isFatalSyncError, isRateLimitError, type AppError, type AppErrorCode } from './errors';
import { fetchAllStarred, fetchCurrentUser, fetchLatestRelease } from './github';
import { autoCategoryOf, createDefaultMeta } from './meta';
import {
  loadMetaMap,
  loadReleases,
  loadRepos,
  loadSession,
  loadSettings,
  saveMetaMap,
  saveProfile,
  saveReleases,
  saveRepos,
  saveSyncSummary,
} from './storage';
import type {
  IsoDateTime,
  ReleaseInfo,
  RepoMeta,
  StarredRepo,
  SyncEvent,
  SyncMode,
  SyncResult,
} from './types';

export interface RunSyncOptions {
  mode?: SyncMode; // 默认 'incremental'
  includePrerelease?: boolean; // 缺省读取 settings.includePrerelease（测试用注入）
  signal?: AbortSignal;
  onEvent?: (event: SyncEvent) => void;
  now?: () => number; // 毫秒，默认 Date.now
}

export const SYNC_CONCURRENCY = 4;

let running = false;

/** 当前是否有同步在执行（供 hooks 与测试使用）。 */
export function isSyncRunning(): boolean {
  return running;
}

function errorPlaceholder(code: AppErrorCode, includePrerelease: boolean): ReleaseInfo {
  return {
    status: 'error',
    latest: null,
    latestStable: null,
    latestPrerelease: null,
    fetchedAt: null,
    includePrerelease,
    basedOnPushedAt: null,
    errorCode: code,
  };
}

export async function runSync(opts: RunSyncOptions = {}): Promise<SyncResult> {
  const now = typeof opts.now === 'function' ? opts.now : Date.now;
  const iso = (ms: number): IsoDateTime => new Date(ms).toISOString();
  const startedAt = iso(now());
  const mode: SyncMode = opts.mode === 'full' ? 'full' : 'incremental';
  const signal = opts.signal;
  const emit = (event: SyncEvent): void => {
    try {
      opts.onEvent?.(event);
    } catch {
      /* 事件回调异常不影响同步 */
    }
  };
  const makeResult = (phase: SyncResult['phase'], patch: Partial<SyncResult> = {}): SyncResult => ({
    phase,
    mode,
    startedAt,
    finishedAt: iso(now()),
    totalStarred: 0,
    added: 0,
    removed: 0,
    kept: 0,
    fetched: 0,
    succeeded: 0,
    failed: 0,
    skipped: 0,
    baselineInitialized: 0,
    persisted: false,
    error: null,
    ...patch,
  });

  if (running) {
    return makeResult('error', { error: appError('SYNC_BUSY'), persisted: false });
  }
  running = true;

  let doneEmitted = false;
  const finish = (result: SyncResult): SyncResult => {
    running = false;
    if (!doneEmitted) {
      doneEmitted = true;
      emit({ type: 'sync:done', result });
    }
    return result;
  };

  try {
    const session = await loadSession();
    if (!session) {
      return finish(makeResult('error', { error: appError('UNAUTHORIZED'), persisted: false }));
    }
    const settings = await loadSettings();
    const include = opts.includePrerelease ?? settings.includePrerelease;
    emit({ type: 'sync:start', at: startedAt, mode });

    /* ---------- 阶段 A：身份校验 ---------- */
    const profR = await fetchCurrentUser(session.token, signal);
    if (!profR.ok) {
      if (profR.error.code === 'CANCELLED' || signal?.aborted === true) {
        return finish(makeResult('cancelled', { error: appError('CANCELLED'), persisted: false }));
      }
      return finish(makeResult('error', { error: profR.error, persisted: false }));
    }
    const profile = profR.data;
    emit({ type: 'sync:profile', profile });

    /* ---------- 阶段 B：整表拉取 Star 列表 ---------- */
    const starR = await fetchAllStarred(session.token, { signal });
    if (!starR.ok) {
      if (starR.error.code === 'CANCELLED' || signal?.aborted === true) {
        return finish(makeResult('cancelled', { error: appError('CANCELLED'), persisted: false }));
      }
      return finish(makeResult('error', { error: starR.error, persisted: false }));
    }
    const starred: StarredRepo[] = starR.data;

    /* ---------- 阶段 C：整表对账（repoId 为身份键） ---------- */
    const prevRepos = await loadRepos();
    const prevById = new Map<number, StarredRepo>();
    for (const r of prevRepos) prevById.set(r.repoId, r);
    const releases = await loadReleases();
    const metaMap = await loadMetaMap();

    const newIds = new Set<number>();
    for (const r of starred) newIds.add(r.repoId);
    const removedIds: number[] = [];
    for (const id of prevById.keys()) {
      if (!newIds.has(id)) removedIds.push(id);
    }
    const addedIds: number[] = [];
    for (const id of newIds) {
      if (!prevById.has(id)) addedIds.push(id);
    }
    // 取消 Star 的仓库：移除 releases / meta；孤儿键（不在最新 starred 集合）一并删除
    for (const key of Object.keys(releases)) {
      if (!newIds.has(Number(key))) delete releases[key];
    }
    for (const key of Object.keys(metaMap)) {
      if (!newIds.has(Number(key))) delete metaMap[key];
    }

    /* ---------- 阶段 D-0：决定待抓集合 ---------- */
    const toFetch: StarredRepo[] = [];
    for (const repo of starred) {
      const ex = releases[String(repo.repoId)];
      let need: boolean;
      if (mode === 'full') {
        need = true;
      } else if (!ex) {
        need = true;
      } else if (ex.status === 'error' || ex.status === 'pending') {
        need = true;
      } else if (ex.status === 'none') {
        need = (repo.pushedAt ?? null) !== (ex.basedOnPushedAt ?? null);
      } else {
        need = (repo.pushedAt ?? null) !== (ex.basedOnPushedAt ?? null) || ex.includePrerelease !== include;
      }
      if (need) toFetch.push(repo);
    }
    const skipped = starred.length - toFetch.length;

    // 顺序：added 优先 → 上次 status==='error' → 其余按 fullName 小写升序（稳定）
    const addedSet = new Set<number>(addedIds);
    const rankOf = (r: StarredRepo): number => {
      if (addedSet.has(r.repoId)) return 0;
      const ex = releases[String(r.repoId)];
      if (ex && ex.status === 'error') return 1;
      return 2;
    };
    const queue = toFetch
      .map((repo, index) => ({ repo, index, rank: rankOf(repo), nameKey: repo.fullName.toLowerCase() }))
      .sort((a, b) => {
        if (a.rank !== b.rank) return a.rank - b.rank;
        if (a.nameKey < b.nameKey) return -1;
        if (a.nameKey > b.nameKey) return 1;
        return a.index - b.index;
      })
      .map((d) => d.repo);

    emit({
      type: 'sync:reconcile',
      totalStarred: starred.length,
      added: addedIds.length,
      removed: removedIds.length,
      toFetch: queue.length,
      skipped,
    });

    /* ---------- 阶段 D：抓取（工作池并发 SYNC_CONCURRENCY） ---------- */
    const total = queue.length;
    let completed = 0;
    let failed = 0;
    let succeeded = 0;
    let fatal: AppError | null = null;
    let cancelled = false;
    let rateLimitEmitted = false;
    let nextIndex = 0;

    const worker = async (): Promise<void> => {
      for (;;) {
        if (fatal || cancelled || signal?.aborted) return;
        const idx = nextIndex;
        nextIndex += 1;
        if (idx >= total) return;
        const repo = queue[idx];
        if (!repo) return;
        const key = String(repo.repoId);
        let outcome: 'ok' | 'none' | 'error' = 'error';
        let errorCode: AppErrorCode | null = null;

        const r = await fetchLatestRelease(session.token, repo.fullName, { includePrerelease: include, signal });
        if (r.ok) {
          releases[key] = {
            ...r.data,
            basedOnPushedAt: repo.pushedAt ?? null,
            includePrerelease: include,
          };
          if (r.data.status === 'ok') outcome = 'ok';
          else outcome = 'none';
          succeeded += 1;
        } else {
          const code = r.error.code;
          errorCode = code;
          if (code === 'CANCELLED') {
            cancelled = true;
            return; // 被取消的仓库不计入 completed/progress
          }
          if (isFatalSyncError(code)) {
            if (!fatal) {
              fatal = r.error;
              if (isRateLimitError(code) && !rateLimitEmitted) {
                rateLimitEmitted = true;
                emit({
                  type: 'sync:rate-limit',
                  retryAfterAt: r.error.retryAfterAt ?? iso(now() + 60_000),
                  error: r.error,
                });
              }
            }
            // 致死错误：不覆盖已有 ok/none 数据；无既有数据（或既有为 error/pending）时写 error 占位
            const ex = releases[key];
            if (!ex || ex.status === 'error' || ex.status === 'pending') {
              releases[key] = errorPlaceholder(code, include);
            }
          } else {
            // 单仓失败：不覆盖既有 ok/none 数据；无既有数据时写 error 占位
            const ex = releases[key];
            if (!ex || ex.status === 'error' || ex.status === 'pending') {
              releases[key] = errorPlaceholder(code, include);
            }
            failed += 1;
          }
        }
        completed += 1;
        emit({
          type: 'sync:progress',
          completed,
          total,
          failed,
          repoFullName: repo.fullName,
          outcome,
          errorCode,
        });
      }
    };

    if (total > 0) {
      const workerCount = Math.max(1, Math.min(SYNC_CONCURRENCY, total));
      const workers: Array<Promise<void>> = [];
      for (let i = 0; i < workerCount; i += 1) workers.push(worker());
      await Promise.all(workers);
    }

    /* ---------- 决策 ---------- */
    // 注：fatal / cancelled 只在 worker 闭包内赋值，TS 控制流分析会误判为 never/false，这里显式取宽类型
    const fatalError: AppError | null = fatal as AppError | null;
    const wasCancelled: boolean = cancelled as boolean;
    const aborted = wasCancelled || signal?.aborted === true;
    let phase: SyncResult['phase'];
    let persisted = false;
    let error: AppError | null = null;
    if (aborted) {
      phase = 'cancelled';
      error = appError('CANCELLED');
      persisted = false;
    } else if (fatalError && fatalError.code === 'UNAUTHORIZED') {
      phase = 'error';
      error = fatalError;
      persisted = false;
    } else if (fatalError) {
      // 限流类致命：已成功部分按 partial 落盘
      phase = 'partial';
      error = fatalError;
      persisted = true;
    } else {
      phase = failed > 0 ? 'partial' : 'success';
      error = null;
      persisted = true;
    }

    const finishedIso = iso(now());
    const skeleton: SyncResult = {
      phase,
      mode,
      startedAt,
      finishedAt: finishedIso,
      totalStarred: starred.length,
      added: addedIds.length,
      removed: removedIds.length,
      kept: starred.length - addedIds.length,
      fetched: total,
      succeeded,
      failed,
      skipped,
      baselineInitialized: 0,
      persisted,
      error,
    };

    if (!persisted) {
      // cancelled / 401：0 写入
      return finish(skeleton);
    }

    /* ---------- 阶段 E：分类与基线初始化（只碰未初始化 / 自动分类的行） ---------- */
    let baselineInitialized = 0;
    for (const repo of starred) {
      const key = String(repo.repoId);
      const existing = metaMap[key];
      const m: RepoMeta = existing ?? createDefaultMeta(repo, finishedIso);
      if (m.categorySource === 'auto') m.category = autoCategoryOf(repo);
      const rel = releases[key];
      if (!m.baselineInitialized && rel && rel.status === 'ok' && rel.latest) {
        m.baselineVersion = rel.latest.tagName;
        m.baselineSource = 'init';
        m.baselineInitialized = true;
        m.updatedAt = finishedIso;
        baselineInitialized += 1;
      }
      metaMap[key] = m;
    }

    /* ---------- 阶段 F：原子落盘（顺序固定） ---------- */
    let allOk = true;
    const r1 = await saveRepos(starred);
    if (!r1.ok) allOk = false;
    const r2 = await saveReleases(releases);
    if (!r2.ok) allOk = false;
    const r3 = await saveMetaMap(metaMap);
    if (!r3.ok) allOk = false;
    const r4 = await saveProfile(profile);
    if (!r4.ok) allOk = false;
    const r5 = await saveSyncSummary({ lastSuccessAt: finishedIso, lastAttemptAt: finishedIso, lastPhase: phase });
    if (!r5.ok) allOk = false;

    const finalError: AppError | null = error ?? (allOk ? null : appError('STORAGE_ERROR'));
    const result: SyncResult = {
      ...skeleton,
      baselineInitialized,
      persisted: allOk,
      error: finalError,
    };

    /* ---------- 阶段 G：广播结果 ---------- */
    return finish(result);
  } catch {
    return finish(makeResult('error', { error: appError('UNKNOWN'), persisted: false }));
  }
}
