import { beforeEach, describe, expect, it } from 'vitest';
import { appError, err, ok, type Result } from '@/lib/errors';
import { classifyRepo } from '@/lib/classify';
import {
  DEFAULT_SETTINGS,
  loadMetaMap,
  loadProfile,
  loadReleases,
  loadRepos,
  loadSyncSummary,
  saveMetaMap,
  saveReleases,
  saveRepos,
  saveSession,
  saveSettings,
} from '@/lib/storage';
import { isSyncRunning, runSync, SYNC_CONCURRENCY } from '@/lib/sync';
import type { HttpRequestInit, HttpResponse } from '@/lib/platform';
import type { RepoMeta, SyncEvent, SyncResult } from '@/lib/types';
import {
  createFakePlatform,
  jsonResponse,
  releaseJson,
  starredItem,
  userJson,
  type FakePlatform,
  type FakeRepoInput,
  type HttpHandler,
} from '../helpers/fakes';

const TOKEN = 'gho_sync_test_token_not_real_000000';
const FIXED_MS = Date.parse('2026-12-24T03:00:00.000Z');
const FIXED_ISO = new Date(FIXED_MS).toISOString();
const now = (): number => FIXED_MS;

let fake: FakePlatform;

const ALPHA: FakeRepoInput = {
  id: 1,
  full_name: 'acme/alpha',
  pushed_at: '2026-12-20T00:00:00Z',
  language: 'TypeScript',
  topics: [],
  stargazers_count: 101,
  description: 'alpha repo',
};
const BETA: FakeRepoInput = {
  id: 2,
  full_name: 'acme/beta',
  pushed_at: '2026-12-19T00:00:00Z',
  language: 'Rust',
  topics: ['cli'],
  stargazers_count: 102,
  description: 'beta repo',
};
const GAMMA: FakeRepoInput = {
  id: 3,
  full_name: 'acme/gamma',
  pushed_at: '2026-12-18T00:00:00Z',
  language: 'Python',
  topics: [],
  stargazers_count: 103,
  description: 'gamma repo',
};

type RouteVal = HttpResponse | ((req: HttpRequestInit) => Result<HttpResponse> | Promise<Result<HttpResponse>>);

function resolve(v: RouteVal, req: HttpRequestInit): Result<HttpResponse> | Promise<Result<HttpResponse>> {
  return typeof v === 'function' ? v(req) : ok(v);
}

interface RouterOpts {
  repos?: FakeRepoInput[];
  user?: RouteVal;
  starred?: RouteVal;
  releases?: Record<string, RouteVal>;
}

function router(opts: RouterOpts = {}): HttpHandler {
  const user = opts.user ?? jsonResponse(200, userJson({ login: 'alice', id: 42, name: 'Alice' }));
  const starred = opts.starred ?? jsonResponse(200, (opts.repos ?? [ALPHA, BETA, GAMMA]).map(starredItem));
  const releases = opts.releases ?? {};
  return (req) => {
    if (req.url === 'https://api.github.com/user') return resolve(user, req);
    if (req.url.startsWith('https://api.github.com/user/starred')) return resolve(starred, req);
    const m = /^https:\/\/api\.github\.com\/repos\/([^/]+\/[^/]+)\/releases/.exec(req.url);
    if (m) {
      const key = m[1] as string;
      const r = releases[key];
      if (r === undefined) return err(appError('UNKNOWN', { message: `unexpected release request: ${req.url}` }));
      return resolve(r, req);
    }
    return err(appError('UNKNOWN', { message: `unexpected url: ${req.url}` }));
  };
}

function releasesUrl(fullName: string, withPrerelease: boolean): string {
  return withPrerelease
    ? `https://api.github.com/repos/${fullName}/releases?per_page=100&page=1`
    : `https://api.github.com/repos/${fullName}/releases/latest`;
}

function defaultReleasePlans(withPrerelease = true): Record<string, RouteVal> {
  if (!withPrerelease) {
    return {
      'acme/alpha': jsonResponse(200, releaseJson({ id: 11, tag_name: 'v1.2.0', published_at: '2026-12-10T00:00:00Z' })),
      'acme/beta': jsonResponse(404, { message: 'Not Found' }),
      'acme/gamma': jsonResponse(404, { message: 'Not Found' }),
    };
  }
  return {
    'acme/alpha': jsonResponse(200, [
      releaseJson({ id: 11, tag_name: 'v1.2.0', published_at: '2026-12-10T00:00:00Z' }),
      releaseJson({ id: 10, tag_name: 'v1.1.0', published_at: '2026-12-01T00:00:00Z' }),
    ]),
    'acme/beta': jsonResponse(200, [
      releaseJson({ id: 21, tag_name: 'v2.0.0-rc.1', published_at: '2026-12-12T00:00:00Z', prerelease: true }),
    ]),
    'acme/gamma': jsonResponse(200, []),
  };
}

async function seedSession(): Promise<void> {
  await saveSession({
    token: TOKEN,
    tokenType: 'oauth',
    scope: 'read:user',
    obtainedAt: '2026-12-01T00:00:00.000Z',
    login: 'alice',
    githubUserId: 42,
  });
}

