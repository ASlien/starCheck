import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_SYNC_PROXY,
  DEFAULT_SYNC_ROUTE,
  MAX_API_URL_LENGTH,
  PROXIED_API_HOST,
  SYNC_PROXY_PRESETS,
  SYNC_ROUTE_OPTIONS,
  activeSyncProxyPrefix,
  buildProxyApiUrl,
  getApiRouteConfig,
  resetApiRouteConfig,
  setApiRouteConfig,
} from '@/lib/sync-route';
import { UPDATE_PROXY_PRESETS } from '@/lib/update-route';
import { sanitizeSettings } from '@/lib/storage';
import { fetchAllStarred, fetchCurrentUser, fetchDeviceCode } from '@/lib/github';
import { __setPlatformForTests } from '@/lib/platform';
import { createFakePlatform, jsonResponse, starredItem, userJson, type FakePlatform } from '../helpers/fakes';

/**
 * v1.1.5：同步线路（同步加速代理）纯逻辑 + 运行时配置 + github 请求层透传。
 * 零真实网络；默认必须保持直连（不把 Token 交给任何代理）。
 */

let fake: FakePlatform;

beforeEach(() => {
  fake = createFakePlatform();
  resetApiRouteConfig();
});

afterEach(() => {
  resetApiRouteConfig();
  __setPlatformForTests(null);
});

describe('sync-route 常量', () => {
  it('默认直连、默认代理与下载线路预设一致，仅代理 api.github.com', () => {
    expect(SYNC_ROUTE_OPTIONS).toEqual(['direct', 'proxy']);
    expect(DEFAULT_SYNC_ROUTE).toBe('direct');
    expect(DEFAULT_SYNC_PROXY).toBe('https://gh-proxy.com/');
    expect(SYNC_PROXY_PRESETS).toEqual(UPDATE_PROXY_PRESETS);
    expect(PROXIED_API_HOST).toBe('api.github.com');
  });
});

describe('sync-route.buildProxyApiUrl', () => {
  it('合法 api.github.com 地址 + 合法前缀 → 前缀拼接（保留查询串）', () => {
    expect(buildProxyApiUrl('https://api.github.com/user', 'https://gh-proxy.com/')).toBe(
      'https://gh-proxy.com/https://api.github.com/user',
    );
    expect(
      buildProxyApiUrl('https://api.github.com/user/starred?per_page=100&page=2', 'https://gh-proxy.org'),
    ).toBe('https://gh-proxy.org/https://api.github.com/user/starred?per_page=100&page=2');
    expect(buildProxyApiUrl('https://api.github.com/repos/ASlien/starCheck/releases/latest', 'https://proxy.example.com/gh')).toBe(
      'https://proxy.example.com/gh/https://api.github.com/repos/ASlien/starCheck/releases/latest',
    );
  });

  it('仅允许 api.github.com：github.com / 其它主机 / 根路径 / 非 https / 带凭证 / 超长 → null', () => {
    const bad: Array<[string, string]> = [
      ['https://github.com/login/device/code', 'https://gh-proxy.com/'],
      ['https://evil.example.com/user', 'https://gh-proxy.com/'],
      ['http://api.github.com/user', 'https://gh-proxy.com/'],
      ['https://user:pass@api.github.com/user', 'https://gh-proxy.com/'],
      ['https://api.github.com/', 'https://gh-proxy.com/'],
      ['https://api.github.com', 'https://gh-proxy.com/'],
      ['not a url', 'https://gh-proxy.com/'],
      ['', 'https://gh-proxy.com/'],
      [`https://api.github.com/${'a'.repeat(MAX_API_URL_LENGTH)}`, 'https://gh-proxy.com/'],
    ];
    for (const [url, prefix] of bad) expect(buildProxyApiUrl(url, prefix)).toBeNull();
  });

  it('前缀非法 → null（http / 带 query / 带凭证 / 空串 / 非字符串）', () => {
    const url = 'https://api.github.com/user';
    for (const prefix of ['http://gh-proxy.com/', 'https://gh-proxy.com/?a=1', 'https://u:p@gh-proxy.com/', '', '   ']) {
      expect(buildProxyApiUrl(url, prefix)).toBeNull();
    }
    expect(buildProxyApiUrl(url, null as unknown as string)).toBeNull();
  });
});

