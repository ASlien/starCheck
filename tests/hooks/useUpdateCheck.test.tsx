import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AUTO_CHECK_INITIAL_DELAY_MS,
  AUTO_CHECK_INTERVAL_MS,
  AUTO_CHECK_MIN_GAP_MS,
  __resetUpdateStoreForTests,
  dismissUpdateBanner,
  getUpdateSnapshot,
  runUpdateCheck,
  useUpdateCheck,
} from '@/hooks/useUpdateCheck';
import { __resetStoreForTests, getState, setSettingsSlice } from '@/hooks/store';
import { ok } from '@/lib/errors';
import { APP_VERSION } from '@/lib/format';
import { STORAGE_KEYS, loadUpdateState, saveUpdateState } from '@/lib/storage';
import { RELEASES_LATEST_URL } from '@/lib/update';
import { createFakePlatform, jsonResponse, type FakePlatform } from '../helpers/fakes';

/**
 * v1.5：自动检查更新调度（useUpdateCheck / runUpdateCheck / dismissUpdateBanner）。
 * - 不发起真实网络：PlatformAdapter.http 由 createFakePlatform 注入；
 * - 定时器全部用 vi.useFakeTimers 推进，不产生真实等待。
 */

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const HOUR = 60 * 60 * 1000;

/** GitHub `/releases/latest` 载荷（资产名与真实发布一致：starCheck-<ver>-win-x64-setup.exe）。 */
function releasePayload(tag: string): Record<string, unknown> {
  const ver = tag.replace(/^v/, '');
  return {
    tag_name: tag,
    name: `starCheck ${tag}`,
    body: 'release notes',
    published_at: '2026-12-29T02:00:00Z',
    html_url: `https://github.com/ASlien/starCheck/releases/tag/${tag}`,
    assets: [
      {
        name: `starCheck-${ver}-win-x64-setup.exe`,
        browser_download_url: `https://github.com/ASlien/starCheck/releases/download/${tag}/starCheck-${ver}-win-x64-setup.exe`,
        size: 92_757_457,
      },
    ],
  };
}

function Probe(): null {
  useUpdateCheck();
  return null;
}

let fake: FakePlatform;
let container: HTMLDivElement;
let root: Root;

async function mount(): Promise<void> {
  await act(async () => {
    root.render(<Probe />);
  });
}

async function advance(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function setAutoCheck(enabled: boolean): Promise<void> {
  await act(async () => {
    setSettingsSlice({ ...getState().settings, autoCheckUpdates: enabled });
  });
}

function httpCalls(): number {
  return fake.httpCalls.length;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-29T03:00:00.000Z'));
  fake = createFakePlatform();
  __resetStoreForTests();
  __resetUpdateStoreForTests();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  __resetUpdateStoreForTests();
  __resetStoreForTests();
});

