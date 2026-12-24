import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AppStateProvider,
  copyText,
  openExternalUrl,
  useAuth,
  useAutoSync,
  useRepoData,
  useSettings,
  useSync,
} from '@/hooks';
import type { AuthController, RepoDataController, SettingsController, SyncController } from '@/hooks';
import { __resetHooksForTests } from '@/hooks/controller';
import { __resetStoreForTests, getState } from '@/hooks/store';
import { appError, err, ok, type Result } from '@/lib/errors';
import { STORAGE_KEYS, saveProfile, saveSession, saveSyncSummary } from '@/lib/storage';
import type { HttpRequestInit, HttpResponse } from '@/lib/platform';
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

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TOKEN = 'gho_hooks_test_token_not_real_00000000';
const PAT = 'ghp_' + 'h'.repeat(36);

const ALPHA: FakeRepoInput = {
  id: 1,
  full_name: 'acme/alpha',
  pushed_at: '2026-12-20T00:00:00Z',
  language: 'TypeScript',
  topics: [],
  stargazers_count: 1200,
  description: 'alpha repo',
};
const BETA: FakeRepoInput = {
  id: 2,
  full_name: 'acme/beta',
  pushed_at: '2026-12-19T00:00:00Z',
  language: 'Go',
  topics: ['cli'],
  stargazers_count: 30,
  description: 'beta repo',
};

type RouteVal = HttpResponse | ((req: HttpRequestInit) => Result<HttpResponse>);

function resolve(v: RouteVal, req: HttpRequestInit): Result<HttpResponse> {
  return typeof v === 'function' ? v(req) : ok(v);
}

