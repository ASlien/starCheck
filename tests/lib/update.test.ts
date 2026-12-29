import { beforeEach, describe, expect, it } from 'vitest';
import {
  RELEASES_LATEST_URL,
  UPDATE_CHECK_TIMEOUT_MS,
  checkForAppUpdate,
  detectArchHint,
  formatBytes,
  mapUpdateHttpError,
  parseAppRelease,
  pickUpdateAsset,
  resolveDownloadUrl,
  targetFromPlatform,
  type AppRelease,
  type UpdateAsset,
} from '@/lib/update';
import { appError, err, ok } from '@/lib/errors';
import { createFakePlatform, jsonResponse, textResponse, type FakePlatform } from '../helpers/fakes';

let fake: FakePlatform;

beforeEach(() => {
  fake = createFakePlatform();
});

const WIN_ASSET: UpdateAsset = {
  name: 'starCheck-1.3.0-win-x64-setup.exe',
  url: 'https://github.com/ASlien/starCheck/releases/download/v1.3.0/starCheck-1.3.0-win-x64-setup.exe',
  size: 92_000_000,
};
const MAC_X64: UpdateAsset = {
  name: 'starCheck-1.3.0-mac-x64.dmg',
  url: 'https://github.com/ASlien/starCheck/releases/download/v1.3.0/starCheck-1.3.0-mac-x64.dmg',
  size: 100_000_000,
};
const MAC_ARM: UpdateAsset = {
  name: 'starCheck-1.3.0-mac-arm64.dmg',
  url: 'https://github.com/ASlien/starCheck/releases/download/v1.3.0/starCheck-1.3.0-mac-arm64.dmg',
  size: 98_000_000,
};
const APK_ASSET: UpdateAsset = {
  name: 'starCheck-1.3.0-android.apk',
  url: 'https://github.com/ASlien/starCheck/releases/download/v1.3.0/starCheck-1.3.0-android.apk',
  size: 30_000_000,
};

const RELEASE: AppRelease = {
  version: '1.3.0',
  tagName: 'v1.3.0',
  title: 'starCheck v1.3.0',
  notes: '### 更新\n- 在线检查更新',
  publishedAt: '2026-12-29T02:00:00Z',
  htmlUrl: 'https://github.com/ASlien/starCheck/releases/tag/v1.3.0',
  assets: [WIN_ASSET, MAC_X64, MAC_ARM, APK_ASSET],
};

/** 构造 GitHub `/releases/latest` 响应体 */
function releaseJson(patch: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    tag_name: 'v1.3.0',
    name: 'starCheck v1.3.0',
    body: '### 更新\n- 在线检查更新',
    published_at: '2026-12-29T02:00:00Z',
    html_url: 'https://github.com/ASlien/starCheck/releases/tag/v1.3.0',
    assets: [
      { name: WIN_ASSET.name, browser_download_url: WIN_ASSET.url, size: WIN_ASSET.size },
      { name: MAC_X64.name, browser_download_url: MAC_X64.url, size: MAC_X64.size },
      { name: MAC_ARM.name, browser_download_url: MAC_ARM.url, size: MAC_ARM.size },
      { name: APK_ASSET.name, browser_download_url: APK_ASSET.url, size: APK_ASSET.size },
    ],
    ...patch,
  };
}