describe('sync-route 运行时配置', () => {
  it('默认配置为直连：activeSyncProxyPrefix 恒为 null', () => {
    expect(getApiRouteConfig()).toEqual({ route: 'direct', proxy: 'https://gh-proxy.com/' });
    expect(activeSyncProxyPrefix()).toBeNull();
    expect(activeSyncProxyPrefix('https://api.github.com/user')).toBeNull();
  });

  it('proxy 模式：仅 api.github.com 地址返回归一化前缀；其它主机 / 非法地址 → null', () => {
    setApiRouteConfig({ route: 'proxy', proxy: 'https://gh-proxy.org' });
    expect(getApiRouteConfig()).toEqual({ route: 'proxy', proxy: 'https://gh-proxy.org/' });
    expect(activeSyncProxyPrefix()).toBe('https://gh-proxy.org/');
    expect(activeSyncProxyPrefix('https://api.github.com/user')).toBe('https://gh-proxy.org/');
    expect(activeSyncProxyPrefix('https://github.com/login/device/code')).toBeNull();
    expect(activeSyncProxyPrefix('https://evil.example.com/user')).toBeNull();
    expect(activeSyncProxyPrefix('not a url')).toBeNull();
  });

  it('非法配置回退默认（route → direct，proxy → 默认前缀），reset 恢复直连', () => {
    setApiRouteConfig({ route: 'auto', proxy: 'http://bad/' });
    expect(getApiRouteConfig()).toEqual({ route: 'direct', proxy: DEFAULT_SYNC_PROXY });
    setApiRouteConfig({ route: 'proxy', proxy: 'https://proxy.example.com/gh' });
    expect(getApiRouteConfig()).toEqual({ route: 'proxy', proxy: 'https://proxy.example.com/gh/' });
    resetApiRouteConfig();
    expect(getApiRouteConfig()).toEqual({ route: 'direct', proxy: DEFAULT_SYNC_PROXY });
  });
});

describe('storage.sanitizeSettings · 同步线路字段', () => {
  it('旧数据缺字段 → 默认直连 + 默认代理（不升 schemaVersion）', () => {
    const s = sanitizeSettings({ schemaVersion: 1, theme: 'dark' });
    expect(s.syncRoute).toBe('direct');
    expect(s.syncProxy).toBe('https://gh-proxy.com/');
    expect(s.schemaVersion).toBe(1);
  });

  it('合法值保留（代理前缀归一化），非法值回退默认', () => {
    const ok = sanitizeSettings({ syncRoute: 'proxy', syncProxy: 'https://proxy.example.com/gh' });
    expect(ok.syncRoute).toBe('proxy');
    expect(ok.syncProxy).toBe('https://proxy.example.com/gh/');
    const bad = sanitizeSettings({ syncRoute: 'auto', syncProxy: 'http://insecure.example/' });
    expect(bad.syncRoute).toBe('direct');
    expect(bad.syncProxy).toBe('https://gh-proxy.com/');
  });
});

describe('github 请求层 · proxyPrefix 透传', () => {
  it('默认直连：api.github.com 请求不带 proxyPrefix', async () => {
    fake.enqueue(jsonResponse(200, userJson({ login: 'aslien', id: 1 })));
    const res = await fetchCurrentUser('tok');
    expect(res.ok).toBe(true);
    expect(fake.httpCalls).toHaveLength(1);
    const call = fake.httpCalls[0]!;
    expect(call.url).toBe('https://api.github.com/user');
    expect(call.proxyPrefix).toBeUndefined();
  });

  it('开启加速代理：api.github.com GET 请求携带归一化 proxyPrefix，且仍带 Authorization 头', async () => {
    setApiRouteConfig({ route: 'proxy', proxy: 'https://gh-proxy.org' });
    fake.enqueue(jsonResponse(200, userJson({ login: 'aslien', id: 1 })));
    await fetchCurrentUser('tok');
    const first = fake.httpCalls[0]!;
    expect(first.url).toBe('https://api.github.com/user');
    expect(first.proxyPrefix).toBe('https://gh-proxy.org/');
    expect(first.headers?.Authorization).toBe('Bearer tok');

    fake.enqueue(jsonResponse(200, [starredItem({ id: 1, full_name: 'ASlien/starCheck' })]));
    await fetchAllStarred('tok');
    const second = fake.httpCalls[1]!;
    expect(second.url).toContain('https://api.github.com/user/starred?per_page=100&page=1');
    expect(second.proxyPrefix).toBe('https://gh-proxy.org/');
  });

  it('OAuth 设备码端点（github.com）即使开启加速代理也绝不携带 proxyPrefix', async () => {
    setApiRouteConfig({ route: 'proxy', proxy: 'https://gh-proxy.com/' });
    fake.enqueue(jsonResponse(200, { device_code: 'd', user_code: 'ABCD-EFGH', verification_uri: 'https://github.com/login/device', expires_in: 900, interval: 5 }));
    await fetchDeviceCode('client-id', 'read:user');
    const call = fake.httpCalls[0]!;
    expect(call.url).toBe('https://github.com/login/device/code');
    expect(call.proxyPrefix).toBeUndefined();
  });
});