function router(opts: { repos?: FakeRepoInput[]; user?: RouteVal; releases?: Record<string, RouteVal> } = {}): HttpHandler {
  const user = opts.user ?? jsonResponse(200, userJson({ login: 'alice', id: 42, name: 'Alice' }));
  const repos = opts.repos ?? [ALPHA, BETA];
  const releases = opts.releases ?? {
    'acme/alpha': jsonResponse(200, [releaseJson({ id: 11, tag_name: 'v1.2.0', published_at: '2026-12-10T00:00:00Z' })]),
    'acme/beta': jsonResponse(200, []),
  };
  return (req) => {
    if (req.url === 'https://api.github.com/user') return resolve(user, req);
    if (req.url.startsWith('https://api.github.com/user/starred')) return resolve(jsonResponse(200, repos.map(starredItem)), req);
    const m = /^https:\/\/api\.github\.com\/repos\/([^/]+\/[^/]+)\/releases/.exec(req.url);
    if (m) {
      const r = releases[m[1] as string];
      if (r === undefined) return err(appError('UNKNOWN', { message: `unexpected release request: ${req.url}` }));
      return resolve(r, req);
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

interface Harness {
  auth: AuthController;
  sync: SyncController;
  data: RepoDataController;
  settings: SettingsController;
}

interface Rendered {
  root: Root;
  container: HTMLDivElement;
  ref: { current: Harness | null };
  unmount(): Promise<void>;
}

let fake: FakePlatform;
let rendered: Rendered | null = null;

function renderProbe(opts: { withAutoSync?: boolean } = {}): Rendered {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const ref: { current: Harness | null } = { current: null };
  function Probe() {
    const auth = useAuth();
    const sync = useSync();
    const data = useRepoData();
    const settings = useSettings();
    ref.current = { auth, sync, data, settings };
    return null;
  }
  function Auto() {
    useAutoSync();
    return null;
  }
  const root = createRoot(container);
  act(() => {
    root.render(
      <AppStateProvider>
        <Probe />
        {opts.withAutoSync ? <Auto /> : null}
      </AppStateProvider>,
    );
  });
  const r: Rendered = {
    root,
    container,
    ref,
    async unmount() {
      await act(async () => {
        root.unmount();
      });
      container.remove();
      rendered = null;
    },
  };
  rendered = r;
  return r;
}

async function flush(rounds = 8): Promise<void> {
  for (let i = 0; i < rounds; i += 1) {
    await act(async () => {
      await new Promise<void>((r) => setTimeout(r, 0));
    });
  }
}

function harness(r: Rendered): Harness {
  const h = r.ref.current;
  if (!h) throw new Error('probe not rendered');
  return h;
}

beforeEach(() => {
  __resetHooksForTests();
  __resetStoreForTests();
  fake = createFakePlatform();
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.removeAttribute('data-platform');
});

afterEach(async () => {
  if (rendered) await rendered.unmount();
  __resetHooksForTests();
  __resetStoreForTests();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('Provider 约束', () => {
  it('在 AppStateProvider 之外调用 hook → 抛错（含 AppStateProvider 提示）', () => {
    const c = document.createElement('div');
    document.body.appendChild(c);
    const root = createRoot(c);
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    function Bad(): null {
      useAuth();
      return null;
    }
    let msg = '';
    try {
      act(() => {
        root.render(<Bad />);
      });
    } catch (e) {
      msg = e instanceof Error ? e.message : String(e);
    }
    const logged = spy.mock.calls.flat().map((x) => (x instanceof Error ? x.message : String(x))).join('\n');
    expect(`${msg}\n${logged}`).toContain('AppStateProvider');
    try {
      act(() => root.unmount());
    } catch {
      /* ignore */
    }
    c.remove();
  });
});

describe('bootstrap（AppStateProvider 挂载初始化）', () => {
  it('无会话 → signed_out；settings 载入并应用主题；data.ready', async () => {
    fake.setFallback(router());
    const r = renderProbe();
    await flush();
    const h = harness(r);
    expect(h.auth.status).toBe('signed_out');
    expect(h.auth.session).toBeNull();
    expect(h.sync.state.phase).toBe('idle');
    expect(h.data.ready).toBe(true);
    expect(h.data.rows).toEqual([]);
    expect(h.settings.settings.theme).toBe('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(document.documentElement.getAttribute('data-platform')).toBe('web');
    // 未登录不发任何请求
    expect(fake.httpCalls).toHaveLength(0);
  });

  it('有效会话 → signed_in，并自动触发一次全量同步（mode=full）→ rows 就绪', async () => {
    await seedSession();
    fake.setFallback(router());
    const r = renderProbe();
    await flush(14);
    const h = harness(r);
    expect(h.auth.status).toBe('signed_in');
    expect(h.auth.profile?.login).toBe('alice');
    expect(h.sync.state.phase).toBe('success');
    expect(h.sync.state.mode).toBe('full');
    expect(h.sync.state.result?.persisted).toBe(true);
    expect(h.sync.state.lastSuccessAt).not.toBeNull();
    expect(h.sync.canSync).toBe(true);
    expect(h.data.ready).toBe(true);
    expect(h.data.rows.map((row) => row.fullName)).toEqual(['acme/alpha', 'acme/beta']);
    expect(h.data.rows[0]?.latestRelease?.tagName).toBe('v1.2.0');
    expect(h.data.rows[0]?.changeType).toBe('stable');
    expect(h.data.rows[1]?.releaseStatus).toBe('none');
    expect(h.data.summary.total).toBe(2);
    expect(h.data.summary.stable).toBe(1);
    expect(h.data.summary.noRelease).toBe(1);
    // /user（恢复）→ /user（同步）→ starred → 2 × releases
    expect(fake.httpCalls.filter((c) => c.url === 'https://api.github.com/user')).toHaveLength(2);
  });

  it('已存在成功记录时：bootstrap 不再自动触发全量同步', async () => {
    await seedSession();
    await saveSyncSummary({ lastSuccessAt: '2026-12-24T00:00:00.000Z', lastAttemptAt: '2026-12-24T00:00:00.000Z', lastPhase: 'success' });
    fake.setFallback(router());
    const r = renderProbe();
    await flush(10);
    const h = harness(r);
    expect(h.auth.status).toBe('signed_in');
    expect(h.sync.state.lastSuccessAt).toBe('2026-12-24T00:00:00.000Z');
    // 仅恢复会话的 GET /user，没有同步请求
    expect(fake.httpCalls).toHaveLength(1);
    expect(h.sync.state.result).toBeNull();
  });

  it('会话校验 401 → signed_out + expiredNotice，账号已清除（保留 settings）', async () => {
    await seedSession();
    fake.setFallback(router({ user: jsonResponse(401, { message: 'Bad credentials' }) }));
    const r = renderProbe();
    await flush(10);
    const h = harness(r);
    expect(h.auth.status).toBe('signed_out');
    expect(h.auth.session).toBeNull();
    expect(h.auth.expiredNotice).toBe(true);
    expect(fake.secure.map.has(STORAGE_KEYS.session)).toBe(false);
    expect(fake.plain.map.has(STORAGE_KEYS.profile)).toBe(false);
    // 过期提示可关闭
    act(() => h.auth.dismissExpiredNotice());
    expect(harness(r).auth.expiredNotice).toBe(false);
  });

  it('网络错误 → offline_signed_in：可展示缓存数据，syncNow 直接返回 null', async () => {
    await seedSession();
    // 先做一次成功同步把缓存写入
    fake.setFallback(router());
    let r = renderProbe();
    await flush(14);
    expect(harness(r).data.rows).toHaveLength(2);
    await r.unmount();
    __resetHooksForTests();
    __resetStoreForTests();

    // 第二次启动：/user 网络错误
    fake.setFallback(() => err(appError('NETWORK_ERROR')));
    r = renderProbe();
    await flush(10);
    const h = harness(r);
    expect(h.auth.status).toBe('offline_signed_in');
    expect(h.auth.profile?.login).toBe('alice');
    expect(h.data.rows).toHaveLength(2);
    const calls = fake.httpCalls.length;
    let res: unknown = 'not-called';
    await act(async () => {
      res = await harness(r).sync.syncNow();
    });
    expect(res).toBeNull();
    expect(fake.httpCalls.length).toBe(calls);
  });
});

describe('useAuth · 登录 / 取消 / 退出', () => {
  it('startDeviceFlow：展示设备码 → cancelDeviceFlow 回到 signed_out 且无 authError', async () => {
    await saveSettingsWithClientId();
    fake.setFallback(
      ((req: HttpRequestInit) => {
        if (req.url === 'https://github.com/login/device/code') {
          return ok(
            jsonResponse(200, {
              device_code: 'dc-1',
              user_code: 'WXYZ-1234',
              verification_uri: 'https://github.com/login/device',
              expires_in: 900,
              interval: 5,
            }),
          );
        }
        return err(appError('UNKNOWN', { message: 'unexpected ' + req.url }));
      }) as HttpHandler,
    );
    const r = renderProbe();
    await flush();
    expect(harness(r).auth.status).toBe('signed_out');

    let pending: Promise<void> | null = null;
    act(() => {
      pending = harness(r).auth.startDeviceFlow();
    });
    await flush();
    const mid = harness(r);
    expect(mid.auth.status).toBe('device_pending');
    expect(mid.auth.deviceCode?.userCode).toBe('WXYZ-1234');
    expect(mid.auth.deviceExpiresAt).not.toBeNull();
    expect(mid.auth.authError).toBeNull();
    expect(mid.sync.canSync).toBe(false);

    // 打开验证页
    await act(async () => {
      await mid.auth.openVerificationPage();
    });
    expect(fake.openings).toContain('https://github.com/login/device');

    act(() => mid.auth.cancelDeviceFlow());
    await flush();
    const after = harness(r);
    expect(after.auth.status).toBe('signed_out');
    expect(after.auth.deviceCode).toBeNull();
    expect(after.auth.authError).toBeNull();
    await pending;
  });

  it('startDeviceFlow 缺少 Client ID → signed_out + authError NO_CLIENT_ID', async () => {
    fake.setFallback(router());
    const r = renderProbe();
    await flush();
    act(() => {
      void harness(r).auth.startDeviceFlow();
    });
    await flush();
    const h = harness(r);
    expect(h.auth.status).toBe('signed_out');
    expect(h.auth.authError?.code).toBe('NO_CLIENT_ID');
    expect(fake.httpCalls.filter((c) => c.url.includes('github.com/login'))).toHaveLength(0);
    act(() => h.auth.clearAuthError());
    expect(harness(r).auth.authError).toBeNull();
  });

  it('signInWithPat：格式非法 → false + VALIDATION_ERROR，不发请求', async () => {
    fake.setFallback(router());
    const r = renderProbe();
    await flush();
    let okRes = true;
    await act(async () => {
      okRes = await harness(r).auth.signInWithPat('bad token');
    });
    expect(okRes).toBe(false);
    const h = harness(r);
    expect(h.auth.status).toBe('signed_out');
    expect(h.auth.authError?.code).toBe('VALIDATION_ERROR');
    expect(fake.httpCalls).toHaveLength(0);
  });

  it('signInWithPat：401 → false + UNAUTHORIZED，保持 signed_out', async () => {
    fake.setFallback(router({ user: jsonResponse(401, { message: 'Bad credentials' }) }));
    const r = renderProbe();
    await flush();
    let okRes = true;
    await act(async () => {
      okRes = await harness(r).auth.signInWithPat(PAT);
    });
    expect(okRes).toBe(false);
    const h = harness(r);
    expect(h.auth.status).toBe('signed_out');
    expect(h.auth.authError?.code).toBe('UNAUTHORIZED');
    expect(fake.secure.map.has(STORAGE_KEYS.session)).toBe(false);
  });

  it('signInWithPat 成功 → signed_in，随后自动全量同步并加载 rows', async () => {
    fake.setFallback(router());
    const r = renderProbe();
    await flush();
    let okRes = false;
    await act(async () => {
      okRes = await harness(r).auth.signInWithPat(PAT);
    });
    await flush(14);
    expect(okRes).toBe(true);
    const h = harness(r);
    expect(h.auth.status).toBe('signed_in');
    expect(h.auth.profile?.login).toBe('alice');
    expect(h.auth.session?.token).toBe(PAT);
    expect(h.auth.authError).toBeNull();
    expect(h.sync.state.phase).toBe('success');
    expect(h.sync.state.mode).toBe('full');
    expect(h.data.rows).toHaveLength(2);
  });

  it('signOut：停止同步、清数据、回 signed_out，settings 保留', async () => {
    await seedSession();
    fake.setFallback(router());
    const r = renderProbe();
    await flush(14);
    expect(harness(r).auth.status).toBe('signed_in');
    expect(harness(r).data.rows).toHaveLength(2);
    // 先落一次设置，验证 signOut 只清账号数据、保留 settings
    await act(async () => {
      await harness(r).settings.updateSettings({ theme: 'light' });
    });

    await act(async () => {
      await harness(r).auth.signOut();
    });
    await flush();
    const h = harness(r);
    expect(h.auth.status).toBe('signed_out');
    expect(h.auth.session).toBeNull();
    expect(h.auth.profile).toBeNull();
    expect(h.auth.expiredNotice).toBe(false);
    expect(h.data.rows).toEqual([]);
    expect(h.sync.state.phase).toBe('idle');
    expect(h.sync.state.lastSuccessAt).toBeNull();
    expect(fake.secure.map.has(STORAGE_KEYS.session)).toBe(false);
    expect(fake.plain.map.has(STORAGE_KEYS.repos)).toBe(false);
    expect(fake.plain.map.has(STORAGE_KEYS.settings)).toBe(true);
    expect(JSON.parse(fake.plain.map.get(STORAGE_KEYS.settings) as string).theme).toBe('light');
    expect(h.settings.settings.theme).toBe('light');
  });
});

describe('useSettings · updateSettings', () => {
  it('合并 → trim clientId → 持久化 → 应用主题副作用', async () => {
    fake.setFallback(router());
    const r = renderProbe();
    await flush();
    await act(async () => {
      await harness(r).settings.updateSettings({ theme: 'light', clientId: '  cid-abc  ', syncIntervalMinutes: 15 });
    });
    const h = harness(r);
    expect(h.settings.settings).toMatchObject({
      theme: 'light',
      clientId: 'cid-abc',
      syncIntervalMinutes: 15,
      includePrerelease: true,
      autoSync: true,
      schemaVersion: 1,
    });
    expect(h.settings.effectiveClientId).toBe('cid-abc');
    expect(h.settings.clientIdSource).toBe('settings');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(JSON.parse(fake.plain.map.get(STORAGE_KEYS.settings) as string)).toMatchObject({ theme: 'light', clientId: 'cid-abc' });

    await act(async () => {
      await harness(r).settings.resetClientIdOverride();
    });
    expect(harness(r).settings.settings.clientId).toBe('');
    expect(harness(r).settings.clientIdSource).toBe('none');
  });

  it('非法值被 sanitize 归一（不写入非法区间/主题）', async () => {
    fake.setFallback(router());
    const r = renderProbe();
    await flush();
    await act(async () => {
      await harness(r).settings.updateSettings({
        theme: 'neon' as unknown as 'dark',
        syncIntervalMinutes: 7 as unknown as 15,
        includePrerelease: 'yes' as unknown as boolean,
      });
    });
    const s = harness(r).settings.settings;
    expect(['dark', 'light', 'system']).toContain(s.theme);
    expect([15, 30, 60, 180, 360, 720, 1440]).toContain(s.syncIntervalMinutes);
    expect(typeof s.includePrerelease).toBe('boolean');
  });
});

describe('useRepoData · 分类与基线编辑', () => {
  it('setCategory 成功 → rows 立即反映（manual），metaUpdatingRepoIds 清空', async () => {
    await seedSession();
    fake.setFallback(router());
    const r = renderProbe();
    await flush(14);
    expect(harness(r).data.rows).toHaveLength(2);

    let res = false;
    await act(async () => {
      res = await harness(r).data.setCategory(1, '安全与网络');
    });
    expect(res).toBe(true);
    const h = harness(r);
    expect(h.data.metaUpdatingRepoIds).toEqual([]);
    expect(h.data.dataError).toBeNull();
    const row = h.data.rows.find((x) => x.repoId === 1);
    expect(row?.category).toBe('安全与网络');
    expect(row?.categorySource).toBe('manual');
    // 自动分类字段仍可区分
    expect(row?.autoCategory).not.toBe('');
  });

  it('setCategory 非法分类 → false + dataError VALIDATION_ERROR；不存在 repoId → NOT_FOUND', async () => {
    await seedSession();
    fake.setFallback(router());
    const r = renderProbe();
    await flush(14);

    let res = true;
    await act(async () => {
      res = await harness(r).data.setCategory(1, '不存在的分类');
    });
    expect(res).toBe(false);
    expect(harness(r).data.dataError?.code).toBe('VALIDATION_ERROR');

    act(() => harness(r).data.clearDataError());
    expect(harness(r).data.dataError).toBeNull();

    await act(async () => {
      res = await harness(r).data.setCategory(999, '安全与网络');
    });
    expect(res).toBe(false);
    expect(harness(r).data.dataError?.code).toBe('NOT_FOUND');
  });

  it('resetCategory → 回到 auto', async () => {
    await seedSession();
    fake.setFallback(router());
    const r = renderProbe();
    await flush(14);
    await act(async () => {
      await harness(r).data.setCategory(1, '安全与网络');
    });
    await act(async () => {
      await harness(r).data.resetCategory(1);
    });
    const row = harness(r).data.rows.find((x) => x.repoId === 1);
    expect(row?.categorySource).toBe('auto');
    expect(row?.category).toBe(row?.autoCategory);
  });

  it('setBaseline 合法 → baselineStatus 反映；空串等价 resetBaseline（取当前最新 tag）', async () => {
    await seedSession();
    fake.setFallback(router());
    const r = renderProbe();
    await flush(14);
    // 同步后 alpha 基线自动初始化为 v1.2.0 → equal
    let row = harness(r).data.rows.find((x) => x.repoId === 1);
    expect(row?.baselineVersion).toBe('v1.2.0');
    expect(row?.baselineStatus).toBe('equal');
    expect(row?.baselineSource).toBe('init');

    let res = false;
    await act(async () => {
      res = await harness(r).data.setBaseline(1, 'v1.0.0');
    });
    expect(res).toBe(true);
    row = harness(r).data.rows.find((x) => x.repoId === 1);
    expect(row?.baselineVersion).toBe('v1.0.0');
    expect(row?.baselineSource).toBe('manual');
    expect(row?.baselineStatus).toBe('behind');

    await act(async () => {
      res = await harness(r).data.setBaseline(1, '   ');
    });
    expect(res).toBe(true);
    row = harness(r).data.rows.find((x) => x.repoId === 1);
    expect(row?.baselineVersion).toBe('v1.2.0');
    expect(row?.baselineSource).toBe('init');
    expect(row?.baselineStatus).toBe('equal');

    await act(async () => {
      res = await harness(r).data.resetBaseline(1);
    });
    expect(res).toBe(true);
    row = harness(r).data.rows.find((x) => x.repoId === 1);
    expect(row?.baselineVersion).toBe('v1.2.0');
  });

  it('setBaseline 非法字符 → false + VALIDATION_ERROR', async () => {
    await seedSession();
    fake.setFallback(router());
    const r = renderProbe();
    await flush(14);
    let res = true;
    await act(async () => {
      res = await harness(r).data.setBaseline(1, 'v1 0 0');
    });
    expect(res).toBe(false);
    expect(harness(r).data.dataError?.code).toBe('VALIDATION_ERROR');
  });

  it('reload：重新读取存储并重建 rows', async () => {
    const r = renderProbe();
    await flush();
    expect(harness(r).data.rows).toEqual([]);
    await act(async () => {
      await harness(r).data.reload();
    });
    expect(harness(r).data.ready).toBe(true);
    expect(harness(r).data.rows).toEqual([]);
  });
});

describe('openExternalUrl / copyText', () => {
  it('null/空串 → false 且不调用平台；合法 https → true；非白名单 → false', async () => {
    fake.setFallback(router());
    expect(await openExternalUrl(null)).toBe(false);
    expect(await openExternalUrl(undefined)).toBe(false);
    expect(await openExternalUrl('')).toBe(false);
    expect(fake.openings).toHaveLength(0);

    expect(await openExternalUrl('https://github.com/acme/alpha')).toBe(true);
    expect(fake.openings).toEqual(['https://github.com/acme/alpha']);

    // fake 平台对非 https 返回 UNSAFE_URL → false，不记录
    expect(await openExternalUrl('http://github.com/acme/alpha')).toBe(false);
    expect(fake.openings).toHaveLength(1);
  });

  it('openExternal 抛出 → false（不冒泡）', async () => {
    fake.setFallback(router());
    const orig = fake.adapter.openExternal;
    fake.adapter.openExternal = async () => {
      throw new Error('bridge down');
    };
    expect(await openExternalUrl('https://github.com/x/y')).toBe(false);
    fake.adapter.openExternal = orig;
  });

  it('copyText：空值 → false 不调用；正常 → true 并记录文本；平台错误 → false', async () => {
    fake.setFallback(router());
    expect(await copyText(null)).toBe(false);
    expect(await copyText('')).toBe(false);
    expect(fake.copied).toHaveLength(0);

    expect(await copyText('WXYZ-1234')).toBe(true);
    expect(fake.copied).toEqual(['WXYZ-1234']);

    fake.adapter.copyText = async () => err(appError('PLATFORM_ERROR'));
    expect(await copyText('WXYZ-1234')).toBe(false);
  });
});

describe('useAutoSync · 自动同步调度', () => {
  it('已登录且到达间隔 → 自动触发 incremental 同步，并维护 nextAutoSyncAt', async () => {
    await seedSession();
    // 上次成功在 2 小时前，间隔 60 分钟 → 立即到期
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60_000).toISOString();
    await saveSyncSummary({ lastSuccessAt: twoHoursAgo, lastAttemptAt: twoHoursAgo, lastPhase: 'success' });
    fake.setFallback(router());

    const r = renderProbe({ withAutoSync: true });
    await flush(16);
    const h = harness(r);
    expect(h.auth.status).toBe('signed_in');
    expect(h.sync.state.result?.mode).toBe('incremental');
    expect(h.sync.state.phase).toBe('success');
    // 成功后 nextAutoSyncAt ≈ lastSuccessAt + 60min
    const next = h.sync.state.nextAutoSyncAt;
    expect(next).not.toBeNull();
    const expected = Date.parse(h.sync.state.lastSuccessAt as string) + 60 * 60_000;
    expect(Math.abs(Date.parse(next as string) - expected)).toBeLessThanOrEqual(1000);
  });

  it('autoSync=false 或未登录 → 不自动触发，nextAutoSyncAt 为 null', async () => {
    await seedSession();
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60_000).toISOString();
    await saveSyncSummary({ lastSuccessAt: twoHoursAgo, lastAttemptAt: twoHoursAgo, lastPhase: 'success' });
    // 关闭自动同步
    await saveRawSettings({ autoSync: false });
    fake.setFallback(router());

    const r = renderProbe({ withAutoSync: true });
    await flush(12);
    const h = harness(r);
    expect(h.auth.status).toBe('signed_in');
    expect(h.sync.state.result).toBeNull();
    expect(h.sync.state.nextAutoSyncAt).toBeNull();
    // 仅恢复会话的 /user
    expect(fake.httpCalls).toHaveLength(1);
  });

  it('限制同步节流：未到间隔时不触发（lastSuccessAt=now）', async () => {
    await seedSession();
    const nowIso = new Date().toISOString();
    await saveSyncSummary({ lastSuccessAt: nowIso, lastAttemptAt: nowIso, lastPhase: 'success' });
    fake.setFallback(router());
    const r = renderProbe({ withAutoSync: true });
    await flush(12);
    const h = harness(r);
    expect(h.auth.status).toBe('signed_in');
    expect(h.sync.state.result).toBeNull();
    expect(h.sync.state.nextAutoSyncAt).not.toBeNull();
    expect(Date.parse(h.sync.state.nextAutoSyncAt as string)).toBeGreaterThan(Date.now());
  });

  it('卸载 useAutoSync 清理定时器（不抛错）', async () => {
    await seedSession();
    fake.setFallback(router());
    const r = renderProbe({ withAutoSync: true });
    await flush(14);
    expect(harness(r).auth.status).toBe('signed_in');
    await r.unmount();
    __resetHooksForTests();
    expect(getState().auth.status).toBe('signed_in'); // 卸载只清理定时器/订阅，不销毁 store 状态
    expect(getState().sync.phase).toBe('success');
  });
});

async function saveSettingsWithClientId(): Promise<void> {
  const { saveSettings, DEFAULT_SETTINGS } = await import('@/lib/storage');
  await saveSettings({ ...DEFAULT_SETTINGS, clientId: 'cid-dev' });
}

async function saveRawSettings(patch: Record<string, unknown>): Promise<void> {
  const { loadSettings, saveSettings } = await import('@/lib/storage');
  const cur = await loadSettings();
  await saveSettings({ ...cur, ...patch } as never);
}
