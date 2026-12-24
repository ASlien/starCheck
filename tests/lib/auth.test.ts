import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_SCOPE,
  PAT_RE,
  effectiveClientId,
  restoreSession,
  signInWithDeviceFlow,
  signInWithPat,
  signOutAndClear,
} from '@/lib/auth';
import { appError, err, ok, type Result } from '@/lib/errors';
import {
  DEFAULT_SETTINGS,
  STORAGE_KEYS,
  loadProfile,
  loadSession,
  loadSettings,
  saveProfile,
  saveRepos,
  saveSession,
  saveSettings,
} from '@/lib/storage';
import type { HttpRequestInit, HttpResponse } from '@/lib/platform';
import type { AuthSession, UserProfile } from '@/lib/types';
import { createFakePlatform, jsonResponse, textResponse, userJson, type FakePlatform } from '../helpers/fakes';

let fake: FakePlatform;

const TOKEN = 'gho_test_token_not_real_0000000000';

function deviceCodeBody(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    device_code: 'dc-test-0001',
    user_code: 'ABCD-1234',
    verification_uri: 'https://github.com/login/device',
    expires_in: 900,
    interval: 5,
    ...over,
  };
}

function user(over: Partial<{ login: string; id: number; name: string | null }> = {}): Record<string, unknown> {
  return userJson({
    login: over.login ?? 'alice',
    id: over.id ?? 42,
    name: over.name === undefined ? 'Alice' : over.name,
  });
}

function profileOf(login: string, id: number, name: string | null = null): UserProfile {
  return {
    login,
    githubUserId: id,
    name,
    avatarUrl: `https://avatars.githubusercontent.com/u/${id}?v=4`,
    htmlUrl: `https://github.com/${login}`,
  };
}

function sessionOf(login: string, id: number, token = TOKEN): AuthSession {
  return {
    token,
    tokenType: 'oauth',
    scope: DEFAULT_SCOPE,
    obtainedAt: '2026-12-24T00:00:00.000Z',
    login,
    githubUserId: id,
  };
}