describe('update.parseAppRelease · 解析 GitHub Release 载荷', () => {
  it('合法载荷 → version/title/notes/publishedAt/htmlUrl/assets', () => {
    const res = parseAppRelease(releaseJson());
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data).toEqual(RELEASE);
  });

  it('tag_name 去 v 前缀并保留 prerelease 段；name 空 → title=null；body 非字符串 → notes=null', () => {
    const res = parseAppRelease(
      releaseJson({ tag_name: 'v2.0.0-rc.1', name: '   ', body: null, published_at: '' }),
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.version).toBe('2.0.0-rc.1');
    expect(res.data.tagName).toBe('v2.0.0-rc.1');
    expect(res.data.title).toBeNull();
    expect(res.data.notes).toBeNull();
    expect(res.data.publishedAt).toBeNull();
  });

  it('缺失/非法字段 → INVALID_RESPONSE', () => {
    const bad: unknown[] = [
      null,
      [],
      'x',
      releaseJson({ tag_name: '' }),
      releaseJson({ html_url: '' }),
      releaseJson({ html_url: 'https://evil.example/releases/v1.3.0' }),
      releaseJson({ html_url: 'http://github.com/ASlien/starCheck/releases/tag/v1.3.0' }),
      releaseJson({ tag_name: 'nightly-2026' }),
      releaseJson({ tag_name: 'v' }),
    ];
    for (const payload of bad) {
      const res = parseAppRelease(payload);
      expect(res.ok, JSON.stringify(payload)).toBe(false);
      if (!res.ok) expect(res.error.code).toBe('INVALID_RESPONSE');
    }
  });

  it('assets 过滤：缺名称 / 非 https / 非白名单主机 / 无凭证 → 丢弃，合法项保留', () => {
    const res = parseAppRelease(
      releaseJson({
        assets: [
          { name: '', browser_download_url: WIN_ASSET.url, size: 1 },
          { name: 'a.exe', browser_download_url: 'http://github.com/a.exe', size: 1 },
          { name: 'b.exe', browser_download_url: 'https://evil.example/b.exe', size: 1 },
          { name: 'c.exe', browser_download_url: 'https://user:pass@github.com/c.exe', size: 1 },
          { name: 'd.exe', browser_download_url: 'not a url', size: 1 },
          { name: 'starCheck-1.3.0-win-x64-setup.exe', browser_download_url: WIN_ASSET.url, size: -5 },
          'not-an-object',
          null,
        ],
      }),
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.assets).toEqual([{ name: WIN_ASSET.name, url: WIN_ASSET.url, size: 0 }]);
  });
});

describe('update.pickUpdateAsset · 平台资产选择', () => {
  it('Windows 只认 starCheck-<ver>-win-x64-setup.exe；缺失 → null', () => {
    expect(pickUpdateAsset(RELEASE, 'windows')).toEqual(WIN_ASSET);
    expect(pickUpdateAsset({ ...RELEASE, assets: [MAC_X64, APK_ASSET] }, 'windows')).toBeNull();
    // 版本不匹配（仍为旧安装包）→ null
    expect(pickUpdateAsset({ ...RELEASE, version: '1.4.0' }, 'windows')).toBeNull();
  });

  it('macOS 优先架构匹配 dmg，否则任意 dmg；无 dmg → null', () => {
    expect(pickUpdateAsset(RELEASE, 'macos', 'arm64')).toEqual(MAC_ARM);
    expect(pickUpdateAsset(RELEASE, 'macos', 'x64')).toEqual(MAC_X64);
    expect(pickUpdateAsset({ ...RELEASE, assets: [MAC_X64] }, 'macos', 'arm64')).toEqual(MAC_X64);
    expect(pickUpdateAsset({ ...RELEASE, assets: [WIN_ASSET, APK_ASSET] }, 'macos', 'arm64')).toBeNull();
  });

  it('Android 只认 starCheck-<ver>-android.apk；Web 恒为 null', () => {
    expect(pickUpdateAsset(RELEASE, 'android')).toEqual(APK_ASSET);
    expect(pickUpdateAsset({ ...RELEASE, assets: [WIN_ASSET] }, 'android')).toBeNull();
    expect(pickUpdateAsset(RELEASE, 'web')).toBeNull();
  });
});