describe('useUpdateCheck · 自动检查调度（受 autoCheckUpdates 控制）', () => {
  it('默认开启：挂载后不立即检查，延迟 2.5s 才静默检查一次（公开 API、不带 Authorization）', async () => {
    fake.enqueue(jsonResponse(200, releasePayload('v1.3.0')));
    await mount();
    expect(httpCalls()).toBe(0);

    await advance(AUTO_CHECK_INITIAL_DELAY_MS - 1);
    expect(httpCalls()).toBe(0);

    await advance(1);
    expect(httpCalls()).toBe(1);
    expect(fake.httpCalls[0]!.url).toBe(RELEASES_LATEST_URL);
    expect(fake.httpCalls[0]!.method).toBe('GET');
    expect(Object.keys(fake.httpCalls[0]!.headers ?? {}).map((k) => k.toLowerCase())).not.toContain('authorization');
    expect(getUpdateSnapshot().phase).toBe('available');
    expect(getUpdateSnapshot().release?.version).toBe('1.3.0');
  });

  it('开关关闭（autoCheckUpdates=false）：延迟到期与 6h 周期均不检查；改回 true 后重新调度', async () => {
    await setAutoCheck(false);
    fake.enqueue(jsonResponse(200, releasePayload('v1.3.0')));
    await mount();

    await advance(AUTO_CHECK_INITIAL_DELAY_MS);
    await advance(AUTO_CHECK_INTERVAL_MS);
    expect(httpCalls()).toBe(0);
    expect(getUpdateSnapshot().phase).toBe('idle');

    await setAutoCheck(true);
    await advance(AUTO_CHECK_INITIAL_DELAY_MS);
    expect(httpCalls()).toBe(1);
    expect(getUpdateSnapshot().phase).toBe('available');
  });

  it('运行中关闭开关 → 立即清理定时器，后续不再自动检查', async () => {
    fake.enqueue(jsonResponse(200, releasePayload('v1.3.0')));
    await mount();
    await advance(AUTO_CHECK_INITIAL_DELAY_MS);
    expect(httpCalls()).toBe(1);

    await setAutoCheck(false);
    await advance(AUTO_CHECK_INTERVAL_MS * 3);
    expect(httpCalls()).toBe(1);
  });

  it('距上次成功检查 < 24h → 启动延迟后不检查；≥ 24h 或从未检查 → 检查', async () => {
    const now = Date.now();
    await saveUpdateState({
      lastCheckAt: new Date(now - HOUR).toISOString(),
      latestVersion: '1.3.0',
      dismissedVersion: null,
    });
    __resetUpdateStoreForTests();
    fake.enqueue(jsonResponse(200, releasePayload('v1.3.0')));
    await mount();
    await advance(AUTO_CHECK_INITIAL_DELAY_MS);
    expect(httpCalls()).toBe(0);
    expect(getUpdateSnapshot().lastCheckAt).toBe(new Date(now - HOUR).toISOString());
  });

  it('距上次成功检查刚好 24h → 触发一次自动检查', async () => {
    await saveUpdateState({
      lastCheckAt: new Date(Date.now() - AUTO_CHECK_MIN_GAP_MS).toISOString(),
      latestVersion: null,
      dismissedVersion: null,
    });
    __resetUpdateStoreForTests();
    fake.enqueue(jsonResponse(200, releasePayload(`v${APP_VERSION}`)));
    await mount();
    await advance(AUTO_CHECK_INITIAL_DELAY_MS);
    expect(httpCalls()).toBe(1);
    expect(getUpdateSnapshot().phase).toBe('up-to-date');
  });

  it('每 6 小时再检查一次（与 24h 启动节流无关）', async () => {
    fake.enqueue(jsonResponse(200, releasePayload(`v${APP_VERSION}`)));
    fake.enqueue(jsonResponse(200, releasePayload('v1.3.0')));
    await mount();
    await advance(AUTO_CHECK_INITIAL_DELAY_MS);
    expect(httpCalls()).toBe(1);

    // 周期定时器自挂载起每 6h 触发：下一次到期点在挂载后 6h
    await advance(AUTO_CHECK_INTERVAL_MS - AUTO_CHECK_INITIAL_DELAY_MS - 1);
    expect(httpCalls()).toBe(1);
    await advance(1);
    expect(httpCalls()).toBe(2);
    expect(getUpdateSnapshot().phase).toBe('available');
    expect(getUpdateSnapshot().release?.version).toBe('1.3.0');
  });

  it('卸载后清理定时器：不再触发自动检查', async () => {
    fake.enqueue(jsonResponse(200, releasePayload('v1.3.0')));
    await mount();
    act(() => root.unmount());
    await advance(AUTO_CHECK_INITIAL_DELAY_MS);
    await advance(AUTO_CHECK_INTERVAL_MS * 2);
    expect(httpCalls()).toBe(0);
    // 重新创建 root 以便 afterEach 的 unmount 安全执行
    root = createRoot(container);
  });
});

