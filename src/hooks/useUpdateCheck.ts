/**
 * v1.5 增量：在线检查更新的共享状态 + 自动检查调度。
 *
 * - 模块级轻量 store（useSyncExternalStore 订阅）：设置面板与控制台 Banner 共用同一份检查结果；
 * - 检查结果持久化到独立键 sc.v1.update（设备级，不随退出登录清除）；
 * - `useUpdateCheck()` 挂在 App 层（登录页也生效，不依赖登录态）：挂载后延迟约 2.5s，
 *   若 settings.autoCheckUpdates 为 true 且距上次成功检查 ≥ 24 小时（或从未检查）→ 静默检查一次；
 *   之后每 6 小时检查一次；开关关闭后不再自动检查。
 */
import { useEffect, useSyncExternalStore } from 'react';
import { appError, type AppError } from '@/lib/errors';
import { getPlatform } from '@/lib/platform';
import { loadUpdateState, saveUpdateState } from '@/lib/storage';
import {
  checkForAppUpdate,
  detectArchHint,
  targetFromPlatform,
  type AppRelease,
  type UpdateAsset,
  type UpdateCheckResult,
  type UpdateTarget,
} from '@/lib/update';
import { getUpdateCapability } from './native';
import { getState, subscribe as subscribeRoot } from './store';

export type UpdatePhase = 'idle' | 'checking' | 'up-to-date' | 'available' | 'error';

export interface UpdateSnapshot {
  phase: UpdatePhase;
  release: AppRelease | null;
  asset: UpdateAsset | null;
  error: AppError | null;
  /** 最近一次成功检查的时刻（UTC ISO）；失败不覆盖 */
  lastCheckAt: string | null;
  /** 用户已关闭更新横幅的版本号；同一版本不再自动弹出 */
  dismissedVersion: string | null;
}

/** 首次自动检查的延迟（毫秒）。 */
export const AUTO_CHECK_INITIAL_DELAY_MS = 2_500;
/** 自动检查间隔：6 小时。 */
export const AUTO_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
/** 启动时自动检查的最小间隔：24 小时。 */
export const AUTO_CHECK_MIN_GAP_MS = 24 * 60 * 60 * 1000;

const INITIAL_SNAPSHOT: UpdateSnapshot = {
  phase: 'idle',
  release: null,
  asset: null,
  error: null,
  lastCheckAt: null,
  dismissedVersion: null,
};

let snapshot: UpdateSnapshot = INITIAL_SNAPSHOT;
const listeners = new Set<() => void>();
let hydratePromise: Promise<void> | null = null;
let inflight: Promise<void> | null = null;

function emit(): void {
  for (const listener of Array.from(listeners)) {
    try {
      listener();
    } catch {
      /* 单个订阅者异常不影响其他订阅者 */
    }
  }
}

function setSnapshot(patch: Partial<UpdateSnapshot>): void {
  snapshot = { ...snapshot, ...patch };
  emit();
}

export function getUpdateSnapshot(): UpdateSnapshot {
  return snapshot;
}

