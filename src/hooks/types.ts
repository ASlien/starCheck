/**
 * Hooks 对外控制器类型（INTERFACE §8.2，逐字实现）。
 */
import type { AppError, Result } from '@/lib/errors';
import type { RepoSummary } from '@/lib/selectors';
import type {
  AppSettings,
  AuthSession,
  DeviceCode,
  IsoDateTime,
  ReleaseSnapshot,
  RepoRow,
  SyncMode,
  SyncPhase,
  SyncResult,
  UserProfile,
} from '@/lib/types';

export type AuthStatus =
  | 'bootstrapping'
  | 'signed_out'
  | 'device_pending'
  | 'pat_verifying'
  | 'signed_in'
  | 'offline_signed_in';

export interface AuthController {
  status: AuthStatus;
  session: AuthSession | null;
  profile: UserProfile | null;
  deviceCode: DeviceCode | null; // 仅 device_pending 时非空
  deviceExpiresAt: IsoDateTime | null; // 仅 device_pending 时非空（用于倒计时）
  authError: AppError | null; // 最近一次登录/恢复失败；新操作开始时清空
  expiredNotice: boolean; // 会话过期导致的登出提示；登录成功后复位
  startDeviceFlow(): Promise<void>; // signed_out → device_pending；失败 → authError + 回 signed_out
  cancelDeviceFlow(): void; // device_pending → signed_out（不产生 authError）
  signInWithPat(pat: string): Promise<boolean>; // pat_verifying → signed_in / 回 signed_out + authError
  signOut(): Promise<void>; // 确认后的退出：停止定时/取消同步/清数据 → signed_out，expiredNotice=false
  clearAuthError(): void;
  dismissExpiredNotice(): void;
  openVerificationPage(): Promise<void>; // openExternal(deviceCode.verificationUri)
}

export interface SyncState {
  phase: SyncPhase; // 初始 'idle'
  mode: SyncMode | null;
  startedAt: IsoDateTime | null;
  finishedAt: IsoDateTime | null;
  total: number; // = 本次待抓仓库数（toFetch）
  completed: number;
  failed: number;
  currentRepo: string | null; // 最近完成的仓库 fullName（或最近一次 progress 的 repoFullName）
  error: AppError | null;
  result: SyncResult | null; // 最近一次 SyncResult
  lastSuccessAt: IsoDateTime | null; // = summary.lastSuccessAt
  lastAttemptAt: IsoDateTime | null;
  nextAutoSyncAt: IsoDateTime | null;
  rateLimitedUntil: IsoDateTime | null; // 限流恢复时刻；到点后自动清 null
}

export interface SyncController {
  state: SyncState;
  /** auth.status==='signed_in' && phase!=='syncing' && !(rateLimitedUntil>now) */
  canSync: boolean;
  syncNow(mode?: SyncMode): Promise<SyncResult | null>; // 默认 'full'
  cancelSync(): void; // 仅 syncing 有效
  clearSyncNotice(): void; // 清空 error 显示（state.phase 保持不变）
}

export interface RepoDataController {
  ready: boolean; // 首次从存储加载完成
  rows: RepoRow[]; // buildRepoRows 结果（未过滤/未排序）
  summary: RepoSummary; // summarizeRows(rows)
  metaUpdatingRepoIds: number[]; // 正在写入的 repoId 列表
  dataError: AppError | null;
  reload(): Promise<void>; // 重读 repos/releases/meta 并重建 rows
  setCategory(repoId: number, category: string): Promise<boolean>;
  resetCategory(repoId: number): Promise<boolean>;
  setBaseline(repoId: number, version: string, notes?: string | null): Promise<boolean>; // 空串等价 resetBaseline
  resetBaseline(repoId: number): Promise<boolean>;
  loadRepoReleases(repoId: number): Promise<Result<ReleaseSnapshot[]>>; // 检索该仓库全部已发布版本（含更新记录）
  clearDataError(): void;
}

export interface SettingsController {
  settings: AppSettings;
  effectiveClientId: string;
  clientIdSource: 'settings' | 'env' | 'none';
  updateSettings(patch: Partial<Omit<AppSettings, 'schemaVersion'>>): Promise<void>; // 合并 → sanitize → 保存 → 应用副作用
  resetClientIdOverride(): Promise<void>; // settings.clientId='' 并保存
}
