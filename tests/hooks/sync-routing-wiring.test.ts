import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { __resetHooksForTests, bootstrap, syncNow, updateSettings } from '@/hooks/controller';
import { __resetStoreForTests, getState } from '@/hooks/store';
import { appError, err, ok } from '@/lib/errors';
import { DEFAULT_SETTINGS, saveProfile, saveSession, saveSettings } from '@/lib/storage';
import { getApiRouteConfig, resetApiRouteConfig } from '@/lib/sync-route';
import type { HttpRequestInit } from '@/lib/platform';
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

/**
 * v1.1.5：controller ↔ 同步线路接线（bootstrap 载入设置 → setApiRouteConfig；updateSettings 立即生效）。
 * 不渲染 React，直接驱动 controller；用 fake platform 观察每次 GitHub API 请求是否携带 proxyPrefix。
 */

const TOKEN = 'gho_wiring_test_token_not_real_00000000';

const ALPHA: FakeRepoInput = {
  id: 1,
  full_name: 'acme/alpha',
  pushed_at: '2026-12-20T00:00:00Z',
  language: 'TypeScript',
  topics: [],
  stargazers_count: 100,
  description: 'alpha',
};

function router(): HttpHandler {
  return (req) => {
    if (req.url === 'https://api.github.com/user') {
      return ok(jsonResponse(200, userJson({ login: 'alice', id: 42, name: 'Alice' })));
    }
    if (req.url.startsWith('https://api.github.com/user/starred')) {
      return ok(jsonResponse(200, [starredItem(ALPHA)]));
    }
    if (/^https:\/\/api\.github\.com\/repos\/acme\/alpha\/releases/.test(req.url)) {
      return ok(jsonResponse(200, [releaseJson({ id: 11, tag_name: 'v1.0.0', published_at: '2026-12-10T00:00:00Z' })]));
    }
    return err(appError('UNKNOWN', { message: `unexpected url: ${req.url}` }));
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
  await saveProfile({
    login: 'alice',
    githubUserId: 42,
    name: 'Alice',
    avatarUrl: 'https://avatars.githubusercontent.com/u/42?v=4',
    htmlUrl: 'https://github.com/alice',
  });
}

function apiCallsSince(fake: FakePlatform, mark: number): HttpRequestInit[] {
  return fake.httpCalls.slice(mark).filter((c) => {
    try {
      return new URL(c.url).hostname.toLowerCase() === 'api.github.com';
    } catch {
      return false;
    }
  });
}

/** 等待 bootstrap 触发的后台自动同步结束（phase 离开 syncing 且出现成功记录）。 */
async function waitForInitialSync(): Promise<void> {
  for (let i = 0; i < 200; i += 1) {
    const s = getState().sync;
    if (s.phase !== 'syncing' && s.lastSuccessAt !== null) return;
    if (s.phase === 'error') throw new Error(`initial sync failed: ${s.error?.code ?? 'unknown'}`);
    await new Promise<void>((r) => setTimeout(r, 5));
  }
  throw new Error(
    `initial sync did not finish in time: ${JSON.stringify({
      auth: getState().auth.status,
      authError: getState().auth.authError,
      phase: getState().sync.phase,
      error: getState().sync.error,
      urls: fake.httpCalls.map((c) => c.url),
    })}`,
  );
}

let fake: FakePlatform;

beforeEach(() => {
  __resetHooksForTests();
  __resetStoreForTests();
  resetApiRouteConfig();
  fake = createFakePlatform();
});

afterEach(() => {
  __resetHooksForTests();
  __resetStoreForTests();
  resetApiRouteConfig();
});

describe('controller ↔ 同步线路接线（v1.1.5）', () => {
  it('默认设置：bootstrap 后所有 api.github.com 请求直连（不带 proxyPrefix）', async () => {
    await seedSession();
    fake.setFallback(router());
    await bootstrap();
    await waitForInitialSync();

    const calls = apiCallsSince(fake, 0);
    expect(calls.length).toBeGreaterThan(0);
    for (const c of calls) expect(c.proxyPrefix).toBeUndefined();
    expect(getApiRouteConfig()).toEqual({ route: 'direct', proxy: DEFAULT_SETTINGS.syncProxy });
  });

  it('已保存 syncRoute=proxy：bootstrap 载入后 API 请求携带归一化后的 proxyPrefix', async () => {
    await seedSession();
    await saveSettings({ ...DEFAULT_SETTINGS, syncRoute: 'proxy', syncProxy: 'https://gh-proxy.org' });
    fake.setFallback(router());
    await bootstrap();
    await waitForInitialSync();

    const calls = apiCallsSince(fake, 0);
    expect(calls.length).toBeGreaterThan(0);
    for (const c of calls) expect(c.proxyPrefix).toBe('https://gh-proxy.org/');
    expect(getApiRouteConfig()).toEqual({ route: 'proxy', proxy: 'https://gh-proxy.org/' });
  });

  it('updateSettings 切换线路立即生效：direct → proxy → direct', async () => {
    await seedSession();
    fake.setFallback(router());
    await bootstrap();
    await waitForInitialSync();

    const mark1 = fake.httpCalls.length;
    await updateSettings({ syncRoute: 'proxy', syncProxy: 'https://gh-proxy.org' });
    expect(getApiRouteConfig()).toEqual({ route: 'proxy', proxy: 'https://gh-proxy.org/' });
    await syncNow('full');
    const proxied = apiCallsSince(fake, mark1);
    expect(proxied.length).toBeGreaterThan(0);
    for (const c of proxied) expect(c.proxyPrefix).toBe('https://gh-proxy.org/');

    const mark2 = fake.httpCalls.length;
    await updateSettings({ syncRoute: 'direct' });
    expect(getApiRouteConfig().route).toBe('direct');
    await syncNow('full');
    const direct = apiCallsSince(fake, mark2);
    expect(direct.length).toBeGreaterThan(0);
    for (const c of direct) expect(c.proxyPrefix).toBeUndefined();
  });

  it('已保存的非法 syncProxy：bootstrap 回退默认前缀，仍可正常走代理', async () => {
    await seedSession();
    await saveSettings({ ...DEFAULT_SETTINGS, syncRoute: 'proxy', syncProxy: 'http://bad.example/?a=1' });
    fake.setFallback(router());
    await bootstrap();
    await waitForInitialSync();

    const calls = apiCallsSince(fake, 0);
    expect(calls.length).toBeGreaterThan(0);
    for (const c of calls) expect(c.proxyPrefix).toBe(DEFAULT_SETTINGS.syncProxy);
  });
});
