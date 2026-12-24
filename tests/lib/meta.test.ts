import { beforeEach, describe, expect, it } from 'vitest';
import { classifyRepo } from '@/lib/classify';
import {
  autoCategoryOf,
  createDefaultMeta,
  resetRepoBaselineToLatest,
  resetRepoCategory,
  setRepoBaseline,
  setRepoCategory,
} from '@/lib/meta';
import {
  loadMetaMap,
  loadReleases,
  loadRepos,
  saveMetaMap,
  saveReleases,
  saveRepos,
} from '@/lib/storage';
import type { ReleaseInfo, ReleaseSnapshot, RepoMeta, StarredRepo } from '@/lib/types';
import { createFakePlatform, type FakePlatform } from '../helpers/fakes';

let fake: FakePlatform;

function makeRepo(over: Partial<StarredRepo> & { repoId: number }): StarredRepo {
  return {
    fullName: 'acme/alpha',
    owner: 'acme',
    name: 'alpha',
    description: null,
    htmlUrl: 'https://github.com/acme/alpha',
    language: 'TypeScript',
    topics: [],
    stargazersCount: 10,
    archived: false,
    fork: false,
    isPrivate: false,
    defaultBranch: 'main',
    pushedAt: '2026-12-20T00:00:00Z',
    starredAt: '2026-01-01T00:00:00Z',
    ...over,
  };
}

function snap(tagName: string, id = 1): ReleaseSnapshot {
  return {
    releaseId: id,
    tagName,
    title: tagName,
    htmlUrl: `https://github.com/acme/alpha/releases/tag/${tagName}`,
    publishedAt: '2026-12-10T00:00:00Z',
    createdAt: '2026-12-10T00:00:00Z',
    prerelease: false,
  };
}

function relInfo(status: ReleaseInfo['status'], latest: ReleaseSnapshot | null): ReleaseInfo {
  return {
    status,
    latest,
    latestStable: latest,
    latestPrerelease: null,
    fetchedAt: status === 'error' ? null : '2026-12-24T00:00:00Z',
    includePrerelease: true,
    basedOnPushedAt: status === 'error' ? null : '2026-12-20T00:00:00Z',
    errorCode: status === 'error' ? 'SERVER_ERROR' : null,
  };
}

const REPO_A = makeRepo({ repoId: 1, fullName: 'acme/alpha', name: 'alpha' });
const REPO_B = makeRepo({ repoId: 2, fullName: 'acme/beta', name: 'beta', language: 'Go', topics: ['cli'] });

beforeEach(async () => {
  fake = createFakePlatform();
  await saveRepos([REPO_A, REPO_B]);
});

describe('autoCategoryOf / createDefaultMeta', () => {
  it('autoCategoryOf 等于 classifyRepo', () => {
    expect(autoCategoryOf(REPO_A)).toBe(classifyRepo(REPO_A));
    expect(autoCategoryOf(REPO_B)).toBe(classifyRepo(REPO_B));
  });

  it('createDefaultMeta：auto 分类、未设基线、未初始化', () => {
    expect(createDefaultMeta(REPO_A, '2026-12-24T00:00:00.000Z')).toEqual({
      repoId: 1,
      category: classifyRepo(REPO_A),
      categorySource: 'auto',
      baselineVersion: null,
      baselineSource: 'unset',
      baselineInitialized: false,
      updatedAt: '2026-12-24T00:00:00.000Z',
    });
  });
});