beforeEach(() => {
  fake = createFakePlatform();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('effectiveClientId：settings > env > none', () => {
  it('settings.clientId（去空白）优先于 env', () => {
    expect(effectiveClientId({ clientId: '  cid-settings  ' }, 'cid-env')).toEqual({
      clientId: 'cid-settings',
      source: 'settings',
    });
  });

  it('settings 为空/仅空白 → 回退 env', () => {
    expect(effectiveClientId({ clientId: '' }, ' cid-env ')).toEqual({ clientId: 'cid-env', source: 'env' });
    expect(effectiveClientId({ clientId: '   ' }, 'cid-env')).toEqual({ clientId: 'cid-env', source: 'env' });
  });

  it('都为空 → none / 空串', () => {
    expect(effectiveClientId({ clientId: '' }, '')).toEqual({ clientId: '', source: 'none' });
    expect(effectiveClientId({ clientId: '' }, '   ')).toEqual({ clientId: '', source: 'none' });
  });

  it('默认第二参数读取 ENV_CLIENT_ID（测试环境未配置 .env → 空）', () => {
    expect(effectiveClientId({ clientId: '' })).toEqual({ clientId: '', source: 'none' });
  });
});

describe('signInWithDeviceFlow', () => {
  it('未配置 Client ID → NO_CLIENT_ID，且不发任何请求', async () => {
    const res = await signInWithDeviceFlow({ onCode: () => {} });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe('NO_CLIENT_ID');
    expect(fake.httpCalls).toHaveLength(0);
  });

  it('完整成功流：device code → pending → slow_down → authorized → GET /user → 会话写安全存储', async () => {
    vi.useFakeTimers();
    await saveSettings({ ...DEFAULT_SETTINGS, clientId: 'cid-123' });
    fake.enqueue(
      jsonResponse(200, deviceCodeBody()),
      textResponse(200, 'error=authorization_pending'),
      textResponse(200, 'error=slow_down&interval=10'),
      jsonResponse(200, { access_token: TOKEN, token_type: 'bearer', scope: 'read:user' }),
      jsonResponse(200, user()),
    );

    const codes: Array<{ userCode: string; deviceCode: string; verificationUri: string }> = [];
    const states: string[] = [];
    const p = signInWithDeviceFlow({
      onCode: (c) => codes.push(c),
      onStatus: (s) => states.push(s),
    });
    await vi.advanceTimersByTimeAsync(60_000);
    const res = await p;

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.session.token).toBe(TOKEN);
    expect(res.data.session.tokenType).toBe('oauth');
    expect(res.data.session.scope).toBe('read:user');
    expect(res.data.session.login).toBe('alice');
    expect(res.data.session.githubUserId).toBe(42);
    expect(res.data.profile).toEqual(profileOf('alice', 42, 'Alice'));

    expect(codes).toHaveLength(1);
    expect(codes[0]).toMatchObject({ deviceCode: 'dc-test-0001', userCode: 'ABCD-1234' });
    expect(codes[0]?.verificationUri).toContain('github.com/login/device');
    expect(states).toEqual(['waiting', 'slow_down']);

    // 请求形状：先 POST device/code，再 POST access_token ×3，再 GET /user
    expect(fake.httpCalls[0]?.url).toBe('https://github.com/login/device/code');
    expect(fake.httpCalls[0]?.method).toBe('POST');
    expect(fake.httpCalls[0]?.body).toBe('client_id=cid-123&scope=read%3Auser');
    expect(fake.httpCalls[1]?.url).toBe('https://github.com/login/oauth/access_token');
    expect(fake.httpCalls[1]?.body).toContain('device_code=dc-test-0001');
    expect(fake.httpCalls[1]?.body).toContain('grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Adevice_code');
    expect(fake.httpCalls[4]?.url).toBe('https://api.github.com/user');
    expect(fake.pendingCount()).toBe(0);

    // 会话写入安全存储，而不是明文存储
    expect(fake.secure.map.has(STORAGE_KEYS.session)).toBe(true);
    expect(fake.plain.map.has(STORAGE_KEYS.session)).toBe(false);
    expect(JSON.parse(fake.plain.map.get(STORAGE_KEYS.profile) as string).login).toBe('alice');
    const stored = await loadSession();
    expect(stored?.token).toBe(TOKEN);
  });

  it('slow_down 未带 interval → 在当前间隔上 +5 秒', async () => {
    vi.useFakeTimers();
    await saveSettings({ ...DEFAULT_SETTINGS, clientId: 'cid-123' });
    fake.enqueue(
      jsonResponse(200, deviceCodeBody({ interval: 5 })),
      textResponse(200, 'error=slow_down'),
      jsonResponse(200, { access_token: TOKEN, token_type: 'bearer', scope: 'read:user' }),
      jsonResponse(200, user()),
    );
    const p = signInWithDeviceFlow({ onCode: () => {} });
    // 5s：第一次轮询 → slow_down → 之后间隔 10s
    await vi.advanceTimersByTimeAsync(5_000);
    expect(fake.httpCalls).toHaveLength(2);
    // 再走 5s（合计 10s）：还没到下一次轮询
    await vi.advanceTimersByTimeAsync(5_000);
    expect(fake.httpCalls).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(5_000);
    const res = await p;
    expect(res.ok).toBe(true);
    expect(fake.httpCalls.filter((c) => c.url.endsWith('/access_token'))).toHaveLength(2);
  });

  it('慢响应使用响应里的 interval（10s）而非固定值', async () => {
    vi.useFakeTimers();
    await saveSettings({ ...DEFAULT_SETTINGS, clientId: 'cid-123' });
    fake.enqueue(
      jsonResponse(200, deviceCodeBody({ interval: 5 })),
      textResponse(200, 'error=slow_down&interval=10'),
      jsonResponse(200, { access_token: TOKEN, token_type: 'bearer', scope: 'read:user' }),
      jsonResponse(200, user()),
    );
    const p = signInWithDeviceFlow({ onCode: () => {} });
    await vi.advanceTimersByTimeAsync(15_000); // 5s → poll1 slow_down → 再等 10s → poll2 authorized
    const res = await p;
    expect(res.ok).toBe(true);
    const polls = fake.httpCalls.filter((c) => c.url.endsWith('/access_token'));
    expect(polls).toHaveLength(2);
  });

  it('expired_token → AUTH_EXPIRED，且不写会话', async () => {
    vi.useFakeTimers();
    await saveSettings({ ...DEFAULT_SETTINGS, clientId: 'cid-123' });
    fake.enqueue(jsonResponse(200, deviceCodeBody()), textResponse(200, 'error=expired_token'));
    const p = signInWithDeviceFlow({ onCode: () => {} });
    await vi.advanceTimersByTimeAsync(5_000);
    const res = await p;
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe('AUTH_EXPIRED');
    expect(fake.secure.map.has(STORAGE_KEYS.session)).toBe(false);
  });

  it('access_denied → AUTH_DENIED', async () => {
    vi.useFakeTimers();
    await saveSettings({ ...DEFAULT_SETTINGS, clientId: 'cid-123' });
    fake.enqueue(jsonResponse(200, deviceCodeBody()), textResponse(200, 'error=access_denied'));
    const p = signInWithDeviceFlow({ onCode: () => {} });
    await vi.advanceTimersByTimeAsync(5_000);
    const res = await p;
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe('AUTH_DENIED');
  });

  it('超过 expires_in → AUTH_EXPIRED（不再轮询）', async () => {
    vi.useFakeTimers();
    await saveSettings({ ...DEFAULT_SETTINGS, clientId: 'cid-123' });
    fake.enqueue(jsonResponse(200, deviceCodeBody({ expires_in: 3, interval: 5 })), textResponse(200, 'error=authorization_pending'));
    const p = signInWithDeviceFlow({ onCode: () => {} });
    await vi.advanceTimersByTimeAsync(5_000);
    const res = await p;
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe('AUTH_EXPIRED');
    // 只有 device/code，没有轮询请求
    expect(fake.httpCalls.filter((c) => c.url.endsWith('/access_token'))).toHaveLength(0);
  });

  it('signal 取消（等待期间）→ CANCELLED，且不写会话', async () => {
    vi.useFakeTimers();
    await saveSettings({ ...DEFAULT_SETTINGS, clientId: 'cid-123' });
    fake.enqueue(jsonResponse(200, deviceCodeBody()), textResponse(200, 'error=authorization_pending'));
    const ac = new AbortController();
    const p = signInWithDeviceFlow({ onCode: () => {}, signal: ac.signal });
    await vi.advanceTimersByTimeAsync(0);
    ac.abort();
    await vi.advanceTimersByTimeAsync(10_000);
    const res = await p;
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe('CANCELLED');
    expect(fake.secure.map.has(STORAGE_KEYS.session)).toBe(false);
  });

  it('onCode / onStatus 抛错不影响流程', async () => {
    vi.useFakeTimers();
    await saveSettings({ ...DEFAULT_SETTINGS, clientId: 'cid-123' });
    fake.enqueue(
      jsonResponse(200, deviceCodeBody()),
      textResponse(200, 'error=authorization_pending'),
      jsonResponse(200, { access_token: TOKEN, token_type: 'bearer', scope: 'read:user' }),
      jsonResponse(200, user()),
    );
    const p = signInWithDeviceFlow({
      onCode: () => {
        throw new Error('boom');
      },
      onStatus: () => {
        throw new Error('boom');
      },
    });
    await vi.advanceTimersByTimeAsync(60_000);
    const res = await p;
    expect(res.ok).toBe(true);
  });

  it('轮询网络错误最多容忍 3 次，之后返回 NETWORK_ERROR', async () => {
    vi.useFakeTimers();
    await saveSettings({ ...DEFAULT_SETTINGS, clientId: 'cid-123' });
    const netErr = (): Result<HttpResponse> => err(appError('NETWORK_ERROR'));
    fake.enqueue(
      jsonResponse(200, deviceCodeBody()),
      netErr,
      netErr,
      netErr,
      netErr,
      jsonResponse(200, { access_token: TOKEN, token_type: 'bearer', scope: 'read:user' }),
    );
    const p = signInWithDeviceFlow({ onCode: () => {} });
    await vi.advanceTimersByTimeAsync(120_000);
    const res = await p;
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe('NETWORK_ERROR');
    expect(fake.httpCalls.filter((c) => c.url.endsWith('/access_token'))).toHaveLength(4);
  });

  it('轮询网络错误 ≤3 次后可恢复成功', async () => {
    vi.useFakeTimers();
    await saveSettings({ ...DEFAULT_SETTINGS, clientId: 'cid-123' });
    const netErr = (): Result<HttpResponse> => err(appError('NETWORK_ERROR'));
    fake.enqueue(
      jsonResponse(200, deviceCodeBody()),
      netErr,
      netErr,
      textResponse(200, 'error=authorization_pending'),
      jsonResponse(200, { access_token: TOKEN, token_type: 'bearer', scope: 'read:user' }),
      jsonResponse(200, user()),
    );
    const p = signInWithDeviceFlow({ onCode: () => {} });
    await vi.advanceTimersByTimeAsync(60_000);
    const res = await p;
    expect(res.ok).toBe(true);
  });

  it('device_flow_disabled → DEVICE_FLOW_DISABLED；incorrect_client_credentials → INVALID_CLIENT_ID', async () => {
    await saveSettings({ ...DEFAULT_SETTINGS, clientId: 'cid-123' });
    fake.enqueue(jsonResponse(200, { error: 'device_flow_disabled' }));
    const r1 = await signInWithDeviceFlow({ onCode: () => {} });
    expect(!r1.ok && r1.error.code).toBe('DEVICE_FLOW_DISABLED');

    fake.enqueue(jsonResponse(200, { error: 'incorrect_client_credentials' }));
    const r2 = await signInWithDeviceFlow({ onCode: () => {} });
    expect(!r2.ok && r2.error.code).toBe('INVALID_CLIENT_ID');
  });

  it('授权成功但 GET /user 401 → UNAUTHORIZED，不写会话', async () => {
    vi.useFakeTimers();
    await saveSettings({ ...DEFAULT_SETTINGS, clientId: 'cid-123' });
    fake.enqueue(
      jsonResponse(200, deviceCodeBody()),
      jsonResponse(200, { access_token: TOKEN, token_type: 'bearer', scope: 'read:user' }),
      jsonResponse(401, { message: 'Bad credentials' }),
    );
    const p = signInWithDeviceFlow({ onCode: () => {} });
    await vi.advanceTimersByTimeAsync(30_000);
    const res = await p;
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe('UNAUTHORIZED');
    expect(fake.secure.map.has(STORAGE_KEYS.session)).toBe(false);
  });

  it('换账号登录：本机已存在其他账号数据 → 先清账号数据再写入', async () => {
    await saveSettings({ ...DEFAULT_SETTINGS, clientId: 'cid-123' });
    await saveProfile(profileOf('olduser', 7, 'Old'));
    await saveRepos([
      {
        repoId: 1,
        fullName: 'a/b',
        name: 'b',
        owner: 'a',
        description: null,
        htmlUrl: 'https://github.com/a/b',
        language: null,
        topics: [],
        stargazersCount: 1,
        archived: false,
        fork: false,
        isPrivate: false,
        defaultBranch: 'main',
        pushedAt: null,
        starredAt: null,
      },
    ]);
    await saveSession(sessionOf('olduser', 7, 'gho_old_token_0000000000000000000000'));
    fake.enqueue(jsonResponse(200, user({ login: 'bob', id: 99, name: 'Bob' })));
    const res = await signInWithPat('ghp_' + 'a'.repeat(36));
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.session.login).toBe('bob');
    expect(fake.plain.map.has(STORAGE_KEYS.repos)).toBe(false);
    expect(JSON.parse(fake.plain.map.get(STORAGE_KEYS.profile) as string).login).toBe('bob');
    // settings 保留
    expect(fake.plain.map.has(STORAGE_KEYS.settings)).toBe(true);
  });

  it('保存会话失败（安全存储写入抛错）→ STORAGE_ERROR，且不落明文', async () => {
    await saveSettings({ ...DEFAULT_SETTINGS, clientId: 'cid-123' });
    fake.secure.failOnSet = true;
    fake.enqueue(jsonResponse(200, user({ login: 'bob', id: 99 })));
    const res = await signInWithPat('ghp_' + 'a'.repeat(36));
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe('STORAGE_ERROR');
    expect(fake.secure.map.has(STORAGE_KEYS.session)).toBe(false);
    expect(fake.plain.map.has(STORAGE_KEYS.session)).toBe(false);
  });
});

