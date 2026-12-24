import { beforeEach, describe, expect, it } from 'vitest';
import {
  FULL_NAME_RE,
  GITHUB_API_BASE,
  GITHUB_API_VERSION,
  MAX_STARRED_PAGES,
  RELEASES_PER_PAGE,
  STARRED_PER_PAGE,
  fetchAllReleases,
  fetchAllStarred,
  fetchCurrentUser,
  fetchDeviceCode,
  fetchLatestRelease,
  mapHttpError,
  pollAccessToken,
} from '@/lib/github';
import { appError, err, ok } from '@/lib/errors';
import {
  createFakePlatform,
  jsonResponse,
  releaseJson,
  repoJson,
  starredItem,
  textResponse,
  userJson,
  type FakePlatform,
} from '../helpers/fakes';

const UNAUTHORIZED_MSG = '登录凭据无效或已过期，请重新登录';
const TOKEN = 'gho_test_token_value_should_never_be_logged';

let fake: FakePlatform;
beforeEach(() => {
  fake = createFakePlatform();
});

describe('github.mapHttpError', () => {
  it('401 → UNAUTHORIZED', () => {
    const e = mapHttpError({ status: 401, headers: {}, body: '' });
    expect(e.code).toBe('UNAUTHORIZED');
    expect(e.status).toBe(401);
    expect(e.message).toBe(UNAUTHORIZED_MSG);
    expect(e.retryAfterAt).toBeNull();
  });

  it('403 且 x-ratelimit-remaining: 0 → RATE_LIMITED，retryAfterAt = reset(epoch 秒) → ISO', () => {
    const now = Date.UTC(2026, 11, 24, 0, 0, 0);
    const reset = String(Math.floor(Date.UTC(2026, 11, 24, 1, 0, 0) / 1000));
    const e = mapHttpError({ status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': reset }, body: '' }, now);
    expect(e.code).toBe('RATE_LIMITED');
    expect(e.status).toBe(403);
    expect(e.retryAfterAt).toBe('2026-12-24T01:00:00.000Z');
  });

  it('429 且 remaining 0 → RATE_LIMITED；reset 非法 → now + 60s', () => {
    const now = Date.UTC(2026, 11, 24, 0, 0, 0);
    const e = mapHttpError({ status: 429, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': 'abc' }, body: '' }, now);
    expect(e.code).toBe('RATE_LIMITED');
    expect(e.retryAfterAt).toBe(new Date(now + 60_000).toISOString());
  });

  it('429 + retry-after → SECONDARY_RATE_LIMITED，retryAfterAt = now + retry-after 秒', () => {
    const now = Date.UTC(2026, 11, 24, 0, 0, 0);
    const e = mapHttpError({ status: 429, headers: { 'retry-after': '30' }, body: '' }, now);
    expect(e.code).toBe('SECONDARY_RATE_LIMITED');
    expect(e.status).toBe(429);
    expect(e.retryAfterAt).toBe(new Date(now + 30_000).toISOString());
  });

  it('403 + retry-after（非主限额）→ SECONDARY_RATE_LIMITED；retry-after 非法 → now + 60s', () => {
    const now = Date.UTC(2026, 11, 24, 0, 0, 0);
    const okE = mapHttpError({ status: 403, headers: { 'x-ratelimit-remaining': '12', 'retry-after': '5' }, body: '' }, now);
    expect(okE.code).toBe('SECONDARY_RATE_LIMITED');
    expect(okE.retryAfterAt).toBe(new Date(now + 5_000).toISOString());
    const bad = mapHttpError({ status: 403, headers: { 'retry-after': 'soon' }, body: '' }, now);
    expect(bad.code).toBe('SECONDARY_RATE_LIMITED');
    expect(bad.retryAfterAt).toBe(new Date(now + 60_000).toISOString());
  });

  it('403 无 rate-limit 头 → FORBIDDEN', () => {
    const e = mapHttpError({ status: 403, headers: { 'x-ratelimit-remaining': '10' }, body: '' });
    expect(e.code).toBe('FORBIDDEN');
    expect(e.retryAfterAt).toBeNull();
  });

  it('404 → NOT_FOUND；422 → VALIDATION_ERROR；502 → SERVER_ERROR；418 → UNKNOWN', () => {
    expect(mapHttpError({ status: 404, headers: {}, body: '' }).code).toBe('NOT_FOUND');
    expect(mapHttpError({ status: 422, headers: {}, body: '' }).code).toBe('VALIDATION_ERROR');
    expect(mapHttpError({ status: 502, headers: {}, body: '' }).code).toBe('SERVER_ERROR');
    const unknown = mapHttpError({ status: 418, headers: {}, body: '' });
    expect(unknown.code).toBe('UNKNOWN');
    expect(unknown.status).toBe(418);
  });

  it('头键大小写不敏感', () => {
    const now = Date.UTC(2026, 11, 24, 0, 0, 0);
    const e = mapHttpError({ status: 403, headers: { 'X-RateLimit-Remaining': '0', 'X-RateLimit-Reset': String(Math.floor(now / 1000) + 120) }, body: '' }, now);
    expect(e.code).toBe('RATE_LIMITED');
    expect(e.retryAfterAt).toBe(new Date(now + 120_000).toISOString());
  });
});

describe('github.fetchCurrentUser', () => {
  it('请求 GET /user 且带头；成功解析为 UserProfile', async () => {
    fake.enqueue(jsonResponse(200, userJson({ login: 'aslien', id: 7, name: '林', avatar_url: 'https://avatars.githubusercontent.com/u/7', html_url: 'https://github.com/aslien' })));
    const res = await fetchCurrentUser(TOKEN);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data).toEqual({
        login: 'aslien',
        githubUserId: 7,
        name: '林',
        avatarUrl: 'https://avatars.githubusercontent.com/u/7',
        htmlUrl: 'https://github.com/aslien',
      });
    }
    const call = fake.httpCalls[0]!;
    expect(call.url).toBe(`${GITHUB_API_BASE}/user`);
    expect(call.method).toBe('GET');
    expect(call.headers?.['Authorization']).toBe(`Bearer ${TOKEN}`);
    expect(call.headers?.['Accept']).toBe('application/vnd.github+json');
    expect(call.headers?.['X-GitHub-Api-Version']).toBe(GITHUB_API_VERSION);
    expect(call.headers?.['User-Agent']).toBe('starCheck');
  });

  it('name 缺失 → null；avatar_url/html_url 缺失 → 空串（不失败）', async () => {
    fake.enqueue(jsonResponse(200, { login: 'x', id: 1 }));
    const res = await fetchCurrentUser(TOKEN);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.name).toBeNull();
      expect(res.data.avatarUrl).toBe('');
      expect(res.data.htmlUrl).toBe('');
    }
  });

  it('形状不符 → INVALID_RESPONSE', async () => {
    fake.enqueue(jsonResponse(200, { login: 123, id: 'x' }));
    const res = await fetchCurrentUser(TOKEN);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe('INVALID_RESPONSE');

    fake.enqueue(textResponse(200, 'not json'));
    const res2 = await fetchCurrentUser(TOKEN);
    expect(res2.ok).toBe(false);
    if (!res2.ok) expect(res2.error.code).toBe('INVALID_RESPONSE');
  });

  it('401 → UNAUTHORIZED；传输错误原样透传', async () => {
    fake.enqueue(jsonResponse(401, { message: 'Bad credentials' }));
    const res = await fetchCurrentUser(TOKEN);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe('UNAUTHORIZED');
      expect(res.error.status).toBe(401);
    }

    fake.enqueue(() => err(appError('NETWORK_ERROR')));
    const res2 = await fetchCurrentUser(TOKEN);
    expect(res2.ok).toBe(false);
    if (!res2.ok) expect(res2.error.code).toBe('NETWORK_ERROR');
  });
});

