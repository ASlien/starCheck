/**
 * 派生展示模型（INTERFACE §6.10）：buildRepoRows / filterRows / sortRows / summarizeRows，全部纯函数。
 */
import { autoCategoryOf } from './meta';
import { formatBeijingTime, NO_VALUE } from './format';
import { getBaselineStatus } from './version';
import type {
  ChangeType,
  ReleaseInfo,
  ReleaseSnapshot,
  RepoMeta,
  RepoRow,
  StarredRepo,
} from './types';

export interface BuildRowsInput {
  repos: StarredRepo[];
  releases: Record<string, ReleaseInfo>;
  meta: Record<string, RepoMeta>;
}

export interface RepoFilter {
  query: string; // 去空白、小写后做子串匹配
  category: string | 'all'; // 'all' 或 RepoRow.category 精确相等
  changeType: ChangeType | 'all';
}

export interface RepoSort {
  key: 'updatedAt' | 'starredAt' | 'name' | 'stars';
  dir: 'asc' | 'desc';
}

export interface RepoSummary {
  total: number;
  stable: number;
  prerelease: number;
  noRelease: number;
  failed: number;
  needsAttention: number;
}

/** 概览指标条可点击的统计口径（与 RepoSummary 字段一一对应；all = 全部已 Star）。 */
export type MetricFilterKey = 'all' | 'stable' | 'prerelease' | 'noRelease' | 'attention';

export const DEFAULT_FILTER: RepoFilter = { query: '', category: 'all', changeType: 'all' };
export const DEFAULT_SORT: RepoSort = { key: 'updatedAt', dir: 'desc' };

function pendingPlaceholder(): ReleaseInfo {
  return {
    status: 'pending',
    latest: null,
    latestStable: null,
    latestPrerelease: null,
    fetchedAt: null,
    includePrerelease: true,
    basedOnPushedAt: null,
    errorCode: null,
  };
}

export function buildRepoRows(input: BuildRowsInput): RepoRow[] {
  const repos = Array.isArray(input?.repos) ? input.repos : [];
  const releases = input?.releases ?? {};
  const meta = input?.meta ?? {};
  const rows: RepoRow[] = [];

  for (const repo of repos) {
    const key = String(repo.repoId);
    const rel: ReleaseInfo = releases[key] ?? pendingPlaceholder();
    const m: RepoMeta | undefined = meta[key];

    const autoCategory = autoCategoryOf(repo);
    const category = m ? (m.categorySource === 'manual' ? m.category : autoCategory) : autoCategory;
    const categorySource = m?.categorySource ?? 'auto';

    const baselineVersion = m?.baselineVersion ?? null;
    const baselineSource = m?.baselineSource ?? 'unset';

    const ok = rel.status === 'ok';
    const latest: ReleaseSnapshot | null = ok ? (rel.latest ?? null) : null;
    const latestTag = ok && rel.latest ? rel.latest.tagName : null;
    const baselineStatus = getBaselineStatus(baselineVersion, m?.baselineInitialized ?? false, latestTag);
    const history = rel.history ?? [];
    const baselineRelease: ReleaseSnapshot | null = baselineVersion
      ? (history.find((s) => s.tagName === baselineVersion) ??
        (latest && latest.tagName === baselineVersion ? latest : null))
      : null;
    const baselineNotes = baselineRelease?.body ?? m?.baselineNotes ?? null;

    const changeType: ChangeType = latest ? (latest.prerelease ? 'prerelease' : 'stable') : 'none';
    const updatedAtIso = latest ? latest.publishedAt : null;
    const updatedAtText = updatedAtIso === null ? NO_VALUE : formatBeijingTime(updatedAtIso);
    const releaseUrl = ok && latest ? latest.htmlUrl : null;
    const releaseStatus = rel.status;
    const releaseErrorCode = rel.status === 'error' ? (rel.errorCode ?? 'UNKNOWN') : null;

    rows.push({
      repoId: repo.repoId,
      fullName: repo.fullName,
      owner: repo.owner,
      name: repo.name,
      description: repo.description,
      htmlUrl: repo.htmlUrl,
      language: repo.language,
      topics: Array.isArray(repo.topics) ? repo.topics : [],
      stargazersCount: repo.stargazersCount,
      archived: repo.archived,
      fork: repo.fork,
      isPrivate: repo.isPrivate,
      starredAt: repo.starredAt,
      pushedAt: repo.pushedAt,

      category,
      categorySource,
      autoCategory,

      baselineVersion,
      baselineSource,
      baselineStatus,
      ...(baselineRelease ? { baselineRelease } : {}),
      ...(baselineNotes ? { baselineNotes } : {}),

      latestRelease: latest,
      latestStable: ok ? (rel.latestStable ?? null) : null,
      latestPrerelease: ok ? (rel.latestPrerelease ?? null) : null,
      releaseStatus,
      releaseErrorCode,

      changeType,
      updatedAtIso,
      updatedAtText,
      releaseUrl,
    });
  }
  return rows;
}

