import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS,
  STORAGE_KEYS,
  clearAccountData,
  clearAllData,
  loadMetaMap,
  loadProfile,
  loadReleases,
  loadRepos,
  loadSession,
  loadSettings,
  loadSyncSummary,
  loadUpdateState,
  sanitizeSettings,
  saveMetaMap,
  saveProfile,
  saveReleases,
  saveRepos,
  saveSession,
  saveSettings,
  saveSyncSummary,
  saveUpdateState,
} from '@/lib/storage';
import type { AuthSession, RepoMeta, SyncSummary, UserProfile } from '@/lib/types';
import { createFakePlatform, type FakePlatform } from '../helpers/fakes';

let fake: FakePlatform;
beforeEach(() => {
  fake = createFakePlatform();
});

const SESSION: AuthSession = {
  token: 'gho_fake_token_for_tests_only',
  tokenType: 'oauth',
  scope: 'read:user',
  obtainedAt: '2026-12-24T00:00:00.000Z',
  login: 'aslien',
  githubUserId: 4242,
};

const PROFILE: UserProfile = {
  login: 'aslien',
  githubUserId: 4242,
  name: '林',
  avatarUrl: 'https://avatars.githubusercontent.com/u/4242?v=4',
  htmlUrl: 'https://github.com/aslien',
};

describe('storage.STORAGE_KEYS / DEFAULT_SETTINGS', () => {
  it('键名与契约一致', () => {
    expect(STORAGE_KEYS).toEqual({
      settings: 'sc.v1.settings',
      session: 'sc.v1.session',
      profile: 'sc.v1.profile',
      repos: 'sc.v1.repos',
      releases: 'sc.v1.releases',
      meta: 'sc.v1.meta',
      sync: 'sc.v1.sync',
      update: 'sc.v1.update',
    });
  });

  it('默认设置', () => {
    expect(DEFAULT_SETTINGS).toEqual({
      schemaVersion: 1,
      includePrerelease: true,
      autoSync: true,
      syncIntervalMinutes: 60,
      theme: 'dark',
      locale: 'zh-CN',
      exitBehavior: 'quit',
      autoLaunch: false,
      autoCheckUpdates: true,
      updateRoute: 'auto',
      updateProxy: 'https://gh-proxy.com/',
      syncRoute: 'direct',
      syncProxy: 'https://gh-proxy.com/',
      clientId: '',
    });
  });
});

