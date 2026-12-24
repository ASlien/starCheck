import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FILTER,
  DEFAULT_SORT,
  buildRepoRows,
  filterByMetric,
  filterRows,
  sortRows,
  summarizeRows,
  type RepoFilter,
} from '@/lib/selectors';
import type { ReleaseInfo, ReleaseSnapshot, RepoMeta, StarredRepo } from '@/lib/types';

function makeRepo(id: number, over: Partial<StarredRepo> = {}): StarredRepo {
  return {
    repoId: id,
    fullName: `acme/repo-${id}`,
    owner: 'acme',
    name: `repo-${id}`,
    description: `desc ${id}`,
    htmlUrl: `https://github.com/acme/repo-${id}`,
    language: 'TypeScript',
    topics: [],
    stargazersCount: id * 10,
    archived: false,
    fork: false,
    isPrivate: false,
    defaultBranch: 'main',
    pushedAt: '2026-12-01T00:00:00Z',
    starredAt: `2026-11-0${(id % 9) + 1}T00:00:00Z`,
    ...over,
  };
}

function makeRel(over: Partial<ReleaseInfo> = {}): ReleaseInfo {
  return {
    status: 'ok',
    latest: null,
    latestStable: null,
    latestPrerelease: null,
    fetchedAt: '2026-12-24T00:00:00Z',
    includePrerelease: true,
    basedOnPushedAt: '2026-12-01T00:00:00Z',
    errorCode: null,
    ...over,
  };
}

function snap(tag: string, over: Partial<ReleaseSnapshot> = {}): ReleaseSnapshot {
  return {
    releaseId: 100,
    tagName: tag,
    title: `Release ${tag}`,
    htmlUrl: `https://github.com/acme/x/releases/tag/${tag}`,
    publishedAt: '2026-12-24T00:15:00Z',
    createdAt: '2026-12-24T00:00:00Z',
    prerelease: false,
    ...over,
  };
}

describe('selectors.buildRepoRows', () => {
  it('缺少 ReleaseInfo → pending 占位（changeType none、releaseUrl null、updatedAtText —）', () => {
    const rows = buildRepoRows({ repos: [makeRepo(1)], releases: {}, meta: {} });
    expect(rows.length).toBe(1);
    const row = rows[0]!;
    expect(row.releaseStatus).toBe('pending');
    expect(row.latestRelease).toBeNull();
    expect(row.changeType).toBe('none');
    expect(row.releaseUrl).toBeNull();
    expect(row.updatedAtIso).toBeNull();
    expect(row.updatedAtText).toBe('—');
    expect(row.baselineStatus).toBe('unset');
    expect(row.categorySource).toBe('auto');
    expect(row.autoCategory).toBe(row.category);
  });

  it('status=error → latest 恒为 null、releaseErrorCode 取 errorCode、releaseUrl null', () => {
    const releases: Record<string, ReleaseInfo> = {
      '2': makeRel({ status: 'error', errorCode: 'SERVER_ERROR', latest: null }),
    };
    const rows = buildRepoRows({ repos: [makeRepo(2)], releases, meta: {} });
    const row = rows[0]!;
    expect(row.releaseStatus).toBe('error');
    expect(row.releaseErrorCode).toBe('SERVER_ERROR');
    expect(row.latestRelease).toBeNull();
    expect(row.latestStable).toBeNull();
    expect(row.latestPrerelease).toBeNull();
    expect(row.releaseUrl).toBeNull();
    expect(row.changeType).toBe('none');
  });

  it('error 且无 errorCode → UNKNOWN', () => {
    const releases: Record<string, ReleaseInfo> = { '2': makeRel({ status: 'error', errorCode: null }) };
    const rows = buildRepoRows({ repos: [makeRepo(2)], releases, meta: {} });
    expect(rows[0]!.releaseErrorCode).toBe('UNKNOWN');
  });

  it('ok + 正式版 → stable，时间按北京时间，releaseUrl=latest.htmlUrl', () => {
    const latest = snap('v1.2.0');
    const releases: Record<string, ReleaseInfo> = {
      '3': makeRel({ status: 'ok', latest, latestStable: latest }),
    };
    const meta: Record<string, RepoMeta> = {
      '3': {
        repoId: 3,
        category: '前端与 UI',
        categorySource: 'auto',
        baselineVersion: 'v1.1.0',
        baselineSource: 'init',
        baselineInitialized: true,
        updatedAt: '2026-12-01T00:00:00Z',
      },
    };
    const row = buildRepoRows({ repos: [makeRepo(3)], releases, meta })[0]!;
    expect(row.changeType).toBe('stable');
    expect(row.latestRelease?.tagName).toBe('v1.2.0');
    expect(row.updatedAtText).toBe('2026-12-24 08:15');
    expect(row.updatedAtIso).toBe('2026-12-24T00:15:00Z');
    expect(row.releaseUrl).toBe(latest.htmlUrl);
    expect(row.baselineStatus).toBe('behind');
    expect(row.category).toBe('前端与 UI');
  });

  it('ok + 测试版 → prerelease', () => {
    const latest = snap('v2.0.0-beta.1', { prerelease: true });
    const releases: Record<string, ReleaseInfo> = { '4': makeRel({ status: 'ok', latest, latestPrerelease: latest }) };
    const row = buildRepoRows({ repos: [makeRepo(4)], releases, meta: {} })[0]!;
    expect(row.changeType).toBe('prerelease');
    expect(row.latestPrerelease?.tagName).toBe('v2.0.0-beta.1');
    expect(row.latestStable).toBeNull();
  });

  it('status=none → latest 不可用，即使 rel.latest 有残留值', () => {
    const releases: Record<string, ReleaseInfo> = { '5': makeRel({ status: 'none', latest: snap('v1.0.0') }) };
    const row = buildRepoRows({ repos: [makeRepo(5)], releases, meta: {} })[0]!;
    expect(row.latestRelease).toBeNull();
    expect(row.changeType).toBe('none');
    expect(row.releaseUrl).toBeNull();
    expect(row.updatedAtText).toBe('—');
  });

  it('手动分类优先；自动分类重新计算到 autoCategory', () => {
    const repos = [makeRepo(6, { topics: ['react'], name: 'widget' })];
    const meta: Record<string, RepoMeta> = {
      '6': {
        repoId: 6,
        category: '开发工具',
        categorySource: 'manual',
        baselineVersion: null,
        baselineSource: 'unset',
        baselineInitialized: false,
        updatedAt: '2026-12-01T00:00:00Z',
      },
    };
    const row = buildRepoRows({ repos, releases: {}, meta })[0]!;
    expect(row.category).toBe('开发工具');
    expect(row.categorySource).toBe('manual');
    expect(row.autoCategory).toBe('前端与 UI');
  });

  it('输出顺序 = 输入 repos 顺序', () => {
    const rows = buildRepoRows({ repos: [makeRepo(9), makeRepo(1), makeRepo(5)], releases: {}, meta: {} });
    expect(rows.map((r) => r.repoId)).toEqual([9, 1, 5]);
  });
});