describe('github.fetchAllStarred', () => {
  it('两页拼接（star+json 包装），第二页不足 100 条即终止', async () => {
    const page1 = Array.from({ length: STARRED_PER_PAGE }, (_, i) => starredItem({ id: i + 1, full_name: `acme/r${i + 1}` }));
    const page2 = [
      starredItem({ id: 1001, full_name: 'acme/r1001', starred_at: '2026-02-02T00:00:00Z' }),
      starredItem({ id: 1002, full_name: 'acme/r1002' }),
    ];
    fake.enqueue(jsonResponse(200, page1), jsonResponse(200, page2));
    const pages: number[] = [];
    const res = await fetchAllStarred(TOKEN, { onPage: (info) => pages.push(info.page) });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.length).toBe(102);
      expect(res.data.find((r) => r.repoId === 1001)?.starredAt).toBe('2026-02-02T00:00:00Z');
    }
    expect(pages).toEqual([1, 2]);
    expect(fake.httpCalls[0]!.url).toBe(`${GITHUB_API_BASE}/user/starred?per_page=100&page=1`);
    expect(fake.httpCalls[1]!.url).toBe(`${GITHUB_API_BASE}/user/starred?per_page=100&page=2`);
    expect(fake.httpCalls[0]!.headers?.['Accept']).toBe('application/vnd.github.star+json');
    expect(fake.httpCalls[0]!.headers?.['User-Agent']).toBe('starCheck');
  });

  it('兼容直接 repo 对象（无包装）→ starredAt=null；字段映射完整', async () => {
    const direct = repoJson({
      id: 42,
      full_name: 'acme/demo',
      description: 'demo repo',
      language: 'Rust',
      topics: ['cli', 5 as unknown as string],
      stargazers_count: 1234,
      archived: true,
      fork: true,
      private: false,
      pushed_at: '2026-12-01T10:00:00Z',
    });
    fake.enqueue(jsonResponse(200, [direct]));
    const res = await fetchAllStarred(TOKEN);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data).toEqual([
        {
          repoId: 42,
          fullName: 'acme/demo',
          owner: 'acme',
          name: 'demo',
          description: 'demo repo',
          htmlUrl: 'https://github.com/acme/demo',
          language: 'Rust',
          topics: ['cli'],
          stargazersCount: 1234,
          archived: true,
          fork: true,
          isPrivate: false,
          defaultBranch: 'main',
          pushedAt: '2026-12-01T10:00:00Z',
          starredAt: null,
        },
      ]);
    }
  });

  it('第 2 页 500 → 整体 Err（不返回部分结果）', async () => {
    const page1 = Array.from({ length: STARRED_PER_PAGE }, (_, i) => starredItem({ id: i + 1, full_name: `acme/r${i + 1}` }));
    fake.enqueue(jsonResponse(200, page1), jsonResponse(500, { message: 'boom' }));
    const res = await fetchAllStarred(TOKEN);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe('SERVER_ERROR');
  });

  it('重复 repoId 去重（后者覆盖前者）', async () => {
    fake.enqueue(
      jsonResponse(200, [
        starredItem({ id: 1, full_name: 'acme/old-name' }),
        starredItem({ id: 1, full_name: 'acme/new-name' }),
        starredItem({ id: 2, full_name: 'acme/two' }),
      ]),
    );
    const res = await fetchAllStarred(TOKEN);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.length).toBe(2);
      expect(res.data.find((r) => r.repoId === 1)?.fullName).toBe('acme/new-name');
    }
  });

  it('返回体不是数组 → INVALID_RESPONSE', async () => {
    fake.enqueue(jsonResponse(200, { message: 'oops' }));
    const res = await fetchAllStarred(TOKEN);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe('INVALID_RESPONSE');
  });

  it('分页上限 MAX_STARRED_PAGES：每页都满 100 时最多请求 100 页', async () => {
    for (let i = 0; i < MAX_STARRED_PAGES; i += 1) {
      fake.enqueue(jsonResponse(200, Array.from({ length: STARRED_PER_PAGE }, (_, k) => starredItem({ id: i * 100 + k + 1, full_name: `acme/r${i}-${k}` }))));
    }
    const res = await fetchAllStarred(TOKEN);
    expect(res.ok).toBe(true);
    expect(fake.httpCalls.length).toBe(MAX_STARRED_PAGES);
    if (res.ok) expect(res.data.length).toBe(MAX_STARRED_PAGES * STARRED_PER_PAGE);
  });
});