describe('setRepoCategory / resetRepoCategory', () => {
  it('设置合法分类 → categorySource=manual，写入 sc.v1.meta', async () => {
    const res = await setRepoCategory(1, '安全与网络');
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data).toMatchObject({
      repoId: 1,
      category: '安全与网络',
      categorySource: 'manual',
      baselineVersion: null,
      baselineSource: 'unset',
      baselineInitialized: false,
    });
    expect(Number.isFinite(Date.parse(res.data.updatedAt))).toBe(true);
    const map = await loadMetaMap();
    expect(map['1']).toEqual(res.data);
    // 只写 meta，不动其他键
    expect(fake.plain.map.has('sc.v1.repos')).toBe(true);
    expect(fake.plain.map.has('sc.v1.releases')).toBe(false);
  });

  it('非法分类 → VALIDATION_ERROR 且不写 meta', async () => {
    for (const bad of ['', '不存在', 'AI', '未分类 ', 'security']) {
      const res = await setRepoCategory(1, bad);
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error.code).toBe('VALIDATION_ERROR');
    }
    expect(fake.plain.map.has('sc.v1.meta')).toBe(false);
  });

  it('repoId 不存在 → NOT_FOUND（即便分类非法也先报 NOT_FOUND）', async () => {
    const r1 = await setRepoCategory(999, '安全与网络');
    expect(!r1.ok && r1.error.code).toBe('NOT_FOUND');
    const r2 = await setRepoCategory(999, '不存在的分类');
    expect(!r2.ok && r2.error.code).toBe('NOT_FOUND');
    expect(fake.plain.map.has('sc.v1.meta')).toBe(false);
  });

  it('修改已有 meta：保留基线字段，仅更新分类与 updatedAt', async () => {
    await setRepoBaseline(1, 'v1.0.0');
    const res = await setRepoCategory(1, '开发工具');
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data).toMatchObject({
      category: '开发工具',
      categorySource: 'manual',
      baselineVersion: 'v1.0.0',
      baselineSource: 'manual',
      baselineInitialized: true,
    });
  });

  it('resetRepoCategory → 回到自动分类（auto + classifyRepo 结果）', async () => {
    await setRepoCategory(2, '安全与网络');
    const res = await resetRepoCategory(2);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.categorySource).toBe('auto');
    expect(res.data.category).toBe(classifyRepo(REPO_B));
    const map = await loadMetaMap();
    expect(map['2']?.categorySource).toBe('auto');
  });

  it('resetRepoCategory：repoId 不存在 → NOT_FOUND', async () => {
    const res = await resetRepoCategory(12345);
    expect(!res.ok && res.error.code).toBe('NOT_FOUND');
  });
});

describe('setRepoBaseline', () => {
  it('合法版本串 → manual 且已初始化；支持 v 前缀/预发布/构建元数据/斜杠', async () => {
    for (const v of ['v1.4.0', '1.4.0-rc.1', 'release/2.0.0', 'v1.0.0+build.5', '2024.01.02']) {
      const res = await setRepoBaseline(1, v);
      expect(res.ok).toBe(true);
      if (!res.ok) continue;
      expect(res.data.baselineVersion).toBe(v);
      expect(res.data.baselineSource).toBe('manual');
      expect(res.data.baselineInitialized).toBe(true);
    }
  });

  it('首尾空白被 trim', async () => {
    const res = await setRepoBaseline(1, '  v2.0.0  ');
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.data.baselineVersion).toBe('v2.0.0');
  });

  it('非法字符 / 超长 → VALIDATION_ERROR，不写 meta', async () => {
    const bads = ['v1 0', '版本1', 'v1.0.0;rm -rf', 'v1.0.0\t1', 'a'.repeat(65), 'v1.0.0%20', '<script>'];
    for (const bad of bads) {
      const res = await setRepoBaseline(1, bad);
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error.code).toBe('VALIDATION_ERROR');
    }
    expect(fake.plain.map.has('sc.v1.meta')).toBe(false);
  });

  it('恰好 64 字符合法；65 字符非法', async () => {
    const ok64 = 'a'.repeat(64);
    const r1 = await setRepoBaseline(1, ok64);
    expect(r1.ok).toBe(true);
    const r2 = await setRepoBaseline(1, 'a'.repeat(65));
    expect(r2.ok).toBe(false);
  });

  it('空串 / 纯空白 → 等价于 resetRepoBaselineToLatest（有 ok 最新 → 用其 tagName，source=init）', async () => {
    await saveReleases({ '1': relInfo('ok', snap('v9.9.9', 99)) });
    const res = await setRepoBaseline(1, '   ');
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.baselineVersion).toBe('v9.9.9');
    expect(res.data.baselineSource).toBe('init');
    expect(res.data.baselineInitialized).toBe(true);
  });

  it('repoId 不存在 → NOT_FOUND', async () => {
    const res = await setRepoBaseline(999, 'v1.0.0');
    expect(!res.ok && res.error.code).toBe('NOT_FOUND');
  });
});