async function run(events: SyncEvent[] = [], opts: { mode?: 'full' | 'incremental'; signal?: AbortSignal } = {}) {
  return runSync({
    now,
    onEvent: (e) => events.push(e),
    ...(opts.mode ? { mode: opts.mode } : {}),
    ...(opts.signal ? { signal: opts.signal } : {}),
  });
}

function releaseCalls(): HttpRequestInit[] {
  return fake.httpCalls.filter((c) => /\/releases(\/latest|\?)/.test(c.url));
}

beforeEach(() => {
  fake = createFakePlatform();
});

describe('runSync · 首次同步（全量对账 + 增量跳过 + 基线初始化）', () => {
  it('无会话 → error UNAUTHORIZED，不发请求、不落盘', async () => {
    const res = await run();
    expect(res.phase).toBe('error');
    expect(res.error?.code).toBe('UNAUTHORIZED');
    expect(res.persisted).toBe(false);
    expect(fake.httpCalls).toHaveLength(0);
    expect(fake.plain.map.size).toBe(0);
  });

  it('首次同步 3 仓：全部抓取、基线初始化 2、事件顺序完整、落盘 5 个键', async () => {
    await seedSession();
    fake.setFallback(router({ releases: defaultReleasePlans(true) }));
    const events: SyncEvent[] = [];
    const res = await run(events);

    expect(res.phase).toBe('success');
    expect(res.mode).toBe('incremental');
    expect(res.error).toBeNull();
    expect(res.persisted).toBe(true);
    expect(res.startedAt).toBe(FIXED_ISO);
    expect(res.finishedAt).toBe(FIXED_ISO);
    expect(res.totalStarred).toBe(3);
    expect(res.added).toBe(3);
    expect(res.removed).toBe(0);
    expect(res.kept).toBe(0);
    expect(res.fetched).toBe(3);
    expect(res.succeeded).toBe(3);
    expect(res.failed).toBe(0);
    expect(res.skipped).toBe(0);
    expect(res.baselineInitialized).toBe(2);

    // 事件序列
    expect(events.map((e) => e.type)).toEqual([
      'sync:start',
      'sync:profile',
      'sync:reconcile',
      'sync:progress',
      'sync:progress',
      'sync:progress',
      'sync:done',
    ]);
    const start = events[0];
    expect(start).toEqual({ type: 'sync:start', at: FIXED_ISO, mode: 'incremental' });
    const profile = events[1];
    if (profile?.type === 'sync:profile') expect(profile.profile.login).toBe('alice');
    const rec = events[2];
    expect(rec).toEqual({
      type: 'sync:reconcile',
      totalStarred: 3,
      added: 3,
      removed: 0,
      toFetch: 3,
      skipped: 0,
    });
    const progress = events.filter((e): e is Extract<SyncEvent, { type: 'sync:progress' }> => e.type === 'sync:progress');
    expect(progress.map((p) => p.completed)).toEqual([1, 2, 3]);
    expect(progress.map((p) => p.total)).toEqual([3, 3, 3]);
    // 执行顺序：added 内按 fullName 升序
    expect(progress.map((p) => p.repoFullName)).toEqual(['acme/alpha', 'acme/beta', 'acme/gamma']);
    expect(progress.map((p) => p.outcome)).toEqual(['ok', 'ok', 'none']);
    const done = events[events.length - 1];
    expect(done?.type).toBe('sync:done');
    if (done?.type === 'sync:done') expect(done.result).toEqual(res);

    // 请求形状：GET /user → GET /user/starred → 3 × releases
    expect(fake.httpCalls[0]?.url).toBe('https://api.github.com/user');
    expect(fake.httpCalls[0]?.headers?.Authorization).toBe(`Bearer ${TOKEN}`);
    expect(fake.httpCalls[0]?.headers?.['User-Agent']).toBe('starCheck');
    expect(fake.httpCalls[1]?.url).toBe('https://api.github.com/user/starred?per_page=100&page=1');
    expect(fake.httpCalls[1]?.headers?.Accept).toBe('application/vnd.github.star+json');
    expect(releaseCalls().map((c) => c.url).sort()).toEqual(
      [
        releasesUrl('acme/alpha', true),
        releasesUrl('acme/beta', true),
        releasesUrl('acme/gamma', true),
      ].sort(),
    );
    expect(fake.pendingCount()).toBe(0);

    // 落盘
    const repos = await loadRepos();
    expect(repos.map((r) => r.fullName)).toEqual(['acme/alpha', 'acme/beta', 'acme/gamma']);
    const releases = await loadReleases();
    expect(releases['1']?.status).toBe('ok');
    expect(releases['1']?.latest?.tagName).toBe('v1.2.0');
    expect(releases['1']?.basedOnPushedAt).toBe('2026-12-20T00:00:00Z');
    expect(releases['1']?.includePrerelease).toBe(true);
    // includePrerelease=true 时 beta 的最新即预发布版，同时保留 latestStable=null
    expect(releases['2']?.latest?.tagName).toBe('v2.0.0-rc.1');
    expect(releases['2']?.latestStable).toBeNull();
    expect(releases['3']?.status).toBe('none');
    expect(releases['3']?.latest).toBeNull();
    expect(releases['3']?.basedOnPushedAt).toBe('2026-12-18T00:00:00Z');

    const meta = await loadMetaMap();
    expect(meta['1']).toMatchObject({
      repoId: 1,
      baselineVersion: 'v1.2.0',
      baselineSource: 'init',
      baselineInitialized: true,
      categorySource: 'auto',
    });
    expect(meta['2']).toMatchObject({ baselineVersion: 'v2.0.0-rc.1', baselineSource: 'init', baselineInitialized: true });
    // gamma 无 Release → 基线未初始化
    expect(meta['3']).toMatchObject({ baselineVersion: null, baselineSource: 'unset', baselineInitialized: false });
    expect(meta['1']?.category).toBe(classifyRepo(repos[0]!));

    const savedProfile = await loadProfile();
    expect(savedProfile?.login).toBe('alice');
    const summary = await loadSyncSummary();
    expect(summary).toEqual({ lastSuccessAt: FIXED_ISO, lastAttemptAt: FIXED_ISO, lastPhase: 'success' });
  });

  it('第二次同步无变化（增量）→ 全部跳过，不发 Release 请求，结果 success/skipped=3', async () => {
    await seedSession();
    fake.setFallback(router({ releases: defaultReleasePlans(true) }));
    const first = await run();
    expect(first.phase).toBe('success');
    const callsAfterFirst = fake.httpCalls.length;
    expect(callsAfterFirst).toBe(5);

    fake.setFallback(router({ releases: {} })); // 若仍发 Release 请求会得到 UNKNOWN → failed
    const events: SyncEvent[] = [];
    const second = await run(events);
    expect(second.phase).toBe('success');
    expect(second.fetched).toBe(0);
    expect(second.skipped).toBe(3);
    expect(second.succeeded).toBe(0);
    expect(second.failed).toBe(0);
    expect(second.baselineInitialized).toBe(0);
    expect(second.added).toBe(0);
    expect(second.removed).toBe(0);
    expect(second.kept).toBe(3);
    expect(fake.httpCalls.length).toBe(callsAfterFirst + 2);
    const rec = events.find((e) => e.type === 'sync:reconcile');
    expect(rec).toEqual({ type: 'sync:reconcile', totalStarred: 3, added: 0, removed: 0, toFetch: 0, skipped: 3 });
    expect(events.some((e) => e.type === 'sync:progress')).toBe(false);
  });

  it('仅 pushedAt 变化的仓库被重抓；其余保持 skipped', async () => {
    await seedSession();
    fake.setFallback(router({ releases: defaultReleasePlans(true) }));
    await run();

    const betaNew: FakeRepoInput = { ...BETA, pushed_at: '2026-12-23T00:00:00Z' };
    fake.setFallback(
      router({
        repos: [ALPHA, betaNew, GAMMA],
        releases: {
          'acme/beta': jsonResponse(200, [
            releaseJson({ id: 22, tag_name: 'v2.1.0', published_at: '2026-12-23T01:00:00Z' }),
          ]),
        },
      }),
    );
    const res = await run();
    expect(res.phase).toBe('success');
    expect(res.fetched).toBe(1);
    expect(res.skipped).toBe(2);
    expect(res.added).toBe(0);
    expect(res.baselineInitialized).toBe(0);
    const releases = await loadReleases();
    expect(releases['2']?.latest?.tagName).toBe('v2.1.0');
    expect(releases['2']?.basedOnPushedAt).toBe('2026-12-23T00:00:00Z');
    // alpha 未被重抓，保持旧数据
    expect(releases['1']?.basedOnPushedAt).toBe('2026-12-20T00:00:00Z');
    // 已有基线不被覆盖（仍是最初初始化时的 v2.0.0-rc.1）
    const meta = await loadMetaMap();
    expect(meta['2']?.baselineVersion).toBe('v2.0.0-rc.1');
    expect(meta['2']?.baselineSource).toBe('init');
  });

  it('status=none 的仓库：pushedAt 变才重抓，不变则跳过', async () => {
    await seedSession();
    fake.setFallback(router({ releases: defaultReleasePlans(true) }));
    await run();

    // gamma 仍为 none 且 pushedAt 未变 → 跳过
    fake.setFallback(router({ releases: {} }));
    const r1 = await run();
    expect(r1.fetched).toBe(0);
    expect(r1.skipped).toBe(3);

    // gamma pushedAt 变化 → 重抓（此时出现了 Release）
    const gammaNew: FakeRepoInput = { ...GAMMA, pushed_at: '2026-12-23T05:00:00Z' };
    fake.setFallback(
      router({
        repos: [ALPHA, BETA, gammaNew],
        releases: {
          'acme/gamma': jsonResponse(200, [
            releaseJson({ id: 31, tag_name: 'v3.0.0', published_at: '2026-12-23T06:00:00Z' }),
          ]),
        },
      }),
    );
    const r2 = await run();
    expect(r2.fetched).toBe(1);
    expect(r2.skipped).toBe(2);
    expect(r2.baselineInitialized).toBe(1);
    const releases = await loadReleases();
    expect(releases['3']?.status).toBe('ok');
    expect(releases['3']?.latest?.tagName).toBe('v3.0.0');
    const meta = await loadMetaMap();
    expect(meta['3']).toMatchObject({ baselineVersion: 'v3.0.0', baselineSource: 'init', baselineInitialized: true });
  });

  it('切换 includePrerelease（true→false）→ 已 ok 的仓库全部重抓，并用 /releases/latest；已初始化基线不被覆盖', async () => {
    await seedSession();
    fake.setFallback(router({ releases: defaultReleasePlans(true) }));
    await run();

    await saveSettings({ ...DEFAULT_SETTINGS, includePrerelease: false });
    fake.setFallback(router({ releases: defaultReleasePlans(false) }));
    const res = await run();
    expect(res.phase).toBe('success');
    // alpha/beta 为 ok → includePrerelease 变化触发重抓；gamma 为 none 且 pushedAt 未变 → 仍跳过
    expect(res.fetched).toBe(2);
    expect(res.skipped).toBe(1);
    const urls = releaseCalls().map((c) => c.url);
    expect(urls).toContain(releasesUrl('acme/alpha', false));
    expect(urls).toContain(releasesUrl('acme/beta', false));
    expect(urls).not.toContain(releasesUrl('acme/gamma', false));
    expect(urls.filter((u) => u.endsWith('/releases/latest'))).toHaveLength(2);

    const releases = await loadReleases();
    expect(releases['1']?.includePrerelease).toBe(false);
    expect(releases['1']?.latest?.tagName).toBe('v1.2.0');
    expect(releases['2']?.status).toBe('none');
    // gamma 未被重抓：保留第一次的 includePrerelease 标记与 none 状态
    expect(releases['3']?.includePrerelease).toBe(true);
    expect(releases['3']?.status).toBe('none');
    // beta 的基线仍是最初初始化的 v2.0.0-rc.1
    const meta = await loadMetaMap();
    expect(meta['2']).toMatchObject({ baselineVersion: 'v2.0.0-rc.1', baselineSource: 'init', baselineInitialized: true });
    expect(res.baselineInitialized).toBe(0);
  });

  it('opts.includePrerelease 覆盖 settings', async () => {
    await seedSession();
    await saveSettings({ ...DEFAULT_SETTINGS, includePrerelease: true });
    fake.setFallback(router({ releases: defaultReleasePlans(false) }));
    const res = await runSync({ now, includePrerelease: false });
    expect(res.phase).toBe('success');
    expect(releaseCalls().every((c) => c.url.endsWith('/releases/latest'))).toBe(true);
  });
});