describe('github.fetchLatestRelease', () => {
  it('fullName 不合法 → VALIDATION_ERROR，不发请求', async () => {
    expect(FULL_NAME_RE.test('acme/demo')).toBe(true);
    for (const bad of ['acme', 'acme/demo/extra', 'acme/../evil', 'ac me/demo', 'acme/demo?x=1', '']) {
      const res = await fetchLatestRelease(TOKEN, bad);
      expect(res.ok, bad).toBe(false);
      if (!res.ok) expect(res.error.code).toBe('VALIDATION_ERROR');
    }
    expect(fake.httpCalls.length).toBe(0);
  });

  it('includePrerelease=false：请求 /releases/latest；404 → none（fetchedAt 有值）', async () => {
    fake.enqueue(jsonResponse(404, { message: 'Not Found' }));
    const res = await fetchLatestRelease(TOKEN, 'acme/demo', { includePrerelease: false });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.status).toBe('none');
      expect(res.data.latest).toBeNull();
      expect(res.data.includePrerelease).toBe(false);
      expect(res.data.fetchedAt).not.toBeNull();
      expect(res.data.basedOnPushedAt).toBeNull();
      expect(res.data.errorCode).toBeNull();
    }
    expect(fake.httpCalls[0]!.url).toBe(`${GITHUB_API_BASE}/repos/acme/demo/releases/latest`);
    expect(fake.httpCalls[0]!.headers?.['Accept']).toBe('application/vnd.github+json');
  });

  it('includePrerelease=false：200 → ok，正式版进 latestStable', async () => {
    fake.enqueue(jsonResponse(200, releaseJson({ id: 11, tag_name: 'v1.4.0', name: 'Release 1.4.0' })));
    const res = await fetchLatestRelease(TOKEN, 'acme/demo', { includePrerelease: false });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.status).toBe('ok');
      expect(res.data.latest?.tagName).toBe('v1.4.0');
      expect(res.data.latest?.title).toBe('Release 1.4.0');
      expect(res.data.latest?.prerelease).toBe(false);
      expect(res.data.latestStable?.tagName).toBe('v1.4.0');
      expect(res.data.latestPrerelease).toBeNull();
    }
  });

  it('includePrerelease=false：403 → Err(FORBIDDEN)', async () => {
    fake.enqueue(jsonResponse(403, { message: 'forbidden' }));
    const res = await fetchLatestRelease(TOKEN, 'acme/demo', { includePrerelease: false });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe('FORBIDDEN');
  });

  it('includePrerelease=true：请求 /releases?per_page=100&page=1', async () => {
    fake.enqueue(jsonResponse(200, [releaseJson({ id: 1, tag_name: 'v1.0.0' })]));
    const res = await fetchLatestRelease(TOKEN, 'acme/demo', { includePrerelease: true });
    expect(res.ok).toBe(true);
    expect(fake.httpCalls[0]!.url).toBe(`${GITHUB_API_BASE}/repos/acme/demo/releases?per_page=${RELEASES_PER_PAGE}&page=1`);
  });

  it('includePrerelease 缺省为 true', async () => {
    fake.enqueue(jsonResponse(200, []));
    const res = await fetchLatestRelease(TOKEN, 'acme/demo');
    expect(fake.httpCalls[0]!.url).toContain('/releases?per_page=100&page=1');
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.data.includePrerelease).toBe(true);
  });

  it('乱序数组按 publishedAt 降序取最新（不依赖 API 顺序）', async () => {
    fake.enqueue(
      jsonResponse(200, [
        releaseJson({ id: 1, tag_name: 'v1.0.0', published_at: '2026-01-01T00:00:00Z', created_at: '2026-01-01T00:00:00Z' }),
        releaseJson({ id: 2, tag_name: 'v3.0.0', published_at: '2026-06-01T00:00:00Z', created_at: '2026-06-01T00:00:00Z' }),
        releaseJson({ id: 3, tag_name: 'v2.0.0', published_at: '2026-03-01T00:00:00Z', created_at: '2026-03-01T00:00:00Z' }),
      ]),
    );
    const res = await fetchLatestRelease(TOKEN, 'acme/demo', { includePrerelease: true });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.status).toBe('ok');
      expect(res.data.latest?.tagName).toBe('v3.0.0');
      expect(res.data.latestStable?.tagName).toBe('v3.0.0');
      expect(res.data.latestPrerelease).toBeNull();
    }
  });

  it('publishedAt 并列 → createdAt → releaseId 降序', async () => {
    fake.enqueue(
      jsonResponse(200, [
        releaseJson({ id: 10, tag_name: 'v1.0.0', published_at: '2026-06-01T00:00:00Z', created_at: '2026-05-01T00:00:00Z' }),
        releaseJson({ id: 20, tag_name: 'v1.1.0', published_at: '2026-06-01T00:00:00Z', created_at: '2026-05-15T00:00:00Z' }),
        releaseJson({ id: 30, tag_name: 'v1.2.0', published_at: '2026-06-01T00:00:00Z', created_at: '2026-05-15T00:00:00Z' }),
      ]),
    );
    const res = await fetchLatestRelease(TOKEN, 'acme/demo', { includePrerelease: true });
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.data.latest?.tagName).toBe('v1.2.0');
  });

  it('过滤 draft；最新为正式版 / 测试版两例', async () => {
    fake.enqueue(
      jsonResponse(200, [
        releaseJson({ id: 1, tag_name: 'v9.9.9', draft: true, published_at: '2026-12-01T00:00:00Z' }),
        releaseJson({ id: 2, tag_name: 'v2.0.0-beta.1', prerelease: true, published_at: '2026-11-01T00:00:00Z' }),
        releaseJson({ id: 3, tag_name: 'v1.5.0', published_at: '2026-10-01T00:00:00Z' }),
      ]),
    );
    const a = await fetchLatestRelease(TOKEN, 'acme/demo', { includePrerelease: true });
    expect(a.ok).toBe(true);
    if (a.ok) {
      expect(a.data.latest?.tagName).toBe('v2.0.0-beta.1'); // 最新为测试版
      expect(a.data.latest?.prerelease).toBe(true);
      expect(a.data.latestStable?.tagName).toBe('v1.5.0');
      expect(a.data.latestPrerelease?.tagName).toBe('v2.0.0-beta.1');
    }

    fake.enqueue(
      jsonResponse(200, [
        releaseJson({ id: 4, tag_name: 'v2.0.0', published_at: '2026-12-01T00:00:00Z' }),
        releaseJson({ id: 5, tag_name: 'v2.1.0-beta.1', prerelease: true, published_at: '2026-11-20T00:00:00Z' }),
      ]),
    );
    const b = await fetchLatestRelease(TOKEN, 'acme/demo', { includePrerelease: true });
    expect(b.ok).toBe(true);
    if (b.ok) {
      expect(b.data.latest?.tagName).toBe('v2.0.0'); // 最新为正式版
      expect(b.data.latestStable?.tagName).toBe('v2.0.0');
      expect(b.data.latestPrerelease?.tagName).toBe('v2.1.0-beta.1');
    }
  });

  it('全部为 draft / 空数组 → none', async () => {
    fake.enqueue(jsonResponse(200, [releaseJson({ id: 1, tag_name: 'v1.0.0', draft: true })]));
    const a = await fetchLatestRelease(TOKEN, 'acme/demo', { includePrerelease: true });
    expect(a.ok).toBe(true);
    if (a.ok) expect(a.data.status).toBe('none');

    fake.enqueue(jsonResponse(200, []));
    const b = await fetchLatestRelease(TOKEN, 'acme/demo', { includePrerelease: true });
    expect(b.ok).toBe(true);
    if (b.ok) expect(b.data.status).toBe('none');
  });

  it('仅测试版时 includePrerelease=false 走 /latest（真实 API 返回 404 → none）', async () => {
    fake.enqueue(jsonResponse(404, { message: 'Not Found' }));
    const res = await fetchLatestRelease(TOKEN, 'acme/demo', { includePrerelease: false });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.status).toBe('none');
      expect(res.data.latest).toBeNull();
      expect(res.data.latestPrerelease).toBeNull();
    }
  });

  it('includePrerelease=true：404 → none；200 非数组 → INVALID_RESPONSE；500 → Err', async () => {
    fake.enqueue(jsonResponse(404, {}));
    const a = await fetchLatestRelease(TOKEN, 'acme/demo', { includePrerelease: true });
    expect(a.ok).toBe(true);
    if (a.ok) expect(a.data.status).toBe('none');

    fake.enqueue(jsonResponse(200, { message: 'nope' }));
    const b = await fetchLatestRelease(TOKEN, 'acme/demo', { includePrerelease: true });
    expect(b.ok).toBe(false);
    if (!b.ok) expect(b.error.code).toBe('INVALID_RESPONSE');

    fake.enqueue(jsonResponse(500, {}));
    const c = await fetchLatestRelease(TOKEN, 'acme/demo', { includePrerelease: true });
    expect(c.ok).toBe(false);
    if (!c.ok) expect(c.error.code).toBe('SERVER_ERROR');
  });

  it('title 为空串 → null；published_at 缺失回退 created_at；标签缺少 tag_name 的条目被跳过', async () => {
    fake.enqueue(
      jsonResponse(200, [
        { id: 8, tag_name: 'v2.0.0', name: '', html_url: 'https://github.com/acme/demo/releases/tag/v2.0.0', published_at: null, created_at: '2026-12-01T00:00:00Z', prerelease: false, draft: false },
        { id: 9, tag_name: '', html_url: 'https://github.com/acme/demo/releases/tag/x', published_at: '2026-12-02T00:00:00Z', created_at: '2026-12-02T00:00:00Z' },
        { id: 10, tag_name: 'v9.0.0', html_url: '', published_at: '2026-12-03T00:00:00Z', created_at: '2026-12-03T00:00:00Z' },
        { tag_name: 'v8.0.0', html_url: 'https://github.com/acme/demo/releases/tag/v8.0.0', published_at: '2026-12-04T00:00:00Z' },
      ]),
    );
    const res = await fetchLatestRelease(TOKEN, 'acme/demo', { includePrerelease: true });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.latest?.tagName).toBe('v2.0.0');
      expect(res.data.latest?.title).toBeNull();
      expect(res.data.latest?.publishedAt).toBe('2026-12-01T00:00:00Z');
      expect(res.data.latest?.createdAt).toBe('2026-12-01T00:00:00Z');
    }
  });
});