describe('storage.sanitizeSettings', () => {
  it('非对象 → 默认值', () => {
    for (const raw of [null, undefined, 42, 'x', [], true]) {
      expect(sanitizeSettings(raw)).toEqual({ ...DEFAULT_SETTINGS });
    }
  });

  it('合法字段保留，脏字段回退默认', () => {
    const out = sanitizeSettings({
      schemaVersion: 1,
      includePrerelease: false,
      autoSync: false,
      syncIntervalMinutes: 180,
      theme: 'light',
      clientId: '  my-client-id  ',
    });
    expect(out).toEqual({
      schemaVersion: 1,
      includePrerelease: false,
      autoSync: false,
      syncIntervalMinutes: 180,
      theme: 'light',
      locale: 'zh-CN',
      exitBehavior: 'quit',
      autoLaunch: false,
      autoCheckUpdates: true,
      updateRoute: 'auto',
      updateProxy: 'https://gh-proxy.com/',
      syncRoute: 'direct',
      syncProxy: 'https://gh-proxy.com/',
      clientId: 'my-client-id',
    });
  });

  it('类型错误 / 枚举外取值回退默认', () => {
    const out = sanitizeSettings({
      schemaVersion: 1,
      includePrerelease: 'yes',
      autoSync: 0,
      syncIntervalMinutes: 7,
      theme: 'blue',
      clientId: 123,
    });
    expect(out).toEqual({ ...DEFAULT_SETTINGS });
  });

  it('syncIntervalMinutes 非数字 / theme=system 合法', () => {
    expect(sanitizeSettings({ syncIntervalMinutes: '60' }).syncIntervalMinutes).toBe(60);
    expect(sanitizeSettings({ theme: 'system' }).theme).toBe('system');
    expect(sanitizeSettings({ syncIntervalMinutes: 1440 }).syncIntervalMinutes).toBe(1440);
  });

  it('schemaVersion 始终归一为 1', () => {
    expect(sanitizeSettings({ schemaVersion: 9, theme: 'light' }).schemaVersion).toBe(1);
  });

  it('v1.3：6 套主题白名单与双语 locale 白名单，非法分别回退 dark / zh-CN', () => {
    for (const theme of ['dark', 'light', 'system', 'nebula', 'aurora', 'solar'] as const) {
      expect(sanitizeSettings({ theme }).theme).toBe(theme);
    }
    expect(sanitizeSettings({ theme: 'nebula', locale: 'en-US' })).toEqual({
      ...DEFAULT_SETTINGS,
      theme: 'nebula',
      locale: 'en-US',
    });
    expect(sanitizeSettings({ theme: 'invalid', locale: 'fr-FR' })).toEqual({
      ...DEFAULT_SETTINGS,
      theme: 'dark',
      locale: 'zh-CN',
    });
    // 旧数据缺 locale 自动回退默认，不升 schemaVersion
    expect(sanitizeSettings({ schemaVersion: 1, theme: 'light' })).toEqual({
      ...DEFAULT_SETTINGS,
      theme: 'light',
    });
  });

  it('v1.4：exitBehavior 白名单与 autoLaunch 布尔校验，非法回退 quit / false', () => {
    expect(sanitizeSettings({ exitBehavior: 'tray', autoLaunch: true })).toEqual({
      ...DEFAULT_SETTINGS,
      exitBehavior: 'tray',
      autoLaunch: true,
    });
    for (const bad of ['minimize', 'TRAY', 1, null, {}, '', undefined]) {
      expect(sanitizeSettings({ exitBehavior: bad }).exitBehavior).toBe('quit');
    }
    for (const bad of ['true', 1, null, {}, '', undefined]) {
      expect(sanitizeSettings({ autoLaunch: bad }).autoLaunch).toBe(false);
    }
    // 旧数据缺两字段自动回退默认，不升 schemaVersion
    expect(sanitizeSettings({ schemaVersion: 1, theme: 'light' })).toEqual({
      ...DEFAULT_SETTINGS,
      theme: 'light',
    });
  });

  it('v1.5：autoCheckUpdates 布尔校验，缺失/非布尔回退 true（旧数据兼容，不升 schemaVersion）', () => {
    expect(sanitizeSettings({ autoCheckUpdates: false }).autoCheckUpdates).toBe(false);
    expect(sanitizeSettings({ autoCheckUpdates: true }).autoCheckUpdates).toBe(true);
    for (const bad of ['false', 0, 1, null, {}, [], '', undefined]) {
      expect(sanitizeSettings({ autoCheckUpdates: bad }).autoCheckUpdates).toBe(true);
    }
    // 旧数据（缺 autoCheckUpdates）→ 默认 true，schemaVersion 仍为 1
    const legacy = sanitizeSettings({
      schemaVersion: 1,
      includePrerelease: true,
      autoSync: true,
      syncIntervalMinutes: 60,
      theme: 'dark',
      locale: 'zh-CN',
      exitBehavior: 'quit',
      autoLaunch: false,
      clientId: '',
    });
    expect(legacy).toEqual({ ...DEFAULT_SETTINGS });
    expect(legacy.autoCheckUpdates).toBe(true);
    expect(legacy.schemaVersion).toBe(1);
  });

  it('v1.1.4：updateRoute 三态白名单与 updateProxy 前缀归一化，缺失/非法回退默认（不升 schemaVersion）', () => {
    for (const route of ['auto', 'direct', 'proxy'] as const) {
      expect(sanitizeSettings({ updateRoute: route }).updateRoute).toBe(route);
    }
    for (const bad of ['fast', 'AUTO', ' direct ', 1, null, {}, [], '', undefined]) {
      expect(sanitizeSettings({ updateRoute: bad }).updateRoute, String(bad)).toBe('auto');
    }

    // 合法 https 前缀被归一化（自动补尾部 /、去空白）
    expect(sanitizeSettings({ updateProxy: 'https://gh-proxy.org' }).updateProxy).toBe('https://gh-proxy.org/');
    expect(sanitizeSettings({ updateProxy: '  https://proxy.example.com/gh  ' }).updateProxy).toBe(
      'https://proxy.example.com/gh/',
    );

    // 非法前缀（http / 带 query / 带 hash / 带凭证 / 空 host / 非字符串）→ 默认前缀
    for (const bad of [
      'http://gh-proxy.com/',
      'https://gh-proxy.com/?a=1',
      'https://gh-proxy.com/#x',
      'https://user:pass@gh-proxy.com/',
      'https:///path',
      'gh-proxy.com',
      '',
      123,
      null,
      {},
      undefined,
    ]) {
      expect(sanitizeSettings({ updateProxy: bad }).updateProxy, String(bad)).toBe('https://gh-proxy.com/');
    }

    // 旧数据（缺 updateRoute / updateProxy）→ 默认值，schemaVersion 仍为 1
    const legacy = sanitizeSettings({
      schemaVersion: 1,
      includePrerelease: true,
      autoSync: true,
      syncIntervalMinutes: 60,
      theme: 'dark',
      locale: 'zh-CN',
      exitBehavior: 'quit',
      autoLaunch: false,
      autoCheckUpdates: true,
      clientId: '',
    });
    expect(legacy.updateRoute).toBe('auto');
    expect(legacy.updateProxy).toBe('https://gh-proxy.com/');
    expect(legacy.schemaVersion).toBe(1);
    expect(legacy).toEqual({ ...DEFAULT_SETTINGS });
  });
});