describe('selectors.filterRows', () => {
  const repos = [
    makeRepo(1, { fullName: 'acme/alpha', name: 'alpha', description: 'A design tool', topics: ['design-system'], language: 'TypeScript' }),
    makeRepo(2, { fullName: 'acme/beta', name: 'beta', description: null, topics: ['awesome'], language: 'Rust' }),
    makeRepo(3, { fullName: 'other/gamma', name: 'gamma', description: 'ML kit', topics: ['machine-learning'], language: 'Python' }),
  ];
  const releases: Record<string, ReleaseInfo> = {
    '1': makeRel({ status: 'ok', latest: snap('v1.0.0') }),
    '2': makeRel({ status: 'ok', latest: snap('v2.0.0-rc.1', { prerelease: true }) }),
  };
  const meta: Record<string, RepoMeta> = {};
  const rows = buildRepoRows({ repos, releases, meta });
  const base: RepoFilter = { ...DEFAULT_FILTER };

  it('空 query 返回全部', () => {
    expect(filterRows(rows, base).length).toBe(3);
  });

  it('query 命中 description / topics / category / language（不区分大小写）', () => {
    expect(filterRows(rows, { ...base, query: 'DESIGN TOOL' }).map((r) => r.repoId)).toEqual([1]);
    expect(filterRows(rows, { ...base, query: 'awesome' }).map((r) => r.repoId)).toEqual([2]);
    expect(filterRows(rows, { ...base, query: 'AI 与应用' }).map((r) => r.repoId)).toEqual([3]);
    expect(filterRows(rows, { ...base, query: 'rust' }).map((r) => r.repoId)).toEqual([2]);
    expect(filterRows(rows, { ...base, query: '  gamma  ' }).map((r) => r.repoId)).toEqual([3]);
  });

  it('category 精确过滤', () => {
    expect(filterRows(rows, { ...base, category: '学习与资源' }).map((r) => r.repoId)).toEqual([2]);
    expect(filterRows(rows, { ...base, category: '不存在的分类' }).length).toBe(0);
  });

  it('changeType 过滤（prerelease 只按 changeType）', () => {
    expect(filterRows(rows, { ...base, changeType: 'stable' }).map((r) => r.repoId)).toEqual([1]);
    expect(filterRows(rows, { ...base, changeType: 'prerelease' }).map((r) => r.repoId)).toEqual([2]);
    expect(filterRows(rows, { ...base, changeType: 'none' }).map((r) => r.repoId)).toEqual([3]);
  });

  it('不修改入参', () => {
    const before = rows.map((r) => r.repoId);
    filterRows(rows, { ...base, query: 'gamma' });
    expect(rows.map((r) => r.repoId)).toEqual(before);
  });
});