describe('github.fetchDeviceCode', () => {
  it('200 → DeviceCode（verificationUri 固定 github.com/login/device）', async () => {
    fake.enqueue(jsonResponse(200, { device_code: 'dev-123', user_code: 'WDJB-MJHT', verification_uri: 'https://github.com/login/device', expires_in: 900, interval: 5 }));
    const res = await fetchDeviceCode('client-abc', 'read:user');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data).toEqual({
        deviceCode: 'dev-123',
        userCode: 'WDJB-MJHT',
        verificationUri: 'https://github.com/login/device',
        expiresIn: 900,
        interval: 5,
      });
    }
    const call = fake.httpCalls[0]!;
    expect(call.url).toBe('https://github.com/login/device/code');
    expect(call.method).toBe('POST');
    expect(call.headers?.['Accept']).toBe('application/json');
    expect(call.headers?.['Content-Type']).toBe('application/x-www-form-urlencoded');
    expect(call.headers?.['User-Agent']).toBe('starCheck');
    expect(call.body).toBe('client_id=client-abc&scope=read%3Auser');
  });

  it('expires_in/interval 缺省 → 900 / 5', async () => {
    fake.enqueue(jsonResponse(200, { device_code: 'd', user_code: 'U', verification_uri: 'https://evil.example/x' }));
    const res = await fetchDeviceCode('c', 'read:user');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.expiresIn).toBe(900);
      expect(res.data.interval).toBe(5);
      expect(res.data.verificationUri).toBe('https://github.com/login/device');
    }
  });

  it('device_flow_disabled → DEVICE_FLOW_DISABLED', async () => {
    fake.enqueue(jsonResponse(200, { error: 'device_flow_disabled', error_description: 'Device flow is not enabled' }));
    const res = await fetchDeviceCode('c', 'read:user');
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe('DEVICE_FLOW_DISABLED');
  });

  it('incorrect_client_credentials → INVALID_CLIENT_ID', async () => {
    fake.enqueue(jsonResponse(404, { error: 'incorrect_client_credentials' }));
    const res = await fetchDeviceCode('c', 'read:user');
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe('INVALID_CLIENT_ID');
  });

  it('404 且无 body → INVALID_CLIENT_ID；500 → SERVER_ERROR；传输错误透传', async () => {
    fake.enqueue(textResponse(404, ''));
    const a = await fetchDeviceCode('c', 'read:user');
    expect(a.ok).toBe(false);
    if (!a.ok) expect(a.error.code).toBe('INVALID_CLIENT_ID');

    fake.enqueue(textResponse(500, 'oops'));
    const b = await fetchDeviceCode('c', 'read:user');
    expect(b.ok).toBe(false);
    if (!b.ok) expect(b.error.code).toBe('SERVER_ERROR');

    fake.enqueue(() => err(appError('TIMEOUT')));
    const c = await fetchDeviceCode('c', 'read:user');
    expect(c.ok).toBe(false);
    if (!c.ok) expect(c.error.code).toBe('TIMEOUT');
  });

  it('空 clientId → NO_CLIENT_ID，不发请求', async () => {
    const res = await fetchDeviceCode('   ', 'read:user');
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe('NO_CLIENT_ID');
    expect(fake.httpCalls.length).toBe(0);
  });
});