describe('signInWithPat', () => {
  it('格式不合法（空/过短/含非法字符）→ VALIDATION_ERROR，不发请求', async () => {
    for (const bad of ['', 'short', 'has space 12345678901234567890', 'abc$' + 'a'.repeat(30)]) {
      const res = await signInWithPat(bad);
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error.code).toBe('VALIDATION_ERROR');
    }
    expect(fake.httpCalls).toHaveLength(0);
  });

  it('PAT_RE 接受 ghp_/github_pat_ 与经典 40 位十六进制', () => {
    expect(PAT_RE.test('ghp_' + 'A1b2'.repeat(9))).toBe(true);
    expect(PAT_RE.test('a'.repeat(40))).toBe(true);
    expect(PAT_RE.test('a'.repeat(19))).toBe(false);
    expect(PAT_RE.test('a'.repeat(256))).toBe(false);
  });

  it('成功：trim 后作为 Bearer 调 GET /user，写会话（tokenType=pat，scope=null）', async () => {
    const pat = 'ghp_' + 'b'.repeat(36);
    fake.enqueue(jsonResponse(200, user({ login: 'bob', id: 99, name: null })));
    const res = await signInWithPat(`  ${pat}  `);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.session.token).toBe(pat);
    expect(res.data.session.tokenType).toBe('pat');
    expect(res.data.session.scope).toBeNull();
    expect(res.data.profile.name).toBeNull();
    expect(fake.httpCalls).toHaveLength(1);
    expect(fake.httpCalls[0]?.url).toBe('https://api.github.com/user');
    expect(fake.httpCalls[0]?.headers?.Authorization).toBe(`Bearer ${pat}`);
    expect(JSON.parse(fake.secure.map.get(STORAGE_KEYS.session) as string).token).toBe(pat);
  });

  it('401 → UNAUTHORIZED（不写会话）；403 → FORBIDDEN；网络错误透传', async () => {
    fake.enqueue(jsonResponse(401, { message: 'Bad credentials' }));
    const r1 = await signInWithPat('ghp_' + 'c'.repeat(36));
    expect(!r1.ok && r1.error.code).toBe('UNAUTHORIZED');
    expect(fake.secure.map.has(STORAGE_KEYS.session)).toBe(false);

    fake.enqueue((req: HttpRequestInit) => {
      void req;
      return ok<HttpResponse>(jsonResponse(403, { message: 'Forbidden' }));
    });
    const r2 = await signInWithPat('ghp_' + 'c'.repeat(36));
    expect(!r2.ok && r2.error.code).toBe('FORBIDDEN');

    fake.enqueue(() => err(appError('NETWORK_ERROR')));
    const r3 = await signInWithPat('ghp_' + 'c'.repeat(36));
    expect(!r3.ok && r3.error.code).toBe('NETWORK_ERROR');
  });
});