describe('selectors.sortRows', () => {
  const mk = (id: number, iso: string | null, starred: string | null, fullName: string, stars: number) => {
    const r = makeRepo(id, { fullName, stargazersCount: stars, starredAt: starred });
    const rel: ReleaseInfo = iso
      ? makeRel({ status: 'ok', latest: snap('v1.0.0', { publishedAt: iso }) })
      : makeRel({ status: 'none' });
    return { r, rel };
  };
  const items = [
    mk(1, '2026-12-01T00:00:00Z', '2026-01-01T00:00:00Z', 'b/zeta', 5),
    mk(2, null, null, 'a/alpha', 100),
    mk(3, '2026-12-20T00:00:00Z', '2026-03-01T00:00:00Z', 'c/Beta', 50),
    mk(4, '2026-12-10T00:00:00Z', '2026-02-01T00:00:00Z', 'a/gamma', 50),
  ];
  const repos = items.map((i) => i.r);
  const releases: Record<string, ReleaseInfo> = {};
  for (const i of items) releases[String(i.r.repoId)] = i.rel;
  const rows = buildRepoRows({ repos, releases, meta: {} });

  it('updatedAt desc：最新在前，空值永远最后', () => {
    expect(sortRows(rows, { key: 'updatedAt', dir: 'desc' }).map((r) => r.repoId)).toEqual([3, 4, 1, 2]);
  });

  it('updatedAt asc：空值仍然最后', () => {
    expect(sortRows(rows, { key: 'updatedAt', dir: 'asc' }).map((r) => r.repoId)).toEqual([1, 4, 3, 2]);
  });

  it('starredAt：空值永远最后', () => {
    expect(sortRows(rows, { key: 'starredAt', dir: 'desc' }).map((r) => r.repoId)).toEqual([3, 4, 1, 2]);
    expect(sortRows(rows, { key: 'starredAt', dir: 'asc' }).map((r) => r.repoId)).toEqual([1, 4, 3, 2]);
  });

  it('name：按 fullName 小写比较', () => {
    expect(sortRows(rows, { key: 'name', dir: 'asc' }).map((r) => r.fullName)).toEqual([
      'a/alpha',
      'a/gamma',
      'b/zeta',
      'c/Beta',
    ]);
    expect(sortRows(rows, { key: 'name', dir: 'desc' }).map((r) => r.fullName)).toEqual([
      'c/Beta',
      'b/zeta',
      'a/gamma',
      'a/alpha',
    ]);
  });

  it('stars：数值比较且稳定（并列保持原顺序）', () => {
    expect(sortRows(rows, { key: 'stars', dir: 'desc' }).map((r) => r.repoId)).toEqual([2, 3, 4, 1]);
    expect(sortRows(rows, { key: 'stars', dir: 'asc' }).map((r) => r.repoId)).toEqual([1, 3, 4, 2]);
  });

  it('返回新数组且不修改入参', () => {
    const before = rows.map((r) => r.repoId);
    const sorted = sortRows(rows, DEFAULT_SORT);
    expect(sorted).not.toBe(rows);
    expect(rows.map((r) => r.repoId)).toEqual(before);
  });
});

describe('selectors.summarizeRows', () => {
  it('统计 stable/prerelease/noRelease/failed/needsAttention', () => {
    const repos = [makeRepo(1), makeRepo(2), makeRepo(3), makeRepo(4), makeRepo(5)];
    const releases: Record<string, ReleaseInfo> = {
      '1': makeRel({ status: 'ok', latest: snap('v1.2.0') }),
      '2': makeRel({ status: 'ok', latest: snap('v2.0.0-beta.1', { prerelease: true }) }),
      '3': makeRel({ status: 'none' }),
      '4': makeRel({ status: 'error', errorCode: 'SERVER_ERROR' }),
      // 5 → pending 占位
    };
    const meta: Record<string, RepoMeta> = {
      '1': { repoId: 1, category: 'x', categorySource: 'auto', baselineVersion: 'v1.0.0', baselineSource: 'init', baselineInitialized: true, updatedAt: '' },
      '2': { repoId: 2, category: 'x', categorySource: 'auto', baselineVersion: 'v2.0.0', baselineSource: 'init', baselineInitialized: true, updatedAt: '' },
      '3': { repoId: 3, category: 'x', categorySource: 'auto', baselineVersion: 'v1.0.0', baselineSource: 'init', baselineInitialized: true, updatedAt: '' },
    };
    const rows = buildRepoRows({ repos, releases, meta });
    const s = summarizeRows(rows);
    expect(s.total).toBe(5);
    expect(s.stable).toBe(1);
    expect(s.prerelease).toBe(1);
    expect(s.noRelease).toBe(3);
    expect(s.failed).toBe(1);
    expect(s.needsAttention).toBe(1); // 仅 repo 1 为 behind（latest 1.2.0 > baseline 1.0.0）
    expect(s.stable + s.prerelease + s.noRelease).toBe(s.total);
  });

  it('空数组', () => {
    expect(summarizeRows([])).toEqual({ total: 0, stable: 0, prerelease: 0, noRelease: 0, failed: 0, needsAttention: 0 });
  });
});