describe('runUpdateCheck / dismissUpdateBanner · 结果与 dismissedVersion', () => {
  it('自动检查发现新版本保留 dismissedVersion；手动检查清除它（Banner 可再次提示）', async () => {
    await saveUpdateState({
      lastCheckAt: new Date(Date.now() - 2 * AUTO_CHECK_MIN_GAP_MS).toISOString(),
      latestVersion: '1.3.0',
      dismissedVersion: '1.3.0',
    });
    __resetUpdateStoreForTests();
    fake.enqueue(jsonResponse(200, releasePayload('v1.3.0')));
    await mount();
    await advance(AUTO_CHECK_INITIAL_DELAY_MS);

    expect(getUpdateSnapshot().phase).toBe('available');
    expect(getUpdateSnapshot().dismissedVersion).toBe('1.3.0');

    fake.enqueue(jsonResponse(200, releasePayload('v1.3.0')));
    await act(async () => {
      await runUpdateCheck(true);
    });
    expect(getUpdateSnapshot().dismissedVersion).toBeNull();
    expect(getUpdateSnapshot().phase).toBe('available');
  });

  it('dismissUpdateBanner：记录当前版本并持久化到 sc.v1.update（同版本重复关闭不改变结果）', async () => {
    fake.enqueue(jsonResponse(200, releasePayload('v1.3.0')));
    await act(async () => {
      await runUpdateCheck(true);
    });
    expect(getUpdateSnapshot().dismissedVersion).toBeNull();

    dismissUpdateBanner();
    expect(getUpdateSnapshot().dismissedVersion).toBe('1.3.0');

    const persisted = await loadUpdateState();
    expect(persisted.dismissedVersion).toBe('1.3.0');
    expect(persisted.latestVersion).toBe('1.3.0');
    expect(persisted.lastCheckAt).not.toBeNull();
    expect(fake.plain.map.has(STORAGE_KEYS.update)).toBe(true);

    // 无新版本信息（release=null）时 dismiss 为 no-op
    __resetUpdateStoreForTests();
    dismissUpdateBanner();
    expect(getUpdateSnapshot().dismissedVersion).toBeNull();
  });

  it('检查失败（403 限流）：phase=error，lastCheckAt 不被覆盖、不写回存储', async () => {
    const seeded = new Date(Date.now() - 3 * HOUR).toISOString();
    await saveUpdateState({ lastCheckAt: seeded, latestVersion: '1.2.0', dismissedVersion: null });
    __resetUpdateStoreForTests();
    fake.enqueue(jsonResponse(403, { message: 'API rate limit exceeded' }, { 'x-ratelimit-remaining': '0' }));

    await act(async () => {
      await runUpdateCheck(true);
    });
    const snap = getUpdateSnapshot();
    expect(snap.phase).toBe('error');
    expect(snap.error?.code).toBe('RATE_LIMITED');
    expect(snap.lastCheckAt).toBe(seeded);

    const persisted = await loadUpdateState();
    expect(persisted.lastCheckAt).toBe(seeded);
    expect(persisted.latestVersion).toBe('1.2.0');
  });

  it('404（尚无 Release）→ error 状态且不抛异常', async () => {
    fake.enqueue(jsonResponse(404, { message: 'Not Found' }));
    await act(async () => {
      await runUpdateCheck(true);
    });
    expect(getUpdateSnapshot().phase).toBe('error');
    expect(getUpdateSnapshot().error?.code).toBe('NOT_FOUND');
    expect(getUpdateSnapshot().lastCheckAt).toBeNull();
  });

  it('并发调用复用同一次进行中的检查（只发起一次 HTTP 请求）', async () => {
    let release: (() => void) | null = null;
    fake.enqueue(
      () =>
        new Promise((resolve) => {
          release = () => resolve(ok(jsonResponse(200, releasePayload('v1.3.0'))));
        }),
    );
    const first = runUpdateCheck(true);
    const second = runUpdateCheck(true);
    await act(async () => {
      await Promise.resolve();
    });
    expect(httpCalls()).toBe(1);
    expect(getUpdateSnapshot().phase).toBe('checking');
    await act(async () => {
      release?.();
      await Promise.all([first, second]);
    });
    expect(getUpdateSnapshot().phase).toBe('available');
    expect(httpCalls()).toBe(1);
  });

  it('已是最新版本（最新 tag 低于当前版本）→ up-to-date 且不报 available', async () => {
    fake.enqueue(jsonResponse(200, releasePayload('v1.0.0')));
    await act(async () => {
      await runUpdateCheck(true);
    });
    const snap = getUpdateSnapshot();
    expect(snap.phase).toBe('up-to-date');
    expect(snap.asset).toBeNull();
    expect(snap.error).toBeNull();
  });
});