describe('runSync · 对账（取消 Star 清理）', () => {
  it('取消 Star 的仓库从 repos/releases/meta 全部移除；孤儿键一并删除', async () => {
    await seedSession();
    // 预置：repos 含 4 个仓库；releases/meta 含 4 个 + 一个不属于任何 starred 的孤儿键 99
    const repos4: FakeRepoInput[] = [ALPHA, BETA, GAMMA, { ...ALPHA, id: 4, full_name: 'acme/delta' }];
    fake.setFallback(
      router({ repos: repos4, releases: { ...defaultReleasePlans(true), 'acme/delta': jsonResponse(200, []) } }),
    );
    const first = await run();
    expect(first.phase).toBe('success');
    expect(first.added).toBe(4);

    const releasesBefore = await loadReleases();
    const metaBefore = await loadMetaMap();
    releasesBefore['99'] = {
      status: 'none',
      latest: null,
      latestStable: null,
      latestPrerelease: null,
      fetchedAt: null,
      includePrerelease: true,
      basedOnPushedAt: null,
      errorCode: null,
    };
    metaBefore['99'] = {
      repoId: 99,
      category: '未分类',
      categorySource: 'auto',
      baselineVersion: null,
      baselineSource: 'unset',
      baselineInitialized: false,
      updatedAt: FIXED_ISO,
    };
    await saveReleases(releasesBefore);
    await saveMetaMap(metaBefore);

    // 第二次：delta(4) 与 99 都不在 starred 中
    fake.setFallback(router({ repos: [ALPHA, BETA, GAMMA], releases: {} }));
    const events: SyncEvent[] = [];
    const res = await run(events);
    expect(res.phase).toBe('success');
    expect(res.totalStarred).toBe(3);
    expect(res.removed).toBe(1);
    expect(res.added).toBe(0);
    expect(res.kept).toBe(3);
    expect(res.fetched).toBe(0);
    const rec = events.find((e) => e.type === 'sync:reconcile');
    expect(rec).toMatchObject({ totalStarred: 3, added: 0, removed: 1, toFetch: 0, skipped: 3 });

    const repos = await loadRepos();
    expect(repos.map((r) => r.repoId)).toEqual([1, 2, 3]);
    const releases = await loadReleases();
    expect(Object.keys(releases).sort()).toEqual(['1', '2', '3']);
    const meta = await loadMetaMap();
    expect(Object.keys(meta).sort()).toEqual(['1', '2', '3']);
  });

  it('全量清空 Star（starred 为空数组）→ repos/releases/meta 均清空，meta 无键', async () => {
    await seedSession();
    fake.setFallback(router({ repos: [ALPHA], releases: { 'acme/alpha': jsonResponse(200, [releaseJson('v1.0.0', 9)]) } }));
    await run();
    fake.setFallback(router({ repos: [], releases: {} }));
    const res = await run();
    expect(res.phase).toBe('success');
    expect(res.totalStarred).toBe(0);
    expect(res.removed).toBe(1);
    expect(res.fetched).toBe(0);
    expect(await loadRepos()).toEqual([]);
    expect(await loadReleases()).toEqual({});
    expect(await loadMetaMap()).toEqual({});
  });
});