describe('selectors.filterByMetric', () => {
  it('四种统计口径的筛选数量与 summarizeRows 完全一致，all 返回全量', () => {
    const repos = [makeRepo(1), makeRepo(2), makeRepo(3), makeRepo(4), makeRepo(5)];
    const releases: Record<string, ReleaseInfo> = {
      '1': makeRel({ status: 'ok', latest: snap('v1.2.0') }),
      '2': makeRel({ status: 'ok', latest: snap('v2.0.0-beta.1', { prerelease: true }) }),
      '3': makeRel({ status: 'none' }),
      '4': makeRel({ status: 'error', errorCode: 'SERVER_ERROR' }),
    };
    const meta: Record<string, RepoMeta> = {
      '1': { repoId: 1, category: 'x', categorySource: 'auto', baselineVersion: 'v1.0.0', baselineSource: 'init', baselineInitialized: true, updatedAt: '' },
      '2': { repoId: 2, category: 'x', categorySource: 'auto', baselineVersion: 'v2.0.0', baselineSource: 'init', baselineInitialized: true, updatedAt: '' },
      '3': { repoId: 3, category: 'x', categorySource: 'auto', baselineVersion: 'v1.0.0', baselineSource: 'init', baselineInitialized: true, updatedAt: '' },
    };
    const rows = buildRepoRows({ repos, releases, meta });
    const s = summarizeRows(rows);
    expect(filterByMetric(rows, 'all')).toHaveLength(s.total);
    expect(filterByMetric(rows, 'stable')).toHaveLength(s.stable);
    expect(filterByMetric(rows, 'prerelease')).toHaveLength(s.prerelease);
    expect(filterByMetric(rows, 'noRelease')).toHaveLength(s.noRelease);
    expect(filterByMetric(rows, 'attention')).toHaveLength(s.needsAttention);
    expect(filterByMetric(rows, 'attention').map((r) => r.repoId)).toEqual([1]);
    expect(filterByMetric(rows, 'stable').map((r) => r.repoId)).toEqual([1]);
    expect(filterByMetric(rows, 'prerelease').map((r) => r.repoId)).toEqual([2]);
    expect(filterByMetric(rows, 'noRelease').map((r) => r.repoId)).toEqual([3, 4, 5]);
  });

  it('空数组与非法口径兜底', () => {
    expect(filterByMetric([], 'stable')).toEqual([]);
    const rows = buildRepoRows({ repos: [makeRepo(1)], releases: {}, meta: {} });
    expect(filterByMetric(rows, 'unknown' as 'all')).toHaveLength(1);
  });
});

describe('selectors.buildRepoRows · 基线更新记录', () => {
  it('从 releases.history 匹配基线版本的更新记录；缺失时用 meta.baselineNotes 兜底', () => {
    const older = snap('v1.0.0', { releaseId: 1, body: '## v1.0.0\n首个版本' });
    const latest = snap('v1.2.0', { releaseId: 2, body: '## v1.2.0\n新增检索' });
    const rel = makeRel({ latest, latestStable: latest, history: [latest, older] });
    const meta: Record<string, RepoMeta> = {
      '1': { repoId: 1, category: 'x', categorySource: 'auto', baselineVersion: 'v1.0.0', baselineSource: 'manual', baselineInitialized: true, updatedAt: '' },
    };
    const [row] = buildRepoRows({ repos: [makeRepo(1)], releases: { '1': rel }, meta });
    expect(row?.baselineRelease?.tagName).toBe('v1.0.0');
    expect(row?.baselineNotes).toBe('## v1.0.0\n首个版本');
    expect(row?.latestRelease?.body).toBe('## v1.2.0\n新增检索');

    const fallback = buildRepoRows({
      repos: [makeRepo(1)],
      releases: { '1': makeRel({ latest }) },
      meta: {
        '1': { repoId: 1, category: 'x', categorySource: 'auto', baselineVersion: 'v1.0.0', baselineSource: 'manual', baselineInitialized: true, baselineNotes: '兜底说明', updatedAt: '' },
      },
    });
    expect(fallback[0]?.baselineNotes).toBe('兜底说明');
  });
});