describe('update.checkForAppUpdate · 在线检查（假平台，无真实网络）', () => {
  it('发现新版本 → available + 按平台挑选资产；请求头不带 Authorization，30s 超时', async () => {
    fake.enqueue(jsonResponse(200, releaseJson()));
    const res = await checkForAppUpdate({ target: 'windows', currentVersion: '1.2.0' });
    expect(res.state).toBe('available');
    if (res.state !== 'available') return;
    expect(res.release.version).toBe('1.3.0');
    expect(res.asset).toEqual(WIN_ASSET);

    expect(fake.httpCalls).toHaveLength(1);
    const call = fake.httpCalls[0]!;
    expect(call.url).toBe(RELEASES_LATEST_URL);
    expect(call.method).toBe('GET');
    expect(call.timeoutMs).toBe(UPDATE_CHECK_TIMEOUT_MS);
    expect(call.headers).toEqual({
      Accept: 'application/vnd.github+json',
      'User-Agent': 'starCheck',
      'X-GitHub-Api-Version': '2022-11-28',
    });
    expect(Object.keys(call.headers ?? {}).some((k) => k.toLowerCase() === 'authorization')).toBe(false);
  });

  it('版本相同或更低 → up-to-date（无 asset）', async () => {
    fake.enqueue(jsonResponse(200, releaseJson({ tag_name: 'v1.2.0' })), jsonResponse(200, releaseJson({ tag_name: 'v1.1.0' })));
    const same = await checkForAppUpdate({ target: 'windows', currentVersion: '1.2.0' });
    expect(same.state).toBe('up-to-date');
    if (same.state === 'up-to-date') expect(same.release.version).toBe('1.2.0');

    const older = await checkForAppUpdate({ target: 'windows', currentVersion: '1.2.0' });
    expect(older.state).toBe('up-to-date');
  });

  it('新版本但找不到当前平台安装包 → available 且 asset=null（回退下载页）', async () => {
    fake.enqueue(jsonResponse(200, releaseJson({ assets: [] })));
    const res = await checkForAppUpdate({ target: 'windows', currentVersion: '1.2.0' });
    expect(res.state).toBe('available');
    if (res.state === 'available') expect(res.asset).toBeNull();
  });

  it('404 → NOT_FOUND（尚无 Release，可读文案）', async () => {
    fake.enqueue(jsonResponse(404, { message: 'Not Found' }));
    const res = await checkForAppUpdate({ currentVersion: '1.2.0' });
    expect(res.state).toBe('error');
    if (res.state !== 'error') return;
    expect(res.error.code).toBe('NOT_FOUND');
    expect(res.error.status).toBe(404);
    expect(res.error.message).toContain('Release');
  });

  it('403 主限额（x-ratelimit-remaining: 0）→ RATE_LIMITED；429 → RATE_LIMITED；普通 403 → FORBIDDEN', async () => {
    fake.enqueue(
      jsonResponse(403, { message: 'API rate limit exceeded' }, { 'x-ratelimit-remaining': '0' }),
      jsonResponse(429, { message: 'too many' }),
      jsonResponse(403, { message: 'forbidden' }),
    );
    const limited = await checkForAppUpdate({ currentVersion: '1.2.0' });
    expect(limited.state === 'error' && limited.error.code).toBe('RATE_LIMITED');
    const tooMany = await checkForAppUpdate({ currentVersion: '1.2.0' });
    expect(tooMany.state === 'error' && tooMany.error.code).toBe('RATE_LIMITED');
    const forbidden = await checkForAppUpdate({ currentVersion: '1.2.0' });
    expect(forbidden.state === 'error' && forbidden.error.code).toBe('FORBIDDEN');
  });

  it('500 → SERVER_ERROR；其他非 200 → UNKNOWN 且文案含状态码', async () => {
    fake.enqueue(jsonResponse(500, { message: 'boom' }), textResponse(418, 'teapot'));
    const server = await checkForAppUpdate({ currentVersion: '1.2.0' });
    expect(server.state === 'error' && server.error.code).toBe('SERVER_ERROR');
    const other = await checkForAppUpdate({ currentVersion: '1.2.0' });
    expect(other.state === 'error' && other.error.code).toBe('UNKNOWN');
    if (other.state === 'error') expect(other.error.message).toContain('418');
  });

  it('非法 JSON / 载荷结构非法 / 最新版本无法解析 → INVALID_RESPONSE（不误报有新版本）', async () => {
    fake.enqueue(
      textResponse(200, '<html>not json</html>'),
      jsonResponse(200, { tag_name: 'v1.3.0' }),
      jsonResponse(200, releaseJson({ tag_name: 'nightly-2026' })),
      jsonResponse(200, releaseJson({ tag_name: 'v1.3.0', html_url: 'https://evil.example/x' })),
    );
    for (let i = 0; i < 4; i += 1) {
      const res = await checkForAppUpdate({ target: 'windows', currentVersion: '1.2.0' });
      expect(res.state, `case ${i}`).toBe('error');
      if (res.state === 'error') expect(res.error.code).toBe('INVALID_RESPONSE');
    }
  });

  it('当前版本无法解析 → INVALID_RESPONSE', async () => {
    fake.enqueue(jsonResponse(200, releaseJson()));
    const res = await checkForAppUpdate({ target: 'windows', currentVersion: 'not-a-version' });
    expect(res.state).toBe('error');
    if (res.state === 'error') expect(res.error.code).toBe('INVALID_RESPONSE');
  });

  it('传输层失败 → 沿用平台错误码（NETWORK_ERROR / TIMEOUT）', async () => {
    fake.enqueue(
      () => err(appError('NETWORK_ERROR')),
      () => err(appError('TIMEOUT')),
    );
    const net = await checkForAppUpdate({ currentVersion: '1.2.0' });
    expect(net.state === 'error' && net.error.code).toBe('NETWORK_ERROR');
    const timeout = await checkForAppUpdate({ currentVersion: '1.2.0' });
    expect(timeout.state === 'error' && timeout.error.code).toBe('TIMEOUT');
  });

  it('支持注入自定义 fetchLatest（不触碰平台适配器）', async () => {
    const res = await checkForAppUpdate({
      target: 'android',
      currentVersion: '1.2.0',
      fetchLatest: async () => ok({ status: 200, body: JSON.stringify(releaseJson()) }),
    });
    expect(res.state).toBe('available');
    if (res.state === 'available') expect(res.asset).toEqual(APK_ASSET);
    expect(fake.httpCalls).toHaveLength(0);
  });

  it('fetcher 抛异常 → NETWORK_ERROR（永不抛）', async () => {
    const res = await checkForAppUpdate({
      currentVersion: '1.2.0',
      fetchLatest: async () => {
        throw new Error('boom');
      },
    });
    expect(res.state).toBe('error');
    if (res.state === 'error') expect(res.error.code).toBe('NETWORK_ERROR');
  });
});