describe('storage.loadSettings / saveSettings', () => {
  it('缺失 → 默认值', async () => {
    expect(await loadSettings()).toEqual({ ...DEFAULT_SETTINGS });
  });

  it('损坏 JSON → 默认值（不抛）', async () => {
    fake.plain.map.set(STORAGE_KEYS.settings, '{not json');
    expect(await loadSettings()).toEqual({ ...DEFAULT_SETTINGS });
  });

  it('schemaVersion 非 1 → 回退默认并备份原值到 sc.v1.settings.bak', async () => {
    const raw = JSON.stringify({ schemaVersion: 2, theme: 'light', autoSync: false });
    fake.plain.map.set(STORAGE_KEYS.settings, raw);
    expect(await loadSettings()).toEqual({ ...DEFAULT_SETTINGS });
    expect(fake.plain.map.get('sc.v1.settings.bak')).toBe(raw);
    expect(fake.plain.map.get(STORAGE_KEYS.settings)).toBe(raw); // 不覆盖原值
  });

  it('读取失败（KV 抛错）→ 默认值', async () => {
    fake.plain.failOnGet = true;
    expect(await loadSettings()).toEqual({ ...DEFAULT_SETTINGS });
  });

  it('saveSettings 写入并 trim/归一；写入失败 → STORAGE_ERROR', async () => {
    const okRes = await saveSettings({ ...DEFAULT_SETTINGS, theme: 'light', clientId: '  abc ' });
    expect(okRes.ok).toBe(true);
    const stored = JSON.parse(fake.plain.map.get(STORAGE_KEYS.settings) as string);
    expect(stored.theme).toBe('light');
    expect(stored.clientId).toBe('abc');
    expect(await loadSettings()).toEqual({ ...DEFAULT_SETTINGS, theme: 'light', clientId: 'abc' });

    fake.plain.failOnSet = true;
    const bad = await saveSettings({ ...DEFAULT_SETTINGS });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error.code).toBe('STORAGE_ERROR');
  });
});