describe('resetRepoBaselineToLatest', () => {
  it('有 ok 且 latest 非空 → 基线 = latest.tagName（原样保留 v 前缀），source=init', async () => {
    await saveReleases({ '1': relInfo('ok', snap('v1.4.0', 14)) });
    const res = await resetRepoBaselineToLatest(1);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data).toMatchObject({
      baselineVersion: 'v1.4.0',
      baselineSource: 'init',
      baselineInitialized: true,
    });
    expect((await loadMetaMap())['1']?.baselineVersion).toBe('v1.4.0');
  });

  it('无 Release 记录 → 回到未设基线（null/unset/false）', async () => {
    await setRepoBaseline(1, 'v1.0.0');
    const res = await resetRepoBaselineToLatest(1);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data).toMatchObject({
      baselineVersion: null,
      baselineSource: 'unset',
      baselineInitialized: false,
    });
  });

  it.each([
    ['none', relInfo('none', null)],
    ['error', relInfo('error', null)],
    ['ok 但 latest 为 null', relInfo('ok', null)],
  ] as Array<[string, ReleaseInfo]>)('status=%s → 视为无可用最新版 → 回到未设基线', async (_label, info) => {
    await setRepoBaseline(1, 'v1.0.0');
    await saveReleases({ '1': info });
    const res = await resetRepoBaselineToLatest(1);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data).toMatchObject({ baselineVersion: null, baselineSource: 'unset', baselineInitialized: false });
  });

  it('只影响目标仓库，其余 meta 保留', async () => {
    await setRepoCategory(2, '数据与算法');
    await saveReleases({ '1': relInfo('ok', snap('v1.0.0', 1)) });
    await resetRepoBaselineToLatest(1);
    const map = await loadMetaMap();
    expect(map['2']).toMatchObject({ repoId: 2, category: '数据与算法', categorySource: 'manual' });
  });

  it('repoId 不存在 → NOT_FOUND', async () => {
    const res = await resetRepoBaselineToLatest(999);
    expect(!res.ok && res.error.code).toBe('NOT_FOUND');
  });
});

describe('存储失败', () => {
  it('写 meta 失败 → STORAGE_ERROR（不抛出）', async () => {
    fake.plain.failOnSet = true;
    const r1 = await setRepoCategory(1, '开发工具');
    expect(!r1.ok && r1.error.code).toBe('STORAGE_ERROR');
    const r2 = await setRepoBaseline(1, 'v1.0.0');
    expect(!r2.ok && r2.error.code).toBe('STORAGE_ERROR');
    const r3 = await resetRepoCategory(1);
    expect(!r3.ok && r3.error.code).toBe('STORAGE_ERROR');
  });

  it('读存储失败：load 系列降级为空、不抛出（meta 编辑返回 NOT_FOUND 而非崩溃）', async () => {
    fake.plain.failOnGet = true;
    await expect(loadMetaMap()).resolves.toEqual({});
    await expect(loadRepos()).resolves.toEqual([]);
    await expect(loadReleases()).resolves.toEqual({});
    const res = await setRepoCategory(1, '开发工具');
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe('NOT_FOUND');
    fake.plain.failOnGet = false;
    const map = await loadMetaMap();
    expect(Object.keys(map)).toHaveLength(0);
  });
});

describe('meta 类型往返', () => {
  it('saveMetaMap → loadMetaMap 保持手动/自动字段', async () => {
    const meta: RepoMeta = {
      repoId: 1,
      category: '未分类',
      categorySource: 'manual',
      baselineVersion: 'v0.0.1',
      baselineSource: 'manual',
      baselineInitialized: true,
      updatedAt: '2026-12-24T00:00:00.000Z',
    };
    await saveMetaMap({ '1': meta });
    expect(await loadMetaMap()).toEqual({ '1': meta });
  });

  it('setRepoBaseline 保存选中版本的更新记录；重置为最新时清除', async () => {
    await saveReleases({ '1': relInfo('ok', snap('v2.0.0', 2)) });
    const r = await setRepoBaseline(1, 'v1.0.0', '## v1.0.0\n初始发布');
    expect(r.ok).toBe(true);
    const map = await loadMetaMap();
    expect(map['1']?.baselineVersion).toBe('v1.0.0');
    expect(map['1']?.baselineNotes).toBe('## v1.0.0\n初始发布');

    const reset = await resetRepoBaselineToLatest(1);
    expect(reset.ok).toBe(true);
    const after = await loadMetaMap();
    expect(after['1']?.baselineVersion).toBe('v2.0.0');
    expect(after['1']?.baselineNotes).toBeUndefined();
  });
});