describe('update · 辅助函数', () => {
  it('formatBytes：0/负数/NaN → 0 B；按 1024 进制保留一位小数', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(-1)).toBe('0 B');
    expect(formatBytes(Number.NaN)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1024)).toBe('1.0 KB');
    expect(formatBytes(92_000_000)).toBe('87.7 MB');
    expect(formatBytes(1024 * 1024 * 1024)).toBe('1.0 GB');
  });

  it('resolveDownloadUrl：仅 Android APK 资产直链走 github.com，其余回退 Release 页面', () => {
    // preferAsset=true 且资产为 github.com https 直链 → 用资产直链（UI 仅对 .apk 传 true）
    expect(resolveDownloadUrl(RELEASE, APK_ASSET, true)).toBe(APK_ASSET.url);
    expect(resolveDownloadUrl(RELEASE, WIN_ASSET, true)).toBe(WIN_ASSET.url);
    // 非直链偏好 → 统一回退 Release 页面
    expect(resolveDownloadUrl(RELEASE, APK_ASSET, false)).toBe(RELEASE.htmlUrl);
    expect(resolveDownloadUrl(RELEASE, WIN_ASSET, false)).toBe(RELEASE.htmlUrl);
    expect(resolveDownloadUrl(RELEASE, null, true)).toBe(RELEASE.htmlUrl);
    // 非 github.com 主机永不作为直链（外链白名单校验会拦截）
    const evil: UpdateAsset = { ...APK_ASSET, url: 'https://evil.example/a.apk' };
    expect(resolveDownloadUrl(RELEASE, evil, true)).toBe(RELEASE.htmlUrl);
  });

  it('targetFromPlatform / detectArchHint', () => {
    expect(targetFromPlatform('win32')).toBe('windows');
    expect(targetFromPlatform('darwin')).toBe('macos');
    expect(targetFromPlatform('android')).toBe('android');
    expect(targetFromPlatform('linux')).toBe('web');
    expect(targetFromPlatform('')).toBe('web');
    expect(detectArchHint('Mozilla/5.0 (Macintosh; ARM64)')).toBe('arm64');
    expect(detectArchHint('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('x64');
    expect(detectArchHint('')).toBe('x64');
  });

  it('mapUpdateHttpError：状态码 → 错误码与状态字段', () => {
    expect(mapUpdateHttpError(404).code).toBe('NOT_FOUND');
    expect(mapUpdateHttpError(403, { 'x-ratelimit-remaining': '0' }).code).toBe('RATE_LIMITED');
    expect(mapUpdateHttpError(403, { 'retry-after': '60' }).code).toBe('RATE_LIMITED');
    expect(mapUpdateHttpError(403).code).toBe('FORBIDDEN');
    expect(mapUpdateHttpError(503).code).toBe('SERVER_ERROR');
    expect(mapUpdateHttpError(302).code).toBe('UNKNOWN');
    expect(mapUpdateHttpError(404).status).toBe(404);
  });
});