describe('runSync · 手动元数据保护', () => {
  it('手动分类与手动基线永不被同步覆盖；auto 分类每次重算', async () => {
    await seedSession();
    const stale: RepoMeta = {
      repoId: 1,
      category: '安全与网络',
      categorySource: 'manual',
      baselineVersion: 'v0.1.0',
      baselineSource: 'manual',
      baselineInitialized: true,
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    const autoStale: RepoMeta = {
      repoId: 2,
      category: '未分类',
      categorySource: 'auto',
      baselineVersion: null,
      baselineSource: 'unset',
      baselineInitialized: false,
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    const seedRepos = [ALPHA, BETA, GAMMA].map((r) => ({
      repoId: r.id,
      fullName: r.full_name,
      owner: r.full_name.split('/')[0] as string,
      name: r.full_name.split('/')[1] as string,
      description: r.description ?? null,
      htmlUrl: `https://github.com/${r.full_name}`,
      language: r.language ?? null,
      topics: r.topics ?? [],
      stargazersCount: r.stargazers_count ?? 0,
      archived: false,
      fork: false,
      isPrivate: false,
      defaultBranch: 'main',
      pushedAt: r.pushed_at ?? null,
      starredAt: '2026-01-01T00:00:00Z',
    }));
    await saveRepos(seedRepos);
    await saveMetaMap({ '1': stale, '2': autoStale });

    fake.setFallback(router({ releases: defaultReleasePlans(true) }));
    const res = await run();
    expect(res.phase).toBe('success');
    expect(res.baselineInitialized).toBe(1); // 只有 gamma(3) 新初始化

    const meta = await loadMetaMap();
    expect(meta['1']).toEqual(stale);
    expect(meta['2']?.categorySource).toBe('auto');
    expect(meta['2']?.category).toBe(classifyRepo(seedRepos[1]!));
    expect(meta['2']?.category).not.toBe('未分类');
    expect(meta['2']).toMatchObject({
      baselineVersion: 'v2.0.0-rc.1',
      baselineSource: 'init',
      baselineInitialized: true,
    });
    expect(meta['3']?.baselineInitialized).toBe(false);
  });
});

describe('runSync · 失败语义（原子性 / 部分落盘 / 单仓失败）', () => {
  it('阶段 A：GET /user 401 → error UNAUTHORIZED，persisted=false，0 写入', async () => {
    await seedSession();
    fake.setFallback(router({ user: jsonResponse(401, { message: 'Bad credentials' }) }));
    const res = await run();
    expect(res.phase).toBe('error');
    expect(res.error?.code).toBe('UNAUTHORIZED');
    expect(res.persisted).toBe(false);
    expect(res.totalStarred).toBe(0);
    expect(fake.httpCalls).toHaveLength(1);
    expect(await loadRepos()).toEqual([]);
    expect(fake.plain.map.has('sc.v1.repos')).toBe(false);
    expect(fake.plain.map.has('sc.v1.sync')).toBe(false);
  });

  it('阶段 B：GET /user/starred 500 → error SERVER_ERROR，persisted=false，不覆盖已有数据', async () => {
    await seedSession();
    fake.setFallback(router({ releases: defaultReleasePlans(true) }));
    await run();
    const snapshotRepos = fake.plain.map.get('sc.v1.repos');
    const snapshotReleases = fake.plain.map.get('sc.v1.releases');
    const snapshotMeta = fake.plain.map.get('sc.v1.meta');
    const snapshotSync = fake.plain.map.get('sc.v1.sync');

    fake.setFallback(router({ starred: jsonResponse(500, { message: 'boom' }) }));
    const res = await run();
    expect(res.phase).toBe('error');
    expect(res.error?.code).toBe('SERVER_ERROR');
    expect(res.persisted).toBe(false);
    expect(fake.httpCalls.filter((c) => /\/releases/.test(c.url))).toHaveLength(3); // 未进入抓取阶段
    expect(fake.plain.map.get('sc.v1.repos')).toBe(snapshotRepos);
    expect(fake.plain.map.get('sc.v1.releases')).toBe(snapshotReleases);
    expect(fake.plain.map.get('sc.v1.meta')).toBe(snapshotMeta);
    expect(fake.plain.map.get('sc.v1.sync')).toBe(snapshotSync);
  });

  it('阶段 B：starred 返回非数组 → error INVALID_RESPONSE，不落盘', async () => {
    await seedSession();
    fake.setFallback(router({ starred: jsonResponse(200, { message: 'not an array' }) }));
    const res = await run();
    expect(res.phase).toBe('error');
    expect(res.error?.code).toBe('INVALID_RESPONSE');
    expect(res.persisted).toBe(false);
  });

  it('阶段 D：Release 请求 401 → error UNAUTHORIZED，全量不落盘（已有 ok 数据保持原样）', async () => {
    await seedSession();
    fake.setFallback(router({ releases: defaultReleasePlans(true) }));
    await run();
    const snapshotRepos = fake.plain.map.get('sc.v1.repos');
    const snapshotReleases = fake.plain.map.get('sc.v1.releases');
    const snapshotMeta = fake.plain.map.get('sc.v1.meta');
    const snapshotSync = fake.plain.map.get('sc.v1.sync');

    // pushedAt 全部变化，强制重抓；所有 Release 请求都 401
    const changed = [ALPHA, BETA, GAMMA].map((r) => ({ ...r, pushed_at: '2026-12-23T00:00:00Z' }));
    const unauthorized: RouteVal = jsonResponse(401, { message: 'Bad credentials' });
    fake.setFallback(
      router({
        repos: changed,
        releases: { 'acme/alpha': unauthorized, 'acme/beta': unauthorized, 'acme/gamma': unauthorized },
      }),
    );
    const events: SyncEvent[] = [];
    const res = await run(events);
    expect(res.phase).toBe('error');
    expect(res.error?.code).toBe('UNAUTHORIZED');
    expect(res.persisted).toBe(false);
    expect(res.fetched).toBe(3);
    expect(fake.plain.map.get('sc.v1.repos')).toBe(snapshotRepos);
    expect(fake.plain.map.get('sc.v1.releases')).toBe(snapshotReleases);
    expect(fake.plain.map.get('sc.v1.meta')).toBe(snapshotMeta);
    expect(fake.plain.map.get('sc.v1.sync')).toBe(snapshotSync);
    // 401 是致命错误，不写 error 占位、不发 sync:rate-limit
    const done = events[events.length - 1];
    expect(done?.type).toBe('sync:done');
    expect(events.some((e) => e.type === 'sync:rate-limit')).toBe(false);
  });

  it('限流致命（403 + x-ratelimit-remaining=0）→ partial 落盘：成功部分写入，限流仓写 error 占位，sync:rate-limit 一次', async () => {
    await seedSession();
    const resetEpoch = Math.floor(Date.parse('2026-12-24T04:00:00.000Z') / 1000);
    fake.setFallback(
      router({
        releases: {
          'acme/alpha': jsonResponse(200, [releaseJson({ id: 11, tag_name: 'v1.2.0' })]),
          'acme/beta': jsonResponse(
            403,
            { message: 'API rate limit exceeded' },
            { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(resetEpoch) },
          ),
          'acme/gamma': jsonResponse(200, []),
        },
      }),
    );
    const events: SyncEvent[] = [];
    const res = await run(events);

    expect(res.phase).toBe('partial');
    expect(res.persisted).toBe(true);
    expect(res.error?.code).toBe('RATE_LIMITED');
    expect(res.error?.retryAfterAt).toBe('2026-12-24T04:00:00.000Z');
    expect(res.succeeded).toBe(2);
    expect(res.failed).toBe(0); // 致命限流不计入 failed

    const releases = await loadReleases();
    expect(releases['1']?.status).toBe('ok');
    expect(releases['3']?.status).toBe('none');
    expect(releases['2']?.status).toBe('error');
    expect(releases['2']?.errorCode).toBe('RATE_LIMITED');
    expect(releases['2']?.latest).toBeNull();

    const repos = await loadRepos();
    expect(repos).toHaveLength(3);
    const summary = await loadSyncSummary();
    expect(summary.lastPhase).toBe('partial');
    expect(summary.lastSuccessAt).toBe(FIXED_ISO);

    const rl = events.filter((e) => e.type === 'sync:rate-limit');
    expect(rl).toHaveLength(1);
    if (rl[0]?.type === 'sync:rate-limit') {
      expect(rl[0].retryAfterAt).toBe('2026-12-24T04:00:00.000Z');
      expect(rl[0].error.code).toBe('RATE_LIMITED');
    }
    const done = events[events.length - 1];
    if (done?.type === 'sync:done') expect(done.result).toEqual(res);
  });

  it('限流致命不覆盖既有 ok 数据；既有 error 占位被替换为最新错误码', async () => {
    await seedSession();
    // 预置：repo1 已有 ok；repo2 已有 error（SERVER_ERROR）；repo3 无数据
    await saveRepos([
      {
        repoId: 1,
        fullName: 'acme/alpha',
        owner: 'acme',
        name: 'alpha',
        description: null,
        htmlUrl: 'https://github.com/acme/alpha',
        language: 'TypeScript',
        topics: [],
        stargazersCount: 1,
        archived: false,
        fork: false,
        isPrivate: false,
        defaultBranch: 'main',
        pushedAt: '2026-12-20T00:00:00Z',
        starredAt: null,
      },
    ]);
    const okInfo = {
      status: 'ok' as const,
      latest: {
        releaseId: 11,
        tagName: 'v1.2.0',
        title: 'v1.2.0',
        htmlUrl: 'https://github.com/acme/alpha/releases/tag/v1.2.0',
        publishedAt: '2026-12-10T00:00:00Z',
        createdAt: '2026-12-10T00:00:00Z',
        prerelease: false,
      },
      latestStable: null,
      latestPrerelease: null,
      fetchedAt: '2026-12-20T01:00:00Z',
      includePrerelease: true,
      basedOnPushedAt: '2026-12-20T00:00:00Z',
      errorCode: null,
    };
    const errInfo = {
      status: 'error' as const,
      latest: null,
      latestStable: null,
      latestPrerelease: null,
      fetchedAt: null,
      includePrerelease: true,
      basedOnPushedAt: null,
      errorCode: 'SERVER_ERROR' as const,
    };
    await saveReleases({ '1': okInfo, '2': errInfo });
    await saveMetaMap({});

    const limited = jsonResponse(
      403,
      { message: 'API rate limit exceeded' },
      { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1900000000' },
    );
    fake.setFallback(
      router({
        releases: { 'acme/alpha': limited, 'acme/beta': limited, 'acme/gamma': limited },
      }),
    );
    const res = await run();
    expect(res.phase).toBe('partial');
    expect(res.persisted).toBe(true);
    const releases = await loadReleases();
    // 已有 ok：不被覆盖
    expect(releases['1']).toEqual(okInfo);
    // 已有 error：替换为最新错误码
    expect(releases['2']?.status).toBe('error');
    expect(releases['2']?.errorCode).toBe('RATE_LIMITED');
    // 无既有数据：写 error 占位
    expect(releases['3']?.status).toBe('error');
    expect(releases['3']?.errorCode).toBe('RATE_LIMITED');
  });

  it('单仓失败（500）→ partial，其余成功；失败仓写 error 占位，不计入 succeeded', async () => {
    await seedSession();
    fake.setFallback(
      router({
        releases: {
          'acme/alpha': jsonResponse(200, [releaseJson({ id: 11, tag_name: 'v1.2.0' })]),
          'acme/beta': jsonResponse(500, { message: 'boom' }),
          'acme/gamma': jsonResponse(200, []),
        },
      }),
    );
    const events: SyncEvent[] = [];
    const res = await run(events);
    expect(res.phase).toBe('partial');
    expect(res.error).toBeNull();
    expect(res.persisted).toBe(true);
    expect(res.succeeded).toBe(2);
    expect(res.failed).toBe(1);
    expect(res.fetched).toBe(3);
    expect(res.baselineInitialized).toBe(1); // 仅 alpha

    const releases = await loadReleases();
    expect(releases['2']?.status).toBe('error');
    expect(releases['2']?.errorCode).toBe('SERVER_ERROR');
    expect(releases['2']?.fetchedAt).toBeNull();
    expect(releases['2']?.includePrerelease).toBe(true);
    const summary = await loadSyncSummary();
    expect(summary.lastPhase).toBe('partial');
    expect(summary.lastSuccessAt).toBe(FIXED_ISO);

    const progress = events.filter((e): e is Extract<SyncEvent, { type: 'sync:progress' }> => e.type === 'sync:progress');
    const failedEv = progress.find((p) => p.repoFullName === 'acme/beta');
    expect(failedEv).toMatchObject({ outcome: 'error', errorCode: 'SERVER_ERROR', failed: 1 });
    // 后续 progress 的 failed 单调累计
    expect(progress[progress.length - 1]?.failed).toBe(1);
  });

  it('单仓失败不覆盖既有 ok 数据（下一次同步仍会重抓）', async () => {
    await seedSession();
    fake.setFallback(router({ releases: defaultReleasePlans(true) }));
    await run();
    const before = await loadReleases();

    const changed = [ALPHA, BETA, GAMMA].map((r) => ({ ...r, pushed_at: '2026-12-23T00:00:00Z' }));
    fake.setFallback(
      router({
        repos: changed,
        releases: {
          'acme/alpha': jsonResponse(500, { message: 'boom' }),
          'acme/beta': jsonResponse(500, { message: 'boom' }),
          'acme/gamma': jsonResponse(500, { message: 'boom' }),
        },
      }),
    );
    const res = await run();
    expect(res.phase).toBe('partial');
    expect(res.failed).toBe(3);
    const after = await loadReleases();
    expect(after['1']).toEqual(before['1']);
    expect(after['2']).toEqual(before['2']);
    expect(after['3']).toEqual(before['3']);
    // 下次（即使 pushedAt 不变）仍会重抓失败过的仓库 —— 由 basedOnPushedAt 未更新保证
    expect(after['1']?.basedOnPushedAt).toBe('2026-12-20T00:00:00Z');
  });

  it('成功但本地写入失败 → persisted=false、error=STORAGE_ERROR', async () => {
    await seedSession();
    fake.setFallback(router({ releases: defaultReleasePlans(true) }));
    fake.plain.failOnSet = true;
    const res = await run();
    expect(res.phase).toBe('success');
    expect(res.persisted).toBe(false);
    expect(res.error?.code).toBe('STORAGE_ERROR');
    fake.plain.failOnSet = false;
  });
});

describe('runSync · 取消 / 全量 / 并发互斥 / 并发度', () => {
  it('已取消的 signal → cancelled，0 写入', async () => {
    await seedSession();
    fake.setFallback(router({ releases: defaultReleasePlans(true) }));
    const ac = new AbortController();
    ac.abort();
    const res = await run([], { signal: ac.signal });
    expect(res.phase).toBe('cancelled');
    expect(res.error?.code).toBe('CANCELLED');
    expect(res.persisted).toBe(false);
    expect(await loadRepos()).toEqual([]);
    expect(fake.plain.map.has('sc.v1.repos')).toBe(false);
  });

  it('抓取中途取消 → cancelled，不落盘（即便已有部分成功抓取结果）', async () => {
    await seedSession();
    const ac = new AbortController();
    fake.setFallback(
      router({
        releases: {
          'acme/alpha': jsonResponse(200, [releaseJson({ id: 11, tag_name: 'v1.2.0' })]),
          'acme/beta': () => {
            ac.abort();
            return err(appError('CANCELLED'));
          },
          'acme/gamma': () => {
            ac.abort();
            return err(appError('CANCELLED'));
          },
        },
      }),
    );
    const events: SyncEvent[] = [];
    const res = await run(events, { signal: ac.signal });
    expect(res.phase).toBe('cancelled');
    expect(res.error?.code).toBe('CANCELLED');
    expect(res.persisted).toBe(false);
    expect(fake.plain.map.has('sc.v1.repos')).toBe(false);
    expect(fake.plain.map.has('sc.v1.releases')).toBe(false);
    expect(fake.plain.map.has('sc.v1.meta')).toBe(false);
    expect(fake.plain.map.has('sc.v1.sync')).toBe(false);
    const done = events[events.length - 1];
    if (done?.type === 'sync:done') expect(done.result.phase).toBe('cancelled');
  });

  it('mode=full → 即使无变化也重抓全部仓库', async () => {
    await seedSession();
    fake.setFallback(router({ releases: defaultReleasePlans(true) }));
    await run();
    fake.setFallback(router({ releases: defaultReleasePlans(true) }));
    const res = await run([], { mode: 'full' });
    expect(res.mode).toBe('full');
    expect(res.phase).toBe('success');
    expect(res.fetched).toBe(3);
    expect(res.skipped).toBe(0);
    expect(res.baselineInitialized).toBe(0);
  });

  it('并发互斥：同步进行中再次调用 → error SYNC_BUSY，不发请求不改数据', async () => {
    await seedSession();
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    fake.setFallback(
      router({
        user: async (req) => {
          void req;
          await gate;
          return ok(jsonResponse(200, userJson({ login: 'alice', id: 42 })));
        },
        releases: defaultReleasePlans(true),
      }),
    );
    const p1 = run();
    // 让第一个同步进入"等待 /user"
    await new Promise((r) => setTimeout(r, 0));
    expect(isSyncRunning()).toBe(true);
    expect(fake.httpCalls).toHaveLength(1);
    const callsBefore = fake.httpCalls.length;
    const busy = await run();
    expect(busy.phase).toBe('error');
    expect(busy.error?.code).toBe('SYNC_BUSY');
    expect(busy.persisted).toBe(false);
    expect(fake.httpCalls).toHaveLength(callsBefore);

    release();
    try {
      const r1 = await p1;
      expect(r1.phase).toBe('success');
      expect(isSyncRunning()).toBe(false);
    } finally {
      release();
    }
  });

  it('并发度不超过 SYNC_CONCURRENCY（4）', async () => {
    await seedSession();
    const repos: FakeRepoInput[] = Array.from({ length: 10 }, (_, i) => ({
      id: 100 + i,
      full_name: `acme/r${String(i).padStart(2, '0')}`,
      pushed_at: '2026-12-20T00:00:00Z',
      language: 'TypeScript',
      topics: [],
    }));
    const releases: Record<string, RouteVal> = {};
    for (const r of repos) releases[r.full_name] = jsonResponse(200, [releaseJson({ id: 500 + r.id, tag_name: 'v1.0.0' })]);
    fake.setFallback(router({ repos, releases }));

    let inFlight = 0;
    let maxInFlight = 0;
    const realHttp = fake.adapter.http.bind(fake.adapter);
    // 包一层以观测同时在飞的 Release 请求数
    fake.adapter.http = async (req: HttpRequestInit) => {
      if (/\/releases/.test(req.url)) {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
      }
      const r = await realHttp(req);
      if (/\/releases/.test(req.url)) inFlight -= 1;
      return r;
    };

    const res = await run();
    expect(res.phase).toBe('success');
    expect(res.fetched).toBe(10);
    expect(res.succeeded).toBe(10);
    expect(maxInFlight).toBeLessThanOrEqual(SYNC_CONCURRENCY);
    expect(maxInFlight).toBeLessThanOrEqual(4);
    expect(maxInFlight).toBeGreaterThanOrEqual(1);
  });

  it('onEvent 回调抛错不影响同步', async () => {
    await seedSession();
    fake.setFallback(router({ releases: defaultReleasePlans(true) }));
    const res = await runSync({
      now,
      onEvent: () => {
        throw new Error('listener boom');
      },
    });
    expect(res.phase).toBe('success');
    expect(res.persisted).toBe(true);
  });
});