describe('restoreSession', () => {
  it('无本地会话 → signed_out，且不请求网络', async () => {
    const res = await restoreSession();
    expect(res).toEqual({ state: 'signed_out' });
    expect(fake.httpCalls).toHaveLength(0);
  });

  it('校验成功 → signed_in，刷新 profile，不重写未变化的 session', async () => {
    await saveSession(sessionOf('alice', 42));
    await saveProfile(profileOf('alice', 42, 'Old Name'));
    fake.enqueue(jsonResponse(200, user({ login: 'alice', id: 42, name: 'New Name' })));
    const res = await restoreSession();
    expect(res.state).toBe('signed_in');
    if (res.state !== 'signed_in') return;
    expect(res.profile.name).toBe('New Name');
    expect(res.session.token).toBe(TOKEN);
    const cached = await loadProfile();
    expect(cached?.name).toBe('New Name');
  });

  it('profile 的 login 变化（改名）→ 同步更新 session 并 signed_in', async () => {
    await saveSession(sessionOf('alice', 42));
    await saveProfile(profileOf('alice', 42, 'Alice'));
    fake.enqueue(jsonResponse(200, user({ login: 'alice-renamed', id: 42, name: 'Alice' })));
    const res = await restoreSession();
    expect(res.state).toBe('signed_in');
    if (res.state !== 'signed_in') return;
    expect(res.session.login).toBe('alice-renamed');
    expect((await loadSession())?.login).toBe('alice-renamed');
  });

  it('401 → expired，清除账号数据（保留 settings）', async () => {
    await saveSettings({ ...DEFAULT_SETTINGS, theme: 'light' });
    await saveSession(sessionOf('alice', 42));
    await saveProfile(profileOf('alice', 42));
    fake.enqueue(jsonResponse(401, { message: 'Bad credentials' }));
    const res = await restoreSession();
    expect(res.state).toBe('expired');
    if (res.state === 'expired') expect(res.error.code).toBe('UNAUTHORIZED');
    expect(fake.secure.map.has(STORAGE_KEYS.session)).toBe(false);
    expect(fake.plain.map.has(STORAGE_KEYS.profile)).toBe(false);
    expect((await loadSettings()).theme).toBe('light');
  });

  it('网络错误 → offline：保留会话与缓存 profile', async () => {
    await saveSession(sessionOf('alice', 42));
    await saveProfile(profileOf('alice', 42, 'Alice'));
    fake.enqueue(() => err(appError('NETWORK_ERROR')));
    const res = await restoreSession();
    expect(res.state).toBe('offline');
    if (res.state !== 'offline') return;
    expect(res.error.code).toBe('NETWORK_ERROR');
    expect(res.session.token).toBe(TOKEN);
    expect(res.profile?.login).toBe('alice');
    expect((await loadSession())?.token).toBe(TOKEN);
  });

  it('限流（403 rate limit）不视为过期 → offline', async () => {
    await saveSession(sessionOf('alice', 42));
    fake.enqueue(jsonResponse(403, { message: 'API rate limit exceeded' }, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1900000000' }));
    const res = await restoreSession();
    expect(res.state).toBe('offline');
    if (res.state === 'offline') expect(res.error.code).toBe('RATE_LIMITED');
    expect(fake.secure.map.has(STORAGE_KEYS.session)).toBe(true);
  });

  it('服务端 500 → offline（不误判过期）', async () => {
    await saveSession(sessionOf('alice', 42));
    fake.enqueue(jsonResponse(500, { message: 'boom' }));
    const res = await restoreSession();
    expect(res.state).toBe('offline');
    expect(fake.secure.map.has(STORAGE_KEYS.session)).toBe(true);
  });

  it('本地会话损坏 → signed_out', async () => {
    fake.secure.map.set(STORAGE_KEYS.session, '{not json');
    const res = await restoreSession();
    expect(res).toEqual({ state: 'signed_out' });
    expect(fake.httpCalls).toHaveLength(0);
  });

  it('本机 token 对应了另一个账号 → 先清旧账号数据再刷新', async () => {
    await saveSession(sessionOf('alice', 42));
    await saveProfile(profileOf('mallory', 7, 'Mallory'));
    fake.enqueue(jsonResponse(200, user({ login: 'alice', id: 42 })));
    const res = await restoreSession();
    expect(res.state).toBe('signed_in');
    const cached = await loadProfile();
    expect(cached?.githubUserId).toBe(42);
  });
});

describe('signOutAndClear', () => {
  it('清除 6 个账号键，保留 settings', async () => {
    await saveSettings({ ...DEFAULT_SETTINGS, theme: 'light' });
    await saveSession(sessionOf('alice', 42));
    await saveProfile(profileOf('alice', 42));
    const res = await signOutAndClear();
    expect(res.ok).toBe(true);
    expect(fake.secure.map.has(STORAGE_KEYS.session)).toBe(false);
    expect(fake.plain.map.has(STORAGE_KEYS.profile)).toBe(false);
    expect(fake.plain.map.has(STORAGE_KEYS.repos)).toBe(false);
    expect(fake.plain.map.has(STORAGE_KEYS.releases)).toBe(false);
    expect(fake.plain.map.has(STORAGE_KEYS.meta)).toBe(false);
    expect(fake.plain.map.has(STORAGE_KEYS.sync)).toBe(false);
    expect(fake.plain.map.has(STORAGE_KEYS.settings)).toBe(true);
  });

  it('部分键清除失败仍尽力清除其余并返回 STORAGE_ERROR', async () => {
    await saveSession(sessionOf('alice', 42));
    await saveProfile(profileOf('alice', 42));
    fake.secure.failOnRemove = true;
    const res = await signOutAndClear();
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe('STORAGE_ERROR');
    expect(fake.plain.map.has(STORAGE_KEYS.profile)).toBe(false);
  });
});