describe('storage.session（安全存储）', () => {
  it('保存到安全存储键 sc.v1.session（不落明文存储）', async () => {
    const res = await saveSession(SESSION);
    expect(res.ok).toBe(true);
    expect(fake.secure.map.has(STORAGE_KEYS.session)).toBe(true);
    expect(fake.plain.map.has(STORAGE_KEYS.session)).toBe(false);
    expect(await loadSession()).toEqual(SESSION);
  });

  it('saveSession(null) 删除安全键', async () => {
    await saveSession(SESSION);
    const res = await saveSession(null);
    expect(res.ok).toBe(true);
    expect(fake.secure.map.has(STORAGE_KEYS.session)).toBe(false);
    expect(await loadSession()).toBeNull();
  });

  it('校验失败（token 空 / githubUserId 非数字 / 非 JSON / 缺 login）→ null', async () => {
    fake.secure.map.set(STORAGE_KEYS.session, JSON.stringify({ ...SESSION, token: '' }));
    expect(await loadSession()).toBeNull();
    fake.secure.map.set(STORAGE_KEYS.session, JSON.stringify({ ...SESSION, githubUserId: 'x' }));
    expect(await loadSession()).toBeNull();
    fake.secure.map.set(STORAGE_KEYS.session, 'not-json');
    expect(await loadSession()).toBeNull();
    fake.secure.map.set(STORAGE_KEYS.session, JSON.stringify({ ...SESSION, login: '' }));
    expect(await loadSession()).toBeNull();
  });

  it('安全存储读失败 → null；写失败 → STORAGE_ERROR（不落明文）', async () => {
    fake.secure.failOnGet = true;
    expect(await loadSession()).toBeNull();
    fake.secure.failOnGet = false;
    fake.secure.failOnSet = true;
    const res = await saveSession(SESSION);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe('STORAGE_ERROR');
    expect(fake.plain.map.has(STORAGE_KEYS.session)).toBe(false);
  });
});