export function filterRows(rows: RepoRow[], filter: RepoFilter): RepoRow[] {
  const list = Array.isArray(rows) ? rows : [];
  const q = typeof filter?.query === 'string' ? filter.query.trim().toLowerCase() : '';
  const category = filter?.category ?? 'all';
  const changeType = filter?.changeType ?? 'all';
  return list.filter((row) => {
    if (category !== 'all' && row.category !== category) return false;
    if (changeType !== 'all' && row.changeType !== changeType) return false;
    if (q === '') return true;
    const haystacks: string[] = [
      row.fullName,
      row.name,
      row.owner,
      row.description ?? '',
      row.language ?? '',
      row.category,
    ];
    for (const h of haystacks) {
      if (typeof h === 'string' && h.toLowerCase().includes(q)) return true;
    }
    const topics = Array.isArray(row.topics) ? row.topics : [];
    for (const t of topics) {
      if (typeof t === 'string' && t.toLowerCase().includes(q)) return true;
    }
    return false;
  });
}

function timeOrNaN(v: string | null): number {
  if (typeof v !== 'string' || v === '') return NaN;
  const ms = Date.parse(v);
  return Number.isFinite(ms) ? ms : NaN;
}

export function sortRows(rows: RepoRow[], sort: RepoSort): RepoRow[] {
  const list = Array.isArray(rows) ? rows : [];
  const key = sort?.key ?? 'updatedAt';
  const dir: 'asc' | 'desc' = sort?.dir === 'asc' ? 'asc' : 'desc';
  const sign = dir === 'desc' ? -1 : 1;

  const decorated = list.map((row, index) => ({ row, index }));
  decorated.sort((a, b) => {
    const ra = a.row;
    const rb = b.row;
    if (key === 'updatedAt' || key === 'starredAt') {
      const va: string | null = key === 'updatedAt' ? ra.updatedAtIso : ra.starredAt;
      const vb: string | null = key === 'updatedAt' ? rb.updatedAtIso : rb.starredAt;
      const na = va === null || va === undefined || va === '';
      const nb = vb === null || vb === undefined || vb === '';
      if (na && nb) return a.index - b.index;
      if (na) return 1; // 空值永远最后（与 dir 无关）
      if (nb) return -1;
      const ta = timeOrNaN(va);
      const tb = timeOrNaN(vb);
      const fa = Number.isNaN(ta);
      const fb = Number.isNaN(tb);
      if (fa && fb) return a.index - b.index;
      if (fa) return 1;
      if (fb) return -1;
      if (ta !== tb) return (ta < tb ? -1 : 1) * sign;
      return a.index - b.index;
    }
    if (key === 'name') {
      const sa = (ra.fullName ?? '').toLowerCase();
      const sb = (rb.fullName ?? '').toLowerCase();
      if (sa < sb) return -1 * sign;
      if (sa > sb) return 1 * sign;
      return a.index - b.index;
    }
    // stars
    const sa = typeof ra.stargazersCount === 'number' ? ra.stargazersCount : 0;
    const sb = typeof rb.stargazersCount === 'number' ? rb.stargazersCount : 0;
    if (sa !== sb) return (sa < sb ? -1 : 1) * sign;
    return a.index - b.index;
  });
  return decorated.map((d) => d.row);
}

export function summarizeRows(rows: RepoRow[]): RepoSummary {
  const list = Array.isArray(rows) ? rows : [];
  const summary: RepoSummary = { total: list.length, stable: 0, prerelease: 0, noRelease: 0, failed: 0, needsAttention: 0 };
  for (const row of list) {
    if (row.changeType === 'stable') summary.stable += 1;
    else if (row.changeType === 'prerelease') summary.prerelease += 1;
    else summary.noRelease += 1;
    if (row.releaseStatus === 'error') summary.failed += 1;
    if (row.baselineStatus === 'behind') summary.needsAttention += 1;
  }
  return summary;
}

/** 按概览统计口径筛选仓库列表；与 summarizeRows 使用完全一致的判定条件。 */
export function filterByMetric(rows: RepoRow[], metric: MetricFilterKey): RepoRow[] {
  const list = Array.isArray(rows) ? rows : [];
  if (metric === 'all') return list;
  return list.filter((row) => {
    switch (metric) {
      case 'stable':
        return row.changeType === 'stable';
      case 'prerelease':
        return row.changeType === 'prerelease';
      case 'noRelease':
        return row.changeType !== 'stable' && row.changeType !== 'prerelease';
      case 'attention':
        return row.baselineStatus === 'behind';
      default:
        return true;
    }
  });
}