describe('github.pollAccessToken', () => {
  it('JSON 响应 authorized', async () => {
    fake.enqueue(jsonResponse(200, { access_token: 'gho_abc', token_type: 'bearer', scope: 'read:user' }));
    const res = await pollAccessToken('cid', 'dev-1');
    expect(res.ok).toBe(true);
    if (res.ok && res.data.state === 'authorized') {
      expect(res.data.accessToken).toBe('gho_abc');
      expect(res.data.tokenType).toBe('bearer');
      expect(res.data.scope).toBe('read:user');
    } else {
      throw new Error('expected authorized');
    }
    const call = fake.httpCalls[0]!;
    expect(call.url).toBe('https://github.com/login/oauth/access_token');
    expect(call.body).toBe(
      'client_id=cid&device_code=dev-1&grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Adevice_code',
    );
  });

  it('表单编码响应（application/x-www-form-urlencoded）也能解析', async () => {
    fake.enqueue(textResponse(200, 'access_token=gho_form&scope=read%3Auser&token_type=bearer', { 'content-type': 'application/x-www-form-urlencoded' }));
    const res = await pollAccessToken('cid', 'dev-1');
    expect(res.ok).toBe(true);
    if (res.ok && res.data.state === 'authorized') {
      expect(res.data.accessToken).toBe('gho_form');
      expect(res.data.scope).toBe('read:user');
      expect(res.data.tokenType).toBe('bearer');
    } else {
      throw new Error('expected authorized');
    }
  });

  it('scope 为空 → null；token_type 缺失 → bearer', async () => {
    fake.enqueue(jsonResponse(200, { access_token: 'gho_x', scope: '' }));
    const res = await pollAccessToken('cid', 'dev-1');
    expect(res.ok).toBe(true);
    if (res.ok && res.data.state === 'authorized') {
      expect(res.data.scope).toBeNull();
      expect(res.data.tokenType).toBe('bearer');
    }
  });

  it('authorization_pending → pending', async () => {
    fake.enqueue(jsonResponse(200, { error: 'authorization_pending' }));
    const res = await pollAccessToken('cid', 'dev-1');
    expect(res).toEqual(ok({ state: 'pending' }));
  });

  it('slow_down → interval 使用响应值；缺失或非法 → 0（由调用方 +5）', async () => {
    fake.enqueue(jsonResponse(200, { error: 'slow_down', interval: 10 }));
    const a = await pollAccessToken('cid', 'dev-1');
    expect(a).toEqual(ok({ state: 'slow_down', interval: 10 }));

    fake.enqueue(jsonResponse(200, { error: 'slow_down' }));
    const b = await pollAccessToken('cid', 'dev-1');
    expect(b).toEqual(ok({ state: 'slow_down', interval: 0 }));
  });

  it('expired_token → expired；access_denied → denied', async () => {
    fake.enqueue(jsonResponse(200, { error: 'expired_token' }));
    expect(await pollAccessToken('cid', 'dev-1')).toEqual(ok({ state: 'expired' }));

    fake.enqueue(jsonResponse(200, { error: 'access_denied' }));
    expect(await pollAccessToken('cid', 'dev-1')).toEqual(ok({ state: 'denied' }));
  });

  it('incorrect_device_code / incorrect_client_credentials / unsupported_grant_type → INVALID_CLIENT_ID（message 附错误串）', async () => {
    for (const code of ['incorrect_device_code', 'incorrect_client_credentials', 'unsupported_grant_type']) {
      fake.enqueue(jsonResponse(200, { error: code }));
      const res = await pollAccessToken('cid', 'dev-1');
      expect(res.ok, code).toBe(false);
      if (!res.ok) {
        expect(res.error.code).toBe('INVALID_CLIENT_ID');
        expect(res.error.message).toContain(code);
      }
    }
  });

  it('其他非 2xx → mapHttpError；其他 200 → INVALID_RESPONSE', async () => {
    fake.enqueue(jsonResponse(502, { message: 'bad gateway' }));
    const a = await pollAccessToken('cid', 'dev-1');
    expect(a.ok).toBe(false);
    if (!a.ok) expect(a.error.code).toBe('SERVER_ERROR');

    fake.enqueue(jsonResponse(200, { weird: true }));
    const b = await pollAccessToken('cid', 'dev-1');
    expect(b.ok).toBe(false);
    if (!b.ok) expect(b.error.code).toBe('INVALID_RESPONSE');

    fake.enqueue(textResponse(200, 'garbage-without-structure yay'));
    const c = await pollAccessToken('cid', 'dev-1');
    expect(c.ok).toBe(false);
    if (!c.ok) expect(c.error.code).toBe('INVALID_RESPONSE');
  });
});