export function subscribeUpdate(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 读取持久化的更新状态（幂等，只读一次）；读取失败保持默认值，永不抛。 */
export function hydrateUpdateState(): Promise<void> {
  if (hydratePromise) return hydratePromise;
  hydratePromise = (async () => {
    try {
      const persisted = await loadUpdateState();
      setSnapshot({ lastCheckAt: persisted.lastCheckAt, dismissedVersion: persisted.dismissedVersion });
    } catch {
      /* 保持默认值 */
    }
  })();
  return hydratePromise;
}

async function persistUpdateSnapshot(): Promise<void> {
  await saveUpdateState({
    lastCheckAt: snapshot.lastCheckAt,
    latestVersion: snapshot.release ? snapshot.release.version : null,
    dismissedVersion: snapshot.dismissedVersion,
  });
}

/** 解析本次检查的目标平台与架构提示（Electron 以主进程 process.platform 为准）。 */
async function resolveCheckTarget(): Promise<{ target: UpdateTarget; arch: string }> {
  const arch = detectArchHint();
  try {
    const kind = getPlatform().kind;
    if (kind === 'electron') {
      const cap = await getUpdateCapability();
      if (cap.ok) return { target: targetFromPlatform(cap.data.platform), arch };
      return { target: 'web', arch };
    }
    if (kind === 'capacitor') return { target: 'android', arch };
  } catch {
    /* 回退 web */
  }
  return { target: 'web', arch };
}

/**
 * 执行一次检查更新（manual=true 为手动触发）：
 * - 手动检查不受 dismissedVersion 影响（发现新版本时清除已关闭记录，Banner 可再次提示）；
 * - 自动检查保留 dismissedVersion，同一版本不再自动弹出 Banner；
 * - 并发调用复用同一次进行中的检查。
 */
export async function runUpdateCheck(manual = true): Promise<void> {
  await hydrateUpdateState();
  if (inflight) {
    await inflight;
    return;
  }
  const task = (async () => {
    setSnapshot({ phase: 'checking', error: null });
    let result: UpdateCheckResult;
    try {
      const { target, arch } = await resolveCheckTarget();
      result = await checkForAppUpdate({ target, arch });
    } catch {
      setSnapshot({ phase: 'error', error: appError('UNKNOWN') });
      return;
    }
    if (result.state === 'available') {
      const dismissedVersion = manual ? null : snapshot.dismissedVersion;
      setSnapshot({
        phase: 'available',
        release: result.release,
        asset: result.asset,
        error: null,
        lastCheckAt: new Date().toISOString(),
        dismissedVersion,
      });
      await persistUpdateSnapshot();
    } else if (result.state === 'up-to-date') {
      setSnapshot({
        phase: 'up-to-date',
        release: result.release,
        asset: null,
        error: null,
        lastCheckAt: new Date().toISOString(),
      });
      await persistUpdateSnapshot();
    } else {
      setSnapshot({ phase: 'error', error: result.error });
    }
  })();
  inflight = task;
  try {
    await task;
  } finally {
    if (inflight === task) inflight = null;
  }
}

/** 关闭控制台更新横幅：记录当前发现版本的 dismissedVersion（同版本不再自动弹出）。 */
export function dismissUpdateBanner(): void {
  const version = snapshot.release ? snapshot.release.version : null;
  if (version === null || version === snapshot.dismissedVersion) return;
  setSnapshot({ dismissedVersion: version });
  void persistUpdateSnapshot().catch(() => {
    /* 持久化失败不影响本次关闭 */
  });
}

/**
 * 自动检查更新调度（在 App 层调用一次；不依赖登录态）。
 * 挂载后延迟约 2.5s：autoCheckUpdates=true 且（从未检查 或 距上次成功检查 ≥ 24h）→ 静默检查一次；
 * 之后每 6 小时静默检查一次；开关关闭时清理定时器。
 */
export function useUpdateCheck(): void {
  const autoCheck = useSyncExternalStore(
    subscribeRoot,
    () => getState().settings.autoCheckUpdates,
    () => getState().settings.autoCheckUpdates,
  );

  useEffect(() => {
    if (!autoCheck) return;
    let disposed = false;

    const initialCheck = (): void => {
      void (async () => {
        await hydrateUpdateState();
        if (disposed) return;
        const lastMs = snapshot.lastCheckAt ? Date.parse(snapshot.lastCheckAt) : NaN;
        const neverChecked = !Number.isFinite(lastMs);
        if (neverChecked || Date.now() - lastMs >= AUTO_CHECK_MIN_GAP_MS) {
          await runUpdateCheck(false);
        }
      })();
    };

    const initialTimer = setTimeout(initialCheck, AUTO_CHECK_INITIAL_DELAY_MS);
    const intervalTimer = setInterval(() => {
      if (disposed) return;
      void runUpdateCheck(false);
    }, AUTO_CHECK_INTERVAL_MS);

    return () => {
      disposed = true;
      clearTimeout(initialTimer);
      clearInterval(intervalTimer);
    };
  }, [autoCheck]);
}

/** 仅测试用：重置更新 store 与进行中的请求状态。 */
export function __resetUpdateStoreForTests(): void {
  snapshot = INITIAL_SNAPSHOT;
  hydratePromise = null;
  inflight = null;
  emit();
}
