/**
 * 本地元数据编辑（INTERFACE §6.8）：分类（手动/自动）与基线版本。
 * 全部先校验 repoId 存在（否则 NOT_FOUND），只写 sc.v1.meta；失败不抛出，以 Result 返回。
 */
import { classifyRepo, isCategoryName, type CategoryName } from './classify';
import { appError, err, ok, type Result } from './errors';
import { tLib } from './i18n';
import { loadMetaMap, loadReleases, loadRepos, saveMetaMap } from './storage';
import type { RepoMeta, StarredRepo } from './types';

const MAX_BASELINE_LENGTH = 64;
const INVALID_BASELINE_CHARS = /[^A-Za-z0-9._\-+/]/;
const MAX_BASELINE_NOTES_LENGTH = 200_000;

export function autoCategoryOf(repo: Pick<StarredRepo, 'topics' | 'language' | 'name'>): CategoryName {
  return classifyRepo(repo);
}

export function createDefaultMeta(repo: StarredRepo, nowIso: string): RepoMeta {
  return {
    repoId: repo.repoId,
    category: autoCategoryOf(repo),
    categorySource: 'auto',
    baselineVersion: null,
    baselineSource: 'unset',
    baselineInitialized: false,
    updatedAt: nowIso,
  };
}

interface MetaContext {
  repo: StarredRepo;
  metaMap: Record<string, RepoMeta>;
  now: string;
}

async function loadContext(repoId: number): Promise<Result<MetaContext>> {
  try {
    const repos = await loadRepos();
    const repo = repos.find((r) => r.repoId === repoId);
    if (!repo) return err(appError('NOT_FOUND', { message: tLib('common.meta.repoNotFound') }));
    const metaMap = await loadMetaMap();
    return ok({ repo, metaMap, now: new Date().toISOString() });
  } catch {
    return err(appError('UNKNOWN'));
  }
}

function ensureMeta(ctx: MetaContext): RepoMeta {
  const key = String(ctx.repo.repoId);
  const existing = ctx.metaMap[key];
  return existing ? { ...existing } : createDefaultMeta(ctx.repo, ctx.now);
}

async function writeMeta(ctx: MetaContext, meta: RepoMeta): Promise<Result<RepoMeta>> {
  const key = String(meta.repoId);
  const nextMap: Record<string, RepoMeta> = { ...ctx.metaMap, [key]: meta };
  const saved = await saveMetaMap(nextMap);
  if (!saved.ok) return err(appError('STORAGE_ERROR'));
  return ok(meta);
}

/** 手动设置分类（必须 ∈ CATEGORY_NAMES）。 */
export async function setRepoCategory(repoId: number, category: string): Promise<Result<RepoMeta>> {
  try {
    const ctxR = await loadContext(repoId);
    if (!ctxR.ok) return ctxR;
    const ctx = ctxR.data;
    if (typeof category !== 'string' || !isCategoryName(category)) {
      return err(appError('VALIDATION_ERROR', { message: tLib('common.meta.categoryOutOfRange') }));
    }
    const meta = ensureMeta(ctx);
    meta.category = category;
    meta.categorySource = 'manual';
    meta.updatedAt = ctx.now;
    return writeMeta(ctx, meta);
  } catch {
    return err(appError('UNKNOWN'));
  }
}

/** 恢复自动分类。 */
export async function resetRepoCategory(repoId: number): Promise<Result<RepoMeta>> {
  try {
    const ctxR = await loadContext(repoId);
    if (!ctxR.ok) return ctxR;
    const ctx = ctxR.data;
    const meta = ensureMeta(ctx);
    meta.category = autoCategoryOf(ctx.repo);
    meta.categorySource = 'auto';
    meta.updatedAt = ctx.now;
    return writeMeta(ctx, meta);
  } catch {
    return err(appError('UNKNOWN'));
  }
}

/** 手动设置基线版本（从已发布版本列表中选择）；空串等价于 resetRepoBaselineToLatest。 */
export async function setRepoBaseline(
  repoId: number,
  version: string,
  notes?: string | null,
): Promise<Result<RepoMeta>> {
  try {
    const ctxR = await loadContext(repoId);
    if (!ctxR.ok) return ctxR;
    const v = typeof version === 'string' ? version.trim() : '';
    if (v === '') return resetRepoBaselineToLatest(repoId);
    if (v.length > MAX_BASELINE_LENGTH || INVALID_BASELINE_CHARS.test(v)) {
      return err(
        appError('VALIDATION_ERROR', { message: tLib('common.meta.invalidBaseline') }),
      );
    }
    if (typeof notes === 'string' && notes.length > MAX_BASELINE_NOTES_LENGTH) {
      return err(appError('VALIDATION_ERROR', { message: tLib('common.meta.notesTooLong') }));
    }
    const ctx = ctxR.data;
    const meta = ensureMeta(ctx);
    meta.baselineVersion = v;
    meta.baselineSource = 'manual';
    meta.baselineInitialized = true;
    if (typeof notes === 'string') meta.baselineNotes = notes;
    else delete meta.baselineNotes;
    meta.updatedAt = ctx.now;
    return writeMeta(ctx, meta);
  } catch {
    return err(appError('UNKNOWN'));
  }
}

/** 重置基线为当前最新 Release tag；无可用最新版 → 回到未设基线（后续出现 Release 时会自动初始化）。 */
export async function resetRepoBaselineToLatest(repoId: number): Promise<Result<RepoMeta>> {
  try {
    const ctxR = await loadContext(repoId);
    if (!ctxR.ok) return ctxR;
    const ctx = ctxR.data;
    const meta = ensureMeta(ctx);
    const releases = await loadReleases();
    const rel = releases[String(repoId)];
    if (rel && rel.status === 'ok' && rel.latest) {
      meta.baselineVersion = rel.latest.tagName;
      meta.baselineSource = 'init';
      meta.baselineInitialized = true;
      delete meta.baselineNotes;
    } else {
      meta.baselineVersion = null;
      meta.baselineSource = 'unset';
      meta.baselineInitialized = false;
      delete meta.baselineNotes;
    }
    meta.updatedAt = ctx.now;
    return writeMeta(ctx, meta);
  } catch {
    return err(appError('UNKNOWN'));
  }
}
