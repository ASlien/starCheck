/**
 * 数据模型（唯一类型源，INTERFACE §3，逐字实现）。
 * 依赖方向：types, errors ← {version, format, classify} ← {meta, selectors} ← {storage, github} ← {auth, sync} ← hooks ← UI
 */
import type { AppError, AppErrorCode } from './errors';

/* ---------- 基础 ---------- */
/** ISO 8601 UTC 时间串，例：'2026-12-24T00:15:00Z' */
export type IsoDateTime = string;

/* ---------- 认证 ---------- */
export type TokenType = 'oauth' | 'pat';

export interface AuthSession {
  token: string; // gho_… / github_pat_… / ghp_…；仅存安全存储
  tokenType: TokenType;
  scope: string | null; // OAuth: 响应中的 scope（如 'read:user'）；PAT: null
  obtainedAt: IsoDateTime;
  login: string; // 绑定的 GitHub login（小写比较时用 toLowerCase）
  githubUserId: number;
}

export interface UserProfile {
  login: string;
  githubUserId: number; // GET /user → id
  name: string | null; // GET /user → name（可为 null/空串，展示时回退 login）
  avatarUrl: string; // GET /user → avatar_url
  htmlUrl: string; // GET /user → html_url
}

/* ---------- 仓库与 Release ---------- */
export interface StarredRepo {
  repoId: number; // GET /user/starred → repo.id（身份键，重命名不变）
  fullName: string; // repo.full_name  'owner/name'
  owner: string; // repo.owner.login
  name: string; // repo.name
  description: string | null; // repo.description
  htmlUrl: string; // repo.html_url
  language: string | null; // repo.language
  topics: string[]; // repo.topics ?? []
  stargazersCount: number; // repo.stargazers_count
  archived: boolean; // repo.archived
  fork: boolean; // repo.fork
  isPrivate: boolean; // repo.private
  defaultBranch: string; // repo.default_branch
  pushedAt: IsoDateTime | null; // repo.pushed_at（可空）
  starredAt: IsoDateTime | null; // star+json 包装对象的 starred_at；无则 null
}

export interface ReleaseSnapshot {
  releaseId: number; // release.id
  tagName: string; // release.tag_name（原样，含 v 前缀）
  title: string | null; // release.name（可空）
  htmlUrl: string; // release.html_url
  publishedAt: IsoDateTime; // release.published_at ?? release.created_at
  createdAt: IsoDateTime; // release.created_at
  prerelease: boolean; // release.prerelease
  body?: string | null; // release.body（更新记录原文；旧缓存可缺省）
}

export type ReleaseStatus = 'ok' | 'none' | 'error' | 'pending';

export interface ReleaseInfo {
  status: ReleaseStatus;
  latest: ReleaseSnapshot | null; // 按抓取时 includePrerelease 规则选出的“最新 Release”
  latestStable: ReleaseSnapshot | null;
  latestPrerelease: ReleaseSnapshot | null;
  fetchedAt: IsoDateTime | null; // 成功抓取时刻；error 时可为 null
  includePrerelease: boolean; // 抓取时使用的规则
  basedOnPushedAt: IsoDateTime | null; // 抓取时仓库的 pushedAt（增量判断用；error 占位为 null）
  errorCode: AppErrorCode | null; // 仅 status==='error' 时非空
  history?: ReleaseSnapshot[]; // 已抓取的发布版本列表（供基线选择与悬浮更新记录；旧缓存可缺省）
}

/* ---------- 本地元数据（用户可改） ---------- */
export type CategorySource = 'auto' | 'manual';
export type BaselineSource = 'init' | 'manual' | 'unset';

export interface RepoMeta {
  repoId: number;
  category: string; // 生效分类（auto 时等于 classifyRepo(repo) 结果，每次同步刷新）
  categorySource: CategorySource;
  baselineVersion: string | null; // 基线版本原始 tag 文本（如 'v1.4.0'）；null=未设
  baselineSource: BaselineSource;
  baselineInitialized: boolean; // false：尚未建立基线；首次出现可用 Release 时自动初始化
  baselineNotes?: string | null; // 选择基线时保存的该版本更新记录（history 缺失时的兜底）
  updatedAt: IsoDateTime;
}

/* ---------- 派生展示模型 ---------- */
export type ChangeType = 'stable' | 'prerelease' | 'none';
export type BaselineStatus = 'equal' | 'behind' | 'ahead' | 'incomparable' | 'unset';

export interface RepoRow {
  repoId: number;
  fullName: string;
  owner: string;
  name: string;
  description: string | null;
  htmlUrl: string;
  language: string | null;
  topics: string[];
  stargazersCount: number;
  archived: boolean;
  fork: boolean;
  isPrivate: boolean;
  starredAt: IsoDateTime | null;
  pushedAt: IsoDateTime | null;

  category: string;
  categorySource: CategorySource;
  autoCategory: string;

  baselineVersion: string | null;
  baselineSource: BaselineSource;
  baselineStatus: BaselineStatus;
  baselineRelease?: ReleaseSnapshot | null; // 基线版本在已发布版本中的快照（含更新记录）
  baselineNotes?: string | null; // 基线版本的更新记录文本（history 缺失时取 meta 兜底）

  latestRelease: ReleaseSnapshot | null;
  latestStable: ReleaseSnapshot | null;
  latestPrerelease: ReleaseSnapshot | null;
  releaseStatus: ReleaseStatus;
  releaseErrorCode: AppErrorCode | null;