describe('storage.profile / repos / releases / meta / sync', () => {
  it('profile 往返；非法数据 → null', async () => {
    await saveProfile(PROFILE);
    expect(await loadProfile()).toEqual(PROFILE);
    fake.plain.map.set(STORAGE_KEYS.profile, JSON.stringify({ login: '', githubUserId: 1 }));
    expect(await loadProfile()).toBeNull();
    fake.plain.map.set(STORAGE_KEYS.profile, '[]');
    expect(await loadProfile()).toBeNull();
  });

  it('saveProfile(null) 删除键', async () => {
    await saveProfile(PROFILE);
    await saveProfile(null);
    expect(fake.plain.map.has(STORAGE_KEYS.profile)).toBe(false);
  });

  it('repos：损坏/非数组 → []；条目缺 repoId/fullName 被过滤', async () => {
    fake.plain.map.set(STORAGE_KEYS.repos, '{broken');
    expect(await loadRepos()).toEqual([]);
    fake.plain.map.set(STORAGE_KEYS.repos, JSON.stringify({ not: 'array' }));
    expect(await loadRepos()).toEqual([]);
    fake.plain.map.set(STORAGE_KEYS.repos, JSON.stringify([{ repoId: 1 }, { fullName: 'a/b' }, { repoId: 2, fullName: 'a/b' }]));
    const repos = await loadRepos();
    expect(repos.length).toBe(1);
    expect(repos[0]!.repoId).toBe(2);
    expect(repos[0]!.owner).toBe('a');
    expect(repos[0]!.name).toBe('b');
    expect(repos[0]!.topics).toEqual([]);
    expect(repos[0]!.htmlUrl).toBe('https://github.com/a/b');
  });

  it('repos 往返', async () => {
    const repos = [
      {
        repoId: 1,
        fullName: 'a/b',
        owner: 'a',
        name: 'b',
        description: null,
        htmlUrl: 'https://github.com/a/b',
        language: null,
        topics: ['x'],
        stargazersCount: 3,
        archived: false,
        fork: false,
        isPrivate: false,
        defaultBranch: 'main',
        pushedAt: null,
        starredAt: null,
      },
    ];
    const r = await saveRepos(repos);
    expect(r.ok).toBe(true);
    expect(await loadRepos()).toEqual(repos);
  });

  it('releases：非对象 → {}；条目 status 非法被过滤；往返保留嵌套 snapshot', async () => {
    fake.plain.map.set(STORAGE_KEYS.releases, JSON.stringify(['x']));
    expect(await loadReleases()).toEqual({});

    const map = {
      '5': {
        status: 'ok' as const,
        latest: {
          releaseId: 9,
          tagName: 'v1.2.0',
          title: 'R',
          htmlUrl: 'https://github.com/a/b/releases/tag/v1.2.0',
          publishedAt: '2026-12-24T00:15:00Z',
          createdAt: '2026-12-24T00:00:00Z',
          prerelease: false,
        },
        latestStable: null,
        latestPrerelease: null,
        fetchedAt: '2026-12-24T00:20:00Z',
        includePrerelease: true,
        basedOnPushedAt: '2026-12-01T00:00:00Z',
        errorCode: null,
      },
      '6': {
        status: 'error' as const,
        latest: null,
        latestStable: null,
        latestPrerelease: null,
        fetchedAt: null,
        includePrerelease: false,
        basedOnPushedAt: null,
        errorCode: 'SERVER_ERROR' as const,
      },
    };
    await saveReleases(map);
    expect(await loadReleases()).toEqual(map);

    fake.plain.map.set(STORAGE_KEYS.releases, JSON.stringify({ '1': { status: 'weird' } }));
    expect(await loadReleases()).toEqual({});
  });

  it('meta：往返与校验', async () => {
    const meta: Record<string, RepoMeta> = {
      '7': {
        repoId: 7,
        category: '开发工具',
        categorySource: 'manual',
        baselineVersion: 'v1.0.0',
        baselineSource: 'manual',
        baselineInitialized: true,
        updatedAt: '2026-12-24T00:00:00Z',
      },
    };
    await saveMetaMap(meta);
    expect(await loadMetaMap()).toEqual(meta);
    fake.plain.map.set(STORAGE_KEYS.meta, JSON.stringify({ '7': { repoId: 7 }, '8': { repoId: 'x', category: 'a' } }));
    expect(await loadMetaMap()).toEqual({});
  });

  it('sync summary：缺失/损坏 → 默认 {null,null,null}；往返', async () => {
    expect(await loadSyncSummary()).toEqual({ lastSuccessAt: null, lastAttemptAt: null, lastPhase: null });
    fake.plain.map.set(STORAGE_KEYS.sync, 'bad');
    expect(await loadSyncSummary()).toEqual({ lastSuccessAt: null, lastAttemptAt: null, lastPhase: null });
    const s: SyncSummary = { lastSuccessAt: '2026-12-24T00:30:00Z', lastAttemptAt: '2026-12-24T00:30:00Z', lastPhase: 'success' };
    await saveSyncSummary(s);
    expect(await loadSyncSummary()).toEqual(s);
    fake.plain.map.set(STORAGE_KEYS.sync, JSON.stringify({ lastSuccessAt: 'x', lastAttemptAt: 'y', lastPhase: 'weird' }));
    expect(await loadSyncSummary()).toEqual({ lastSuccessAt: 'x', lastAttemptAt: 'y', lastPhase: null });
  });
});