describe('github.fetchAllReleases', () => {
  it('分页抓取全部已发布版本：排除 draft、保留 body、按发布时间降序', async () => {
    const page1 = Array.from({ length: RELEASES_PER_PAGE }, (_, i) =>
      releaseJson({
        id: i + 1,
        tag_name: `v0.${i}.0`,
        published_at: `2026-01-${String((i % 28) + 1).padStart(2, '0')}T00:00:00Z`,
        created_at: `2026-01-${String((i % 28) + 1).padStart(2, '0')}T00:00:00Z`,
        body: `notes-${i + 1}`,
      }),
    );
    const page2 = [
      releaseJson({ id: 999, tag_name: 'v2.0.0', draft: true, body: 'draft-not-published' }),
      releaseJson({
        id: 1000,
        tag_name: 'v1.0.0',
        published_at: '2026-07-01T00:00:00Z',
        created_at: '2026-07-01T00:00:00Z',
        body: '## 更新内容\n- 支持版本检索',
      }),
    ];
    fake.enqueue(jsonResponse(200, page1));
    fake.enqueue(jsonResponse(200, page2));
    const res = await fetchAllReleases(TOKEN, 'acme/demo');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(fake.httpCalls.map((c) => c.url)).toEqual([
        `${GITHUB_API_BASE}/repos/acme/demo/releases?per_page=${RELEASES_PER_PAGE}&page=1`,
        `${GITHUB_API_BASE}/repos/acme/demo/releases?per_page=${RELEASES_PER_PAGE}&page=2`,
      ]);
      expect(res.data.length).toBe(RELEASES_PER_PAGE + 1);
      expect(res.data[0]?.tagName).toBe('v1.0.0');
      expect(res.data[0]?.body).toBe('## 更新内容\n- 支持版本检索');
      expect(res.data.some((s) => s.tagName === 'v2.0.0')).toBe(false);
    }
  });

  it('404 → 空数组；非法 fullName → VALIDATION_ERROR', async () => {
    fake.enqueue(jsonResponse(404, { message: 'not found' }));
    expect(await fetchAllReleases(TOKEN, 'acme/demo')).toEqual(ok([]));
    expect((await fetchAllReleases(TOKEN, 'bad-name')).ok).toBe(false);
  });
});