  changeType: ChangeType;
  updatedAtIso: IsoDateTime | null; // 最新 Release 的 publishedAt（UTC）
  updatedAtText: string; // 北京时间 'YYYY-MM-DD HH:mm'；无值 '—'
  releaseUrl: string | null; // releaseStatus==='ok' && latest ? latest.htmlUrl : null
}

/* ---------- 设置 ---------- */
export type Locale = 'zh-CN' | 'en-US';
export type ThemePreference = 'dark' | 'light' | 'system' | 'nebula' | 'aurora' | 'solar';
export type ExitBehavior = 'quit' | 'tray';
/** 更新包下载线路（v1.1.4 增量）：auto=下载前测速择优 / direct=仅 GitHub 直连 / proxy=仅加速代理 */
export type UpdateRoute = 'auto' | 'direct' | 'proxy';
/** 同步线路（v1.1.5 增量）：direct=直连 GitHub API（默认） / proxy=经加速代理（失败自动回退直连） */
export type SyncRoute = 'direct' | 'proxy';
export const SYNC_INTERVAL_OPTIONS = [15, 30, 60, 180, 360, 720, 1440] as const;
export type SyncIntervalMinutes = (typeof SYNC_INTERVAL_OPTIONS)[number];

export interface AppSettings {
  schemaVersion: 1;
  includePrerelease: boolean; // 默认 true
  autoSync: boolean; // 默认 true
  syncIntervalMinutes: SyncIntervalMinutes; // 默认 60
  theme: ThemePreference; // 默认 'dark'
  locale: Locale; // 默认 'zh-CN'（v1.3 增量；旧数据缺该字段自动回退默认，不升 schemaVersion）
  exitBehavior: ExitBehavior; // 默认 'quit'（v1.4 增量；托盘可用时可设 'tray'）
  autoLaunch: boolean; // 默认 false（v1.4 增量；开机自启镜像值，以 OS 真实状态为准）
  autoCheckUpdates: boolean; // 默认 true（v1.5 增量；启动时及每 6 小时静默检查 GitHub Releases）
  updateRoute: UpdateRoute; // 默认 'auto'（v1.1.4 增量；下载更新包的线路策略）
  updateProxy: string; // 默认 'https://gh-proxy.com/'（v1.1.4 增量；加速代理 https 前缀）
  syncRoute: SyncRoute; // 默认 'direct'（v1.1.5 增量；GitHub API 同步请求线路，仅 Electron 生效）
  syncProxy: string; // 默认 'https://gh-proxy.com/'（v1.1.5 增量；同步加速代理 https 前缀）
  clientId: string; // 默认 ''；'' = 使用构建注入 VITE_GITHUB_CLIENT_ID
}

/* ---------- 应用更新状态（v1.5 增量，sc.v1.update，不随退出登录清除） ---------- */
export interface UpdateState {
  lastCheckAt: IsoDateTime | null; // 最近一次成功检查更新的时刻（UTC ISO）
  latestVersion: string | null; // 最近一次检查得到的 GitHub 最新版本（已 normalizeTag，不含 v 前缀）
  dismissedVersion: string | null; // 用户已关闭更新横幅的版本号；同版本不再自动弹出
}

/* ---------- 同步 ---------- */
export type SyncMode = 'full' | 'incremental';
export type SyncPhase = 'idle' | 'syncing' | 'success' | 'partial' | 'error' | 'cancelled';

export interface SyncSummary {
  lastSuccessAt: IsoDateTime | null; // 最近一次 success/partial 的完成时刻
  lastAttemptAt: IsoDateTime | null;
  lastPhase: 'success' | 'partial' | 'error' | 'cancelled' | null;
}

export interface SyncResult {
  phase: 'success' | 'partial' | 'error' | 'cancelled';
  mode: SyncMode;
  startedAt: IsoDateTime;
  finishedAt: IsoDateTime;
  totalStarred: number; // 本次 /user/starred 返回的仓库总数（未拿到时为 0）
  added: number; // 新 Star 的仓库数
  removed: number; // 取消 Star 被移除的仓库数
  kept: number; // totalStarred - added
  fetched: number; // 实际发起 Release 请求的仓库数
  succeeded: number; // 其中成功（ok 或 none）
  failed: number; // 其中失败（error）
  skipped: number; // 增量模式跳过 Release 请求的仓库数
  baselineInitialized: number; // 本次新初始化的基线数量
  persisted: boolean; // 是否已写入本地存储
  error: AppError | null; // error/partial(因致命错误中断) 时的错误
}

export type SyncEvent =
  | { type: 'sync:start'; at: IsoDateTime; mode: SyncMode }
  | { type: 'sync:profile'; profile: UserProfile }
  | {
      type: 'sync:reconcile';
      totalStarred: number;
      added: number;
      removed: number;
      toFetch: number;
      skipped: number;
    }
  | {
      type: 'sync:progress';
      completed: number; // 已处理的待抓仓库数（含失败）
      total: number; // 待抓仓库总数 toFetch
      failed: number;
      repoFullName: string;
      outcome: 'ok' | 'none' | 'error';
      errorCode: AppErrorCode | null;
    }
  | { type: 'sync:rate-limit'; retryAfterAt: IsoDateTime; error: AppError }
  | { type: 'sync:done'; result: SyncResult };

/* ---------- 存储适配 ---------- */
export interface KVAdapter {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

/* ---------- 设备码 ---------- */
export interface DeviceCode {
  deviceCode: string;
  userCode: string;
  verificationUri: string; // 固定 'https://github.com/login/device'
  expiresIn: number; // 秒，默认 900
  interval: number; // 秒，默认 5
}