describe('storage.update state（v1.5：sc.v1.update，设备级）', () => {
  it('缺失/损坏 → 默认 {null,null,null}', async () => {
    expect(await loadUpdateState()).toEqual({ lastCheckAt: null, latestVersion: null, dismissedVersion: null });
    fake.plain.map.set(STORAGE_KEYS.update, '{broken');
    expect(await loadUpdateState()).toEqual({ lastCheckAt: null, latestVersion: null, dismissedVersion: null });
    fake.plain.map.set(STORAGE_KEYS.update, JSON.stringify(['x']));
    expect(await loadUpdateState()).toEqual({ lastCheckAt: null, latestVersion: null, dismissedVersion: null });
  });

  it('往返；脏字段回退 null', async () => {
    const state = { lastCheckAt: '2026-12-29T02:00:00.000Z', latestVersion: '1.2.0', dismissedVersion: '1.2.0' };
    const res = await saveUpdateState(state);
    expect(res.ok).toBe(true);
    expect(JSON.parse(fake.plain.map.get(STORAGE_KEYS.update) as string)).toEqual(state);
    expect(await loadUpdateState()).toEqual(state);

    fake.plain.map.set(
      STORAGE_KEYS.update,
      JSON.stringify({ lastCheckAt: 123, latestVersion: '', dismissedVersion: { v: 1 } }),
    );
    expect(await loadUpdateState()).toEqual({ lastCheckAt: null, latestVersion: null, dismissedVersion: null });
  });

  it('读取失败 → 默认值；写入失败 → STORAGE_ERROR', async () => {
    fake.plain.failOnGet = true;
    expect(await loadUpdateState()).toEqual({ lastCheckAt: null, latestVersion: null, dismissedVersion: null });
    fake.plain.failOnGet = false;
    fake.plain.failOnSet = true;
    const bad = await saveUpdateState({ lastCheckAt: null, latestVersion: null, dismissedVersion: null });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error.code).toBe('STORAGE_ERROR');
  });

  it('退出登录（clearAccountData）保留 update 状态；clearAllData 一并清除', async () => {
    const state = { lastCheckAt: '2026-12-29T02:00:00.000Z', latestVersion: '1.2.0', dismissedVersion: null };
    await saveUpdateState(state);
    await saveSession(SESSION);
    const account = await clearAccountData();
    expect(account.ok).toBe(true);
    expect(fake.plain.map.has(STORAGE_KEYS.update)).toBe(true);
    expect(await loadUpdateState()).toEqual(state);

    const all = await clearAllData();
    expect(all.ok).toBe(true);
    expect(fake.plain.map.has(STORAGE_KEYS.update)).toBe(false);
  });
});

describe('storage.clearAccountData / clearAllData', () => {
  async function seed(): Promise<void> {
    await saveSettings({ ...DEFAULT_SETTINGS, theme: 'light', clientId: 'keep-me' });
    await saveSession(SESSION);
    await saveProfile(PROFILE);
    await saveRepos([]);
    await saveReleases({});
    await saveMetaMap({});
    await saveSyncSummary({ lastSuccessAt: 't', lastAttemptAt: 't', lastPhase: 'success' });
  }

  it('clearAccountData 删除 6 个账号键、保留 settings', async () => {
    await seed();
    const res = await clearAccountData();
    expect(res.ok).toBe(true);
    expect(fake.secure.map.has(STORAGE_KEYS.session)).toBe(false);
    for (const k of [STORAGE_KEYS.profile, STORAGE_KEYS.repos, STORAGE_KEYS.releases, STORAGE_KEYS.meta, STORAGE_KEYS.sync]) {
      expect(fake.plain.map.has(k), k).toBe(false);
    }
    expect(fake.plain.map.has(STORAGE_KEYS.settings)).toBe(true);
    expect((await loadSettings()).clientId).toBe('keep-me');
  });

  it('clearAccountData：某一键失败仍尽力清除其余，并返回 STORAGE_ERROR', async () => {
    await seed();
    fake.secure.failOnRemove = true;
    const res = await clearAccountData();
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe('STORAGE_ERROR');
    expect(fake.secure.map.has(STORAGE_KEYS.session)).toBe(true); // 失败的那个没删掉
    expect(fake.plain.map.has(STORAGE_KEYS.repos)).toBe(false); // 其余仍被清除
    expect(fake.plain.map.has(STORAGE_KEYS.meta)).toBe(false);
    expect(fake.plain.map.has(STORAGE_KEYS.settings)).toBe(true);
  });

  it('clearAllData 连 settings 一并删除', async () => {
    await seed();
    const res = await clearAllData();
    expect(res.ok).toBe(true);
    expect(fake.plain.map.size).toBe(0);
    expect(fake.secure.map.size).toBe(0);
  });
});
