/**
 * 模块级单例 store（不引第三方状态库）：各 slice 不可变替换，供 useSyncExternalStore 订阅。
 */
import type { AppError } from '@/lib/errors';
import type { RepoSummary } from '@/lib/selectors';
import { DEFAULT_SETTINGS } from '@/lib/storage';
import type {
  AppSettings,
  AuthSession,
  DeviceCode,
  IsoDateTime,
  ReleaseInfo,
  RepoMeta,
  RepoRow,
  StarredRepo,
  SyncPhase,
  SyncResult,
  UserProfile,
  SyncMode,
} from '@/lib/types';
import type { AuthStatus } from './types';

export interface AuthSlice {
  status: AuthStatus;
  session: AuthSession | null;
  profile: UserProfile | null;
  deviceCode: DeviceCode | null;
  deviceExpiresAt: IsoDateTime | null;
  authError: AppError | null;
  expiredNotice: boolean;
}

export interface SyncSlice {
  phase: SyncPhase;
  mode: SyncMode | null;
  startedAt: IsoDateTime | null;
  finishedAt: IsoDateTime | null;
  total: number;
  completed: number;
  failed: number;
  currentRepo: string | null;
  error: AppError | null;
  result: SyncResult | null;
  lastSuccessAt: IsoDateTime | null;
  lastAttemptAt: IsoDateTime | null;
  nextAutoSyncAt: IsoDateTime | null;
  rateLimitedUntil: IsoDateTime | null;
}

export interface DataSlice {
  ready: boolean;
  repos: StarredRepo[];
  releases: Record<string, ReleaseInfo>;
  meta: Record<string, RepoMeta>;
  rows: RepoRow[];
  summary: RepoSummary;
  metaUpdatingRepoIds: number[];
  dataError: AppError | null;
}

export interface RootState {
  auth: AuthSlice;
  sync: SyncSlice;
  data: DataSlice;
  settings: AppSettings;
}

export function initialAuthSlice(): AuthSlice {
  return {
    status: 'bootstrapping',
    session: null,
    profile: null,
    deviceCode: null,
    deviceExpiresAt: null,
    authError: null,
    expiredNotice: false,
  };
}

export function initialSyncSlice(): SyncSlice {
  return {
    phase: 'idle',
    mode: null,
    startedAt: null,
    finishedAt: null,
    total: 0,
    completed: 0,
    failed: 0,
    currentRepo: null,
    error: null,
    result: null,
    lastSuccessAt: null,
    lastAttemptAt: null,
    nextAutoSyncAt: null,
    rateLimitedUntil: null,
  };
}

export function initialDataSlice(): DataSlice {
  return {
    ready: false,
    repos: [],
    releases: {},
    meta: {},
    rows: [],
    summary: { total: 0, stable: 0, prerelease: 0, noRelease: 0, failed: 0, needsAttention: 0 },
    metaUpdatingRepoIds: [],
    dataError: null,
  };
}

let state: RootState = {
  auth: initialAuthSlice(),
  sync: initialSyncSlice(),
  data: initialDataSlice(),
  settings: { ...DEFAULT_SETTINGS },
};

const listeners = new Set<() => void>();

export function getState(): RootState {
  return state;
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function emitChange(): void {
  for (const l of Array.from(listeners)) {
    try {
      l();
    } catch {
      /* 单个订阅者异常不影响其他订阅者 */
    }
  }
}

export function setAuthSlice(patch: Partial<AuthSlice>): void {
  state = { ...state, auth: { ...state.auth, ...patch } };
  emitChange();
}

export function setSyncSlice(patch: Partial<SyncSlice>): void {
  state = { ...state, sync: { ...state.sync, ...patch } };
  emitChange();
}

export function setDataSlice(patch: Partial<DataSlice>): void {
  state = { ...state, data: { ...state.data, ...patch } };
  emitChange();
}

export function setSettingsSlice(next: AppSettings): void {
  state = { ...state, settings: { ...next } };
  emitChange();
}

/** 仅测试用：整仓重置为初始状态（不通知订阅者）。 */
export function __resetStoreForTests(): void {
  state = {
    auth: initialAuthSlice(),
    sync: initialSyncSlice(),
    data: initialDataSlice(),
    settings: { ...DEFAULT_SETTINGS },
  };
}
