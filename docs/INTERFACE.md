# starCheck 前后端接口与模块契约（INTERFACE）

| 项目 | 内容 |
| --- | --- |
| 版本 | v1.4（v1.0 定稿；v1.1：品牌名 `starCheck`、Release 链接文案「下载 / 下载 Release」、`@/hooks` 新增 `copyText`、macOS CI 必含且失败即失败；v1.2：`APP_VERSION` 经 `@/lib/format` re-export 的单一事实源约定、Android 返回键 `starcheck:back` 事件机制；v1.3 增量：`AppSettings` 增 `locale: Locale`、`ThemePreference` 扩为 6 值、`src/lib/i18n.ts` 与 `@/lib/format` re-export、Electron `afterPack` locales 裁剪；**v1.4 增量：`AppSettings` 增 `exitBehavior: ExitBehavior` 与 `autoLaunch: boolean`、4 条受控 Electron IPC（`tray-get`/`tray-set`/`autolaunch-get`/`autolaunch-set`）、`@/hooks` fail-safe 原生能力包装；v1.5 增量：`AppSettings.autoCheckUpdates`、`UpdateState`/`sc.v1.update`、`src/lib/update.ts`、更新桥 + 4 条更新 IPC + `starcheck:update-progress`、`useUpdateCheck` store；v1.1.4 增量（下载线路与加速代理）：`UpdateRoute`、`AppSettings.updateRoute`/`updateProxy`、`src/lib/update-route.ts`（§6.12）、`update-download` payload 扩为 `{url,fileName,size,route,proxy}`、`update-progress` 增 `route`；v1.1.5 增量：`SyncRoute`/`AppSettings.syncRoute`/`syncProxy`、`src/lib/sync-route.ts`（§6.13）、`starcheck:http` 可选 `proxyPrefix`（代理+回退直连）与同步线路 UI；其余数据结构、错误码枚举、GitHub 白名单、UTC+8 规则、分类存储值、时间格式、存储 key 与 7 条冻结通道/安全基线均未改动**） |
| 定稿日期 | 2026-12-24 |
| 负责人 | 产品设计师 蓝本清 |
| 配套文档 | [`docs/PRD.md`](./PRD.md)（产品语义、视觉 token、验收清单以 PRD 为准；本文档定义"怎么做、签名是什么"） |
| 效力 | **硬契约**。前后端工程师必须仅依据本文档独立实现并能一次拼合成功。任何签名/字段/key/行为变更须经主理人确认并同步两端。 |

---

## 1. 文件所有权（硬边界）

| 所有者 | 路径（相对仓库根） |
| --- | --- |
| **后端工程师** | `package.json`、`package-lock.json`、`vite.config.ts`、`tsconfig.json`、`tsconfig.node.json`、`index.html`、`.gitignore`、`.editorconfig`、`capacitor.config.ts`、`src/main.tsx`、`src/vite-env.d.ts`、`src/lib/**`、`src/hooks/**`、`electron/**`、`android/**`、`scripts/**`、`.github/**`、`tests/**`、`LICENSE`、`.env.example` |
| **前端工程师** | `src/App.tsx`、`src/styles/**`、`src/components/**`、`src/features/**`、`src/assets/**` |
| **主理人 / 文档阶段** | `docs/**`（本文件与 PRD 由产品设计师产出）、根 `README.md` |

规则：

1. 后端不得在 `src/App.tsx`、`src/styles/**`、`src/components/**`、`src/features/**`、`src/assets/**` 写入业务实现（`main.tsx` 仅 `import './styles/index.css'`（若前端提供入口样式）+ 渲染 `<App />`）。
2. 前端不得新增 `src/lib/**`、`src/hooks/**` 文件；只从 `@/hooks`、`@/lib/types`、`@/lib/format`、`@/lib/version`、`@/lib/selectors`、`@/lib/classify` 导入。**禁止**前端直接 import `@/lib/{auth,github,sync,storage,platform,meta,errors}`。
3. 路径别名：`@` → `<repo>/src`（`vite.config.ts` 与 `tsconfig.json` 同时配置）；`tsconfig` 开启 `strict: true`、`noUncheckedIndexedAccess: true`、`jsx: "react-jsx"`、`moduleResolution: "bundler"`。
4. 依赖基线（后端负责安装与锁定；版本取稳定最新即可）：`react`、`react-dom`、`vite`、`@vitejs/plugin-react`、`typescript`、`vitest`、`jsdom`、`@testing-library/react`（可选）；`electron`、`electron-builder`；`@capacitor/core`、`@capacitor/cli`、`@capacitor/android`、`@capacitor/preferences`、`@capacitor/app`、`@capacitor/browser`（可选，见 §7.3）。**不引入** UI 组件库、CSS 框架、状态管理库、路由库、`axios`、`date-fns/dayjs`（时间格式化用 `Intl.DateTimeFormat` 手写）。
5. 前端可自行决定组件拆分，但必须满足：`src/App.tsx` 默认导出 `App`，其返回的根 JSX 必须包裹一层 `<AppStateProvider>`（由 `@/hooks` 导出），所有 hooks 在 Provider 内部使用。

---

## 2. 目录结构与依赖方向

```
src/
  main.tsx                      # 后端: createRoot(...).render(<App/>)；import styles 入口（若 index.css 由前端提供，后端只写 import '@/styles/index.css'? → 见下方约定）
  App.tsx                       # 前端: 根组件，内包 <AppStateProvider>
  styles/                       # 前端: tokens.css / base.css / layout.css / components.css / index.css
  components/                   # 前端: 通用展示组件
  features/
    auth/                       # 前端: 登录页与设备码面板
    console/                    # 前端: 顶栏/指标条/工具条/表格/卡片/横幅/Toast
    settings/                   # 前端: 设置面板与各分区
  assets/                       # 前端: 内联 SVG 等
  lib/                          # 后端: 纯 TS 逻辑（除 platform 桥接），不得 import React 组件
    types.ts                    # 数据模型（唯一类型源）
    errors.ts                   # AppError / Result / 文案
    platform.ts                 # 三端适配（HTTP/外链/存储/返回键/复制/生命周期）
    storage.ts                  # KV 持久化与清理
    github.ts                   # GitHub HTTP 端点封装（白名单）
    auth.ts                     # 设备码 / PAT / 恢复会话 / 登出
    classify.ts                 # 自动分类规则
    version.ts                  # tag 规范化与比较
    format.ts                   # UTC+8 时间格式化与展示常量
    meta.ts                     # 分类/基线的本地读写操作
    sync.ts                     # 同步引擎（对账+抓取+基线初始化+落盘）
    selectors.ts                # buildRepoRows / filterRows / sortRows / summarizeRows
  hooks/                        # 后端: React 适配层
    index.ts                    # 统一出口
    AppStateProvider.tsx        # 唯一 Provider（内部持有各 store 并发布）
    useAuth.ts / useSync.ts / useRepoData.ts / useSettings.ts / useAutoSync.ts
electron/
  main.ts  preload.ts  tsconfig.json (如需要)
android/                        # npx cap add android 产物 + 必要改动
scripts/                        # 构建/图标/打包脚本
tests/                          # vitest 单测（tests/lib/*.test.ts）
.github/workflows/ci.yml
```

依赖方向（严禁反向/环）：`types, errors ← {version, format, classify} ← {meta, selectors} ← {storage, github} ← {auth, sync} ← hooks ← UI`；`platform` 只依赖 `types/errors`，可被 `storage/github/auth/sync/hooks` 使用。

**样式入口约定**：前端创建 `src/styles/index.css`（内部 `@import` 其余 css）。`src/main.tsx` 只写：`import '@/styles/index.css';` + 渲染 `<App/>`。`index.html` 提供 `<meta charset>`, `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">`、`<title>starCheck</title>`、主题初始化内联脚本（读不到时默认 `data-theme="dark"`；后端写 `html{color-scheme:dark}` 防白闪即可，真实主题由 provider 设置）与生产 CSP（§7.1）。

---

## 3. 数据模型（`src/lib/types.ts`，唯一类型源，逐字实现）

```ts
/* ---------- 基础 ---------- */
/** ISO 8601 UTC 时间串，例：'2026-12-24T00:15:00Z' */
export type IsoDateTime = string;

/* ---------- 认证 ---------- */
export type TokenType = 'oauth' | 'pat';

export interface AuthSession {
  token: string;                 // gho_… / github_pat_… / ghp_…；仅存安全存储
  tokenType: TokenType;
  scope: string | null;          // OAuth: 响应中的 scope（如 'read:user'）；PAT: null
  obtainedAt: IsoDateTime;
  login: string;                 // 绑定的 GitHub login（小写比较时用 toLowerCase）
  githubUserId: number;
}

export interface UserProfile {
  login: string;
  githubUserId: number;          // GET /user → id
  name: string | null;           // GET /user → name（可为 null/空串，展示时回退 login）
  avatarUrl: string;             // GET /user → avatar_url
  htmlUrl: string;               // GET /user → html_url
}

/* ---------- 仓库与 Release ---------- */
export interface StarredRepo {
  repoId: number;                // GET /user/starred → repo.id（身份键，重命名不变）
  fullName: string;              // repo.full_name  'owner/name'
  owner: string;                 // repo.owner.login
  name: string;                  // repo.name
  description: string | null;    // repo.description
  htmlUrl: string;               // repo.html_url
  language: string | null;       // repo.language
  topics: string[];              // repo.topics ?? []
  stargazersCount: number;       // repo.stargazers_count
  archived: boolean;             // repo.archived
  fork: boolean;                 // repo.fork
  isPrivate: boolean;            // repo.private
  defaultBranch: string;         // repo.default_branch
  pushedAt: IsoDateTime | null;  // repo.pushed_at（可空）
  starredAt: IsoDateTime | null; // star+json 包装对象的 starred_at；无则 null
}

export interface ReleaseSnapshot {
  releaseId: number;             // release.id
  tagName: string;               // release.tag_name（原样，含 v 前缀）
  title: string | null;          // release.name（可空）
  htmlUrl: string;               // release.html_url（https://github.com/{owner}/{repo}/releases/tag/{tag}）
  publishedAt: IsoDateTime;      // release.published_at ?? release.created_at
  createdAt: IsoDateTime;        // release.created_at
  prerelease: boolean;           // release.prerelease
}

export type ReleaseStatus = 'ok' | 'none' | 'error' | 'pending';

export interface ReleaseInfo {
  status: ReleaseStatus;
  latest: ReleaseSnapshot | null;            // 按抓取时 includePrerelease 规则选出的“最新 Release”
  latestStable: ReleaseSnapshot | null;
  latestPrerelease: ReleaseSnapshot | null;
  fetchedAt: IsoDateTime | null;             // 成功抓取时刻；error 时可为 null
  includePrerelease: boolean;                // 抓取时使用的规则
  basedOnPushedAt: IsoDateTime | null;       // 抓取时仓库的 pushedAt（增量判断用；error 占位为 null）
  errorCode: AppErrorCode | null;            // 仅 status==='error' 时非空
}

/* ---------- 本地元数据（用户可改） ---------- */
export type CategorySource = 'auto' | 'manual';
export type BaselineSource = 'init' | 'manual' | 'unset';

export interface RepoMeta {
  repoId: number;
  category: string;              // 生效分类（auto 时等于 classifyRepo(repo) 结果，每次同步刷新）
  categorySource: CategorySource;
  baselineVersion: string | null; // 基线版本原始 tag 文本（如 'v1.4.0'）；null=未设
  baselineSource: BaselineSource;
  baselineInitialized: boolean;  // false：尚未建立基线；首次出现可用 Release 时自动初始化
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

  latestRelease: ReleaseSnapshot | null;
  latestStable: ReleaseSnapshot | null;
  latestPrerelease: ReleaseSnapshot | null;
  releaseStatus: ReleaseStatus;
  releaseErrorCode: AppErrorCode | null;

  changeType: ChangeType;
  updatedAtIso: IsoDateTime | null; // 最新 Release 的 publishedAt（UTC）
  updatedAtText: string;            // 北京时间 'YYYY-MM-DD HH:mm'；无值 '—'
  releaseUrl: string | null;        // releaseStatus==='ok' && latest ? latest.htmlUrl : null
}

/* ---------- 设置（v1.3 / v1.4 增量） ---------- */
export type Locale = 'zh-CN' | 'en-US';
export type ThemePreference = 'dark' | 'light' | 'system' | 'nebula' | 'aurora' | 'solar';
export type ExitBehavior = 'quit' | 'tray'; // v1.4 增量
export type UpdateRoute = 'auto' | 'direct' | 'proxy'; // v1.1.4 增量：下载线路（auto=测速择优 / direct=仅 GitHub / proxy=仅加速代理）
export type SyncRoute = 'direct' | 'proxy'; // v1.1.5 增量：同步线路（direct=直连 GitHub API / proxy=经加速代理，失败自动回退直连）
export const SYNC_INTERVAL_OPTIONS = [15, 30, 60, 180, 360, 720, 1440] as const;
export type SyncIntervalMinutes = (typeof SYNC_INTERVAL_OPTIONS)[number];

export interface AppSettings {
  schemaVersion: 1;                      // 保持 1，不升版
  includePrerelease: boolean;            // 默认 true
  autoSync: boolean;                     // 默认 true
  syncIntervalMinutes: SyncIntervalMinutes; // 默认 60
  theme: ThemePreference;                // 默认 'dark'
  locale: Locale;                        // 默认 'zh-CN'；旧数据缺该字段自动回退默认
  exitBehavior: ExitBehavior;            // v1.4 增量，默认 'quit'（保持 v1.1.0 行为）；托盘可用时可设 'tray'
  autoLaunch: boolean;                   // v1.4 增量，默认 false；OS 启动项镜像值，以 OS 真实状态为准
  clientId: string;                      // 默认 ''；'' = 使用构建注入 VITE_GITHUB_CLIENT_ID
  autoCheckUpdates: boolean;             // v1.5 增量，默认 true；启动后延迟检查 + 每 6h 静默检查 GitHub Releases（全平台；旧数据缺该字段回退 true）
  updateRoute: UpdateRoute;              // v1.1.4 增量，默认 'auto'；应用内下载更新包的线路策略（旧数据缺该字段回退 auto）
  updateProxy: string;                   // v1.1.4 增量，默认 'https://gh-proxy.com/'；加速代理 https 前缀（经 normalizeProxyPrefix 归一化，非法/缺失回退默认）
  syncRoute: SyncRoute;                  // v1.1.5 增量，默认 'direct'；GitHub API 同步请求线路（仅 Electron 生效；旧数据缺该字段回退 direct）
  syncProxy: string;                     // v1.1.5 增量，默认 'https://gh-proxy.com/'；同步加速代理 https 前缀（经 normalizeProxyPrefix 归一化，非法/缺失回退默认）
}

/* ---------- 在线更新（v1.5 增量） ---------- */
export interface UpdateState {           // 持久化于 sc.v1.update（设备级，不随退出登录清除）
  lastCheckAt: IsoDateTime | null;       // 最近一次成功检查（available/up-to-date）的时刻
  latestVersion: string | null;          // 最近一次检查看到的最新版本号（不含 v 前缀）
  dismissedVersion: string | null;       // 用户关闭更新 Banner 时记录的版本号；同版本不再自动弹出
}

/* ---------- 同步 ---------- */
export type SyncMode = 'full' | 'incremental';
export type SyncPhase = 'idle' | 'syncing' | 'success' | 'partial' | 'error' | 'cancelled';

export interface SyncSummary {
  lastSuccessAt: IsoDateTime | null;     // 最近一次 success/partial 的完成时刻
  lastAttemptAt: IsoDateTime | null;
  lastPhase: 'success' | 'partial' | 'error' | 'cancelled' | null;
}

export interface SyncResult {
  phase: 'success' | 'partial' | 'error' | 'cancelled';
  mode: SyncMode;
  startedAt: IsoDateTime;
  finishedAt: IsoDateTime;
  totalStarred: number;   // 本次 /user/starred 返回的仓库总数（未拿到时为 0）
  added: number;          // 新 Star 的仓库数
  removed: number;        // 取消 Star 被移除的仓库数
  kept: number;           // totalStarred - added
  fetched: number;        // 实际发起 Release 请求的仓库数
  succeeded: number;      // 其中成功（ok 或 none）
  failed: number;         // 其中失败（error）
  skipped: number;        // 增量模式跳过 Release 请求的仓库数
  baselineInitialized: number; // 本次新初始化的基线数量
  persisted: boolean;     // 是否已写入本地存储
  error: AppError | null; // error/partial(因致命错误中断) 时的错误
}

export type SyncEvent =
  | { type: 'sync:start'; at: IsoDateTime; mode: SyncMode }
  | { type: 'sync:profile'; profile: UserProfile }
  | { type: 'sync:reconcile'; totalStarred: number; added: number; removed: number; toFetch: number; skipped: number }
  | {
      type: 'sync:progress';
      completed: number;     // 已处理的待抓仓库数（含失败）
      total: number;         // 待抓仓库总数 toFetch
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
  verificationUri: string;  // 固定 'https://github.com/login/device'
  expiresIn: number;        // 秒，默认 900
  interval: number;         // 秒，默认 5
}
```

> 说明：`AppErrorCode` 定义在 `errors.ts`（见 §4），`types.ts` 中 `import type { AppErrorCode } from './errors'`；为避免循环，`errors.ts` 不得 import `types.ts`。

---

## 4. 错误模型（`src/lib/errors.ts`）

```ts
export type AppErrorCode =
  | 'NETWORK_ERROR'          // transport 失败（离线/DNS/连接中断）
  | 'TIMEOUT'                // 单次请求超过 30s 未完成
  | 'SERVER_ERROR'           // HTTP 5xx
  | 'UNAUTHORIZED'           // HTTP 401：凭据无效/过期/撤销
  | 'FORBIDDEN'              // HTTP 403 且非限流
  | 'NOT_FOUND'              // HTTP 404
  | 'RATE_LIMITED'           // 主限额：403/429 且 x-ratelimit-remaining: 0
  | 'SECONDARY_RATE_LIMITED' // 次级限额：403/429 且带 retry-after
  | 'VALIDATION_ERROR'       // 本地输入校验失败 / HTTP 422
  | 'NO_CLIENT_ID'           // 未配置 OAuth Client ID
  | 'INVALID_CLIENT_ID'      // device/code 返回错误 client id（HTTP 404/incorrect_client_credentials）
  | 'DEVICE_FLOW_DISABLED'   // error=device_flow_disabled
  | 'AUTH_EXPIRED'           // error=expired_token（授权码过期）
  | 'AUTH_DENIED'            // error=access_denied（用户拒绝）
  | 'CANCELLED'              // 调用方 abort / 用户取消
  | 'UNSAFE_URL'             // 外链不在白名单
  | 'STORAGE_ERROR'          // 本地存储写失败
  | 'PLATFORM_ERROR'         // 原生桥不可用/返回异常
  | 'SYNC_BUSY'              // 并发 runSync
  | 'INVALID_RESPONSE'       // 响应不是预期 JSON 形状
  | 'UNKNOWN';

export interface AppError {
  code: AppErrorCode;
  message: string;                  // 中文、可直接展示
  status: number | null;            // HTTP 状态码（本地错误为 null）
  retryAfterAt: IsoDateTime | null; // 限流恢复时刻（否则 null）
}

export type Result<T> = { ok: true; data: T } | { ok: false; error: AppError };

export const ok = <T>(data: T): Result<T> => ({ ok: true, data });
export const err = <T = never>(error: AppError): Result<T> => ({ ok: false, error });

export function defaultErrorMessage(code: AppErrorCode): string;
export function appError(
  code: AppErrorCode,
  extra?: { message?: string; status?: number | null; retryAfterAt?: string | null },
): AppError;
/** 判断是否应中止本次同步并引导重新登录/等待的致命错误 */
export function isFatalSyncError(code: AppErrorCode): boolean; // UNAUTHORIZED | RATE_LIMITED | SECONDARY_RATE_LIMITED
```

**默认文案表**（`defaultErrorMessage`，`appError` 未给 `message` 时使用；两端提示语必须与此一致）：

| code | 文案 |
| --- | --- |
| `NETWORK_ERROR` | `网络连接失败，请检查网络后重试` |
| `TIMEOUT` | `请求超时，请稍后重试` |
| `SERVER_ERROR` | `GitHub 服务暂时不可用，请稍后重试` |
| `UNAUTHORIZED` | `登录凭据无效或已过期，请重新登录` |
| `FORBIDDEN` | `GitHub 拒绝了该请求（权限不足或访问受限）` |
| `NOT_FOUND` | `请求的资源不存在` |
| `RATE_LIMITED` | `GitHub API 请求已达上限，请稍后重试` |
| `SECONDARY_RATE_LIMITED` | `请求过于频繁，请稍后重试` |
| `VALIDATION_ERROR` | `输入内容不合法` |
| `NO_CLIENT_ID` | `尚未配置 OAuth Client ID` |
| `INVALID_CLIENT_ID` | `OAuth Client ID 无效，请检查后重试` |
| `DEVICE_FLOW_DISABLED` | `该 OAuth App 未启用 Device Flow，请在 GitHub 应用设置中开启` |
| `AUTH_EXPIRED` | `授权码已过期，请重新获取` |
| `AUTH_DENIED` | `你拒绝了授权，未完成登录` |
| `CANCELLED` | `操作已取消` |
| `UNSAFE_URL` | `链接不在允许的外部域名白名单内，已阻止打开` |
| `STORAGE_ERROR` | `本地存储读写失败` |
| `PLATFORM_ERROR` | `平台能力不可用` |
| `SYNC_BUSY` | `已有同步正在进行` |
| `INVALID_RESPONSE` | `GitHub 返回了无法识别的数据` |
| `UNKNOWN` | `发生未知错误` |

> **v1.3 增量**：上表为 `zh-CN`（默认 locale）下的默认文案，21 条错误码枚举与顺序均未改动；`defaultErrorMessage(code)` 改经 `tLib('errors.<code>')` 取当前 locale 文案，`appError()` 纯函数签名不变。`en-US` 译文定义在 `src/lib/i18n.ts` 的 `enUS`，编译期 `Record<LibI18nKey, string>` 强制 100% 对齐。

所有 `src/lib/**` 导出函数**不得抛出异常**给调用方（除开发期断言）：可预期的失败一律以 `Result` 返回 `ok:false`；内部 `try/catch` 兜底为 `UNKNOWN`。

---

## 5. 通用约定

1. **身份键**：仓库身份一律用 `repoId`（GitHub repo id）；所有以仓库为键的 map 其键为 `String(repoId)`。
2. **时间**：存储与逻辑一律 ISO 8601 UTC 字符串（`new Date().toISOString()`）；仅在 `format.ts` 中转为 `Asia/Shanghai` 展示文本；禁止本地时区计算。
3. **不可变**：`selectors.ts`、`version.ts`、`format.ts`、`classify.ts` 为纯函数，不读存储/网络/时间（`formatRelativeTime` 接受 `now` 参数，默认 `Date.now()`——若提供；本版未使用，可省略）。
4. **时钟**：只有 `sync.runSync` 接受可注入 `now?: () => number`（毫秒），缺省 `Date.now`；其余模块测试使用 `vi.useFakeTimers()`。
5. **fetch/网络**：`lib/**` 除 `platform.ts` 外不得直接调用 `fetch`、`XMLHttpRequest`、`window.open`、`localStorage`。
6. **日志**：`console.warn` 仅可输出错误码与上下文（如 `repoFullName`），**严禁**输出 token、Authorization 头、完整响应体。

---

## 6. 模块契约

### 6.1 `platform.ts`（三端适配；唯一的原生/浏览器能力入口）

```ts
export type PlatformKind = 'electron' | 'capacitor' | 'web';

export interface HttpRequestInit {
  url: string;
  method: 'GET' | 'POST';
  headers?: Record<string, string>; // 键原样发送
  body?: string | null;             // 字符串体（如 application/x-www-form-urlencoded 或 JSON）
  timeoutMs?: number;               // 默认 30000
  signal?: AbortSignal;
  proxyPrefix?: string | null;      // v1.1.5 增量：同步加速代理 https 前缀（仅 Electron 适配层透传；web / Capacitor 忽略；空/未设 = 直连）
}
export interface HttpResponse {
  status: number;                        // HTTP 状态码；网络错误不走这里
  headers: Record<string, string>;       // 键全部小写，值字符串（多值取首个）
  body: string;                          // 原始文本
}

export type SecureStorageKind = 'electron-safeStorage' | 'capacitor-preferences' | 'web-localStorage';

export interface PlatformAdapter {
  kind: PlatformKind;
  appVersion: string;                              // electron: app.getVersion()（IPC）；capacitor: '@capacitor/app' getInfo().version 或 '0.0.0'；web: '0.0.0-web'
  openExternal(url: string): Promise<Result<void>>;   // 白名单校验后交给系统浏览器
  http(req: HttpRequestInit): Promise<Result<HttpResponse>>; // 传输层错误→Err(NETWORK_ERROR|TIMEOUT|CANCELLED)；HTTP 状态码一律 ok
  getPlainStorage(): KVAdapter;
  getSecureStorage(): KVAdapter;
  getSecureStorageKind(): SecureStorageKind;
  copyText(text: string): Promise<Result<void>>;   // clipboard 写入；失败 PLATFORM_ERROR
  onResume(cb: () => void): () => void;            // 窗口重新聚焦 / App 回到前台 / 页面可见；返回取消订阅
  onOnline(cb: () => void): () => void;            // online 事件或离线→在线
  isOnline(): boolean;
  onBackButton(cb: () => void): () => void;        // 仅 Android 返回键；观察型回调（可并行登记多个，不能消费事件）；其余平台 no-op，返回取消订阅。事件消费见 §7.3 / §8.6
}

export const APP_NAME = 'starCheck';
export const APP_VERSION: string;      // 构建版本：读取 package.json version（构建期注入 define），单一事实源；由 @/lib/format re-export，@/hooks 亦可 re-export
export const ENV_CLIENT_ID: string;    // (import.meta.env.VITE_GITHUB_CLIENT_ID ?? '').trim()
export const EXTERNAL_HOST_ALLOWLIST: readonly string[]; // ['github.com', 'www.github.com', 'docs.github.com']
export const API_HOST_ALLOWLIST: readonly string[];       // ['api.github.com', 'github.com']
export const AVATAR_HOST_ALLOWLIST: readonly string[];    // ['avatars.githubusercontent.com']

export function getPlatform(): PlatformAdapter;
/** 仅测试用：注入替身；传 null 恢复真实实现 */
export function __setPlatformForTests(adapter: PlatformAdapter | null): void;
```

规则：

- `openExternal(url)`：先 `new URL(url)`；协议必须 `https:`，hostname（小写）必须 ∈ `EXTERNAL_HOST_ALLOWLIST`；否则 `Err(UNSAFE_URL)`，不进行任何打开。
- `http(req)`：hostname（小写）必须 ∈ `API_HOST_ALLOWLIST`，否则立即 `Err(UNSAFE_URL)`（未列入错误表的用法，视为编程错误，返回 `Err(appError('UNSAFE_URL'))`）。实现内部负责 `timeoutMs` 计时与 `signal` 监听：超时 → `TIMEOUT`；`signal.aborted` → `CANCELLED`；传输 reject → `NETWORK_ERROR`。取消后必须 abort 底层请求（Electron 发 `starcheck:http-abort`）。
- `isOnline()`：`typeof navigator !== 'undefined' && navigator.onLine !== false`；web/electron 直接使用浏览器语义（Electron `navigator.onLine` 可用）。
- `onResume`：electron：`window.addEventListener('focus', cb)`；capacitor：`App.addListener('appStateChange', ({isActive}) => isActive && cb())`；web：`document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && cb())`。
- `getSecureStorage` 各端实现见 §7。
- **Android 返回键（v1.2）**：Capacitor Android 上 `platform` 初始化时注册**唯一一次** `App.addListener('backButton', handler)`：先按登记顺序调用 `onBackButton(cb)` 观察回调（异常吞掉仅 warn），再 `window.dispatchEvent(new CustomEvent('starcheck:back', { cancelable: true }))`；若 `ev.defaultPrevented === true` 视为前端已消费（关闭浮层），否则调用 `App.exitApp()`。Electron / web **永不派发** `starcheck:back`，`onBackButton` 为 no-op。详见 §7.3 与 §8.6。
- 模块加载时即确定 `kind`：`typeof window !== 'undefined' && !!window.starcheck?.isElectron` → `'electron'`；`window.Capacitor?.isNativePlatform?.()` → `'capacitor'`；否则 `'web'`。

### 6.2 `storage.ts`（持久化）

```ts
export const STORAGE_KEYS = {
  settings: 'sc.v1.settings',
  session: 'sc.v1.session',   // 安全存储
  profile: 'sc.v1.profile',
  repos: 'sc.v1.repos',
  releases: 'sc.v1.releases',
  meta: 'sc.v1.meta',
  sync: 'sc.v1.sync',
  update: 'sc.v1.update',     // v1.5 增量：在线更新状态（设备级，不随退出登录清除）
} as const;

export const DEFAULT_SETTINGS: Readonly<AppSettings>; // { schemaVersion:1, includePrerelease:true, autoSync:true, syncIntervalMinutes:60, theme:'dark', locale:'zh-CN', exitBehavior:'quit', autoLaunch:false, clientId:'', autoCheckUpdates:true, updateRoute:'auto', updateProxy:'https://gh-proxy.com/', syncRoute:'direct', syncProxy:'https://gh-proxy.com/' }

export function sanitizeSettings(raw: unknown): AppSettings; // 非法/缺失字段回退默认；syncIntervalMinutes 不在枚举内取 60；theme 非法取 'dark'；locale 非法取 'zh-CN'（v1.3）；exitBehavior 非法取 'quit'、autoLaunch 非布尔取 false（v1.4）；autoCheckUpdates 缺失/非布尔取 true（v1.5）；updateRoute 非三值之一取 'auto'、updateProxy 经 normalizeProxyPrefix 非法取 'https://gh-proxy.com/'（v1.1.4）；syncRoute 非两值之一取 'direct'、syncProxy 经 normalizeProxyPrefix 非法取 'https://gh-proxy.com/'（v1.1.5；均不升 schemaVersion）

export async function loadSettings(): Promise<AppSettings>;                  // 读失败/JSON 损坏 → DEFAULT_SETTINGS（不抛）
export async function saveSettings(next: AppSettings): Promise<Result<void>>;
export async function loadSession(): Promise<AuthSession | null>;           // 从安全存储读；校验 token 非空字符串且 githubUserId 为数字，否则 null
export async function saveSession(session: AuthSession | null): Promise<Result<void>>; // null → remove
export async function loadProfile(): Promise<UserProfile | null>;
export async function saveProfile(profile: UserProfile | null): Promise<Result<void>>;
export async function loadRepos(): Promise<StarredRepo[]>;                  // 损坏/非数组 → []
export async function saveRepos(repos: StarredRepo[]): Promise<Result<void>>;
export async function loadReleases(): Promise<Record<string, ReleaseInfo>>; // 损坏/非对象 → {}
export async function saveReleases(map: Record<string, ReleaseInfo>): Promise<Result<void>>;
export async function loadMetaMap(): Promise<Record<string, RepoMeta>>;
export async function saveMetaMap(map: Record<string, RepoMeta>): Promise<Result<void>>;
export async function loadSyncSummary(): Promise<SyncSummary>;              // 默认 { null, null, null }
export async function saveSyncSummary(s: SyncSummary): Promise<Result<void>>;
/** 清除账号级数据：session、profile、repos、releases、meta、sync；保留 settings 与 update（v1.5：更新状态为设备级，不随退出登录清除） */
export async function clearAccountData(): Promise<Result<void>>;
/** clearAccountData + 删除 settings + 删除 update（v1.5） */
export async function clearAllData(): Promise<Result<void>>;

// v1.5 增量：在线更新状态（设备级，键 sc.v1.update）
export const DEFAULT_UPDATE_STATE: Readonly<UpdateState>; // { lastCheckAt:null, latestVersion:null, dismissedVersion:null }
export async function loadUpdateState(): Promise<UpdateState>;            // 缺失/JSON 损坏/非对象 → DEFAULT_UPDATE_STATE；字段非非空字符串 → null（不抛）
export async function saveUpdateState(state: UpdateState): Promise<Result<void>>; // 字段归一后写入；写失败 → Err(STORAGE_ERROR)
```

规则：读函数永不 reject（内部 catch → warn → 默认值）；写函数任一 key 抛错 → `Err(STORAGE_ERROR)`，但继续尝试其余 key（尽力清除）。KVAdapter 的 key 使用上表原样传入（安全前缀由适配器内部处理，见 §7）。

### 6.3 `github.ts`（白名单端点封装）

```ts
export const GITHUB_API_BASE = 'https://api.github.com';
export const GITHUB_API_VERSION = '2022-11-28';
export const REQUEST_TIMEOUT_MS = 30000;
export const STARRED_PER_PAGE = 100;
export const MAX_STARRED_PAGES = 100;
export const RELEASES_PER_PAGE = 20;
export const FULL_NAME_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

/** 把 HTTP 响应映射为 AppError（纯函数，nowMs 默认 Date.now） */
export function mapHttpError(res: { status: number; headers: Record<string, string>; body: string }, nowMs?: number): AppError;

export async function fetchCurrentUser(token: string, signal?: AbortSignal): Promise<Result<UserProfile>>;

export interface StarredPageInfo { page: number; count: number; cumulative: number }
export async function fetchAllStarred(
  token: string,
  opts?: { signal?: AbortSignal; onPage?: (info: StarredPageInfo) => void },
): Promise<Result<StarredRepo[]>>;

export async function fetchLatestRelease(
  token: string,
  fullName: string,
  opts?: { includePrerelease?: boolean; signal?: AbortSignal }, // includePrerelease 默认 true
): Promise<Result<ReleaseInfo>>;

export async function fetchDeviceCode(clientId: string, scope: string, signal?: AbortSignal): Promise<Result<DeviceCode>>;

export type DeviceTokenPoll =
  | { state: 'authorized'; accessToken: string; tokenType: string; scope: string | null }
  | { state: 'pending' }
  | { state: 'slow_down'; interval: number }   // 以响应中的 interval 为准；缺失则上次 interval + 5
  | { state: 'expired' }
  | { state: 'denied' };

export async function pollAccessToken(clientId: string, deviceCode: string, signal?: AbortSignal): Promise<Result<DeviceTokenPoll>>;
```

**请求构造**（全部通过 `getPlatform().http`）：

| 函数 | 方法/URL | 头 | Body |
| --- | --- | --- | --- |
| `fetchCurrentUser` | `GET {API}/user` | `Accept: application/vnd.github+json`、`Authorization: Bearer {token}`、`X-GitHub-Api-Version: 2022-11-28` | — |
| `fetchAllStarred` page N | `GET {API}/user/starred?per_page=100&page=N` | `Accept: application/vnd.github.star+json`、`Authorization: Bearer {token}`、`X-GitHub-Api-Version`、`User-Agent: starCheck` | — |
| `fetchLatestRelease`（关闭测试版） | `GET {API}/repos/{owner}/{repo}/releases/latest` | 同标准头 | — |
| `fetchLatestRelease`（包含测试版） | `GET {API}/repos/{owner}/{repo}/releases?per_page=20&page=1` | 同标准头 | — |
| `fetchDeviceCode` | `POST https://github.com/login/device/code` | `Accept: application/json`、`Content-Type: application/x-www-form-urlencoded`、`User-Agent: starCheck` | `client_id=…&scope=…`（`encodeURIComponent`） |
| `pollAccessToken` | `POST https://github.com/login/oauth/access_token` | 同上 | `client_id=…&device_code=…&grant_type=urn:ietf:params:oauth:grant-type:device_code` |

**`mapHttpError` 映射表**（判定顺序严格如下）：

1. `status === 401` → `UNAUTHORIZED`。
2. `(status === 403 || status === 429)` 且 `headers['x-ratelimit-remaining'] === '0'` → `RATE_LIMITED`，`retryAfterAt = headers['x-ratelimit-reset']`（epoch 秒）→ ISO（非法则 `nowMs + 60_000`）。
3. `(status === 403 || status === 429)` 且 `headers['retry-after']` 存在 → `SECONDARY_RATE_LIMITED`，`retryAfterAt = nowMs + Number(retry-after)*1000`（非法按 60 秒）。
4. `status === 403` → `FORBIDDEN`。
5. `status === 404` → `NOT_FOUND`。
6. `status === 422` → `VALIDATION_ERROR`。
7. `status >= 500` → `SERVER_ERROR`。
8. 其他 → `UNKNOWN`。
（均带 `status`；第 2/3 条以外 `retryAfterAt=null`；`message` 使用默认文案。）

**`fetchCurrentUser`**：解析 JSON 为对象；要求 `typeof login === 'string' && typeof id === 'number'`；返回 `{ login, githubUserId: id, name: typeof name === 'string' ? name : null, avatarUrl: avatar_url, htmlUrl: html_url }`；形状不符 → `INVALID_RESPONSE`。

**`fetchAllStarred`**：

- 循环 `page = 1..MAX_STARRED_PAGES`：`GET …/user/starred?per_page=100&page=${page}`；非 2xx → 返回 `Err(mapHttpError)`。
- 解析数组；兼容两种元素形状：`{ starred_at, repo: {...} }`（star+json）或直接 repo 对象（`starredAt=null`）。
- 映射 `StarredRepo`：`repoId=repo.id`、`fullName=repo.full_name`、`owner=repo.owner?.login ?? fullName.split('/')[0]`、`name=repo.name`、`description=repo.description ?? null`、`htmlUrl=repo.html_url`、`language=repo.language ?? null`、`topics=Array.isArray(repo.topics)? repo.topics : []`、`stargazersCount=repo.stargazers_count ?? 0`、`archived=!!repo.archived`、`fork=!!repo.fork`、`isPrivate=!!repo.private`、`defaultBranch=repo.default_branch ?? ''`、`pushedAt=repo.pushed_at ?? null`、`starredAt=starred_at ?? null`。
- 终止条件：本页返回条数 `< STARRED_PER_PAGE` → 结束；否则继续下一页。`onPage({page, count, cumulative})`。到 `MAX_STARRED_PAGES` 强制结束（超出部分不处理，属已知限制）。
- 输出按 `repoId` 去重（后者覆盖前者），不保证排序。
- 任何一步失败 → 返回 `Err`（**不返回部分结果**）。

**`fetchLatestRelease`**（`includePrerelease` 缺省 `true`）：

1. 校验 `FULL_NAME_RE.test(fullName)`，否则 `Err(VALIDATION_ERROR)`。
2. 创建 `base: ReleaseInfo`：`{ status:'none', latest:null, latestStable:null, latestPrerelease:null, fetchedAt:null, includePrerelease, basedOnPushedAt:null, errorCode:null }`。
3. 若 `includePrerelease === false`：
   - `GET /repos/{fullName}/releases/latest`。
   - `404` → `ok({...base, fetchedAt: nowIso})`（status `'none'`）。
   - 非 200 → `Err(mapHttpError)`（含 401/限流等，由调用方决定致命/单仓失败）。
   - 200 → `snap = toSnapshot(json)`；`ok({...base, status:'ok', latest:snap, latestStable: snap.prerelease ? null : snap, latestPrerelease: snap.prerelease ? snap : null, fetchedAt: nowIso})`。
4. 若 `includePrerelease === true`：
   - `GET /repos/{fullName}/releases?per_page=20&page=1`。
   - `404` → `ok({...base, fetchedAt: nowIso})`。
   - 非 200 → `Err(mapHttpError)`；200 但非数组 → `Err(INVALID_RESPONSE)`。
   - 过滤 `draft === true` 的项；`toSnapshot`；过滤掉无法得到合法 `tagName/htmlUrl` 的项。
   - 排序（**不依赖 API 返回顺序**）：`publishedAt` 降序 → 相同则 `createdAt` 降序 → 相同则 `releaseId` 降序。
   - 空数组 → `ok({...base, fetchedAt: nowIso})`（`'none'`）。
   - 否则：`latest = list[0]`；`latestStable = list.find(s => !s.prerelease) ?? null`；`latestPrerelease = list.find(s => s.prerelease) ?? null`；`ok({...base, status:'ok', latest, latestStable, latestPrerelease, fetchedAt: nowIso})`。
5. `toSnapshot(json)`：`{ releaseId: json.id, tagName: String(json.tag_name), title: typeof json.name === 'string' && json.name !== '' ? json.name : null, htmlUrl: json.html_url, publishedAt: json.published_at ?? json.created_at, createdAt: json.created_at, prerelease: !!json.prerelease }`；`publishedAt/createdAt` 缺失或 `tagName` 为空 → 该条无效（跳过）。

**`fetchDeviceCode(clientId, scope)`**：POST；200 解析 `{device_code,user_code,verification_uri,expires_in,interval}` → `ok({deviceCode, userCode, verificationUri, expiresIn: expires_in ?? 900, interval: interval ?? 5})`；`verificationUri` 强制为 `'https://github.com/login/device'`。非 200：body 解析为 JSON/表单 `error` 字段：`device_flow_disabled` → `DEVICE_FLOW_DISABLED`；`incorrect_client_credentials` 或 `unsupported_grant_type` 或 404 → `INVALID_CLIENT_ID`；`status===401/403` → 对应映射；其他 → `mapHttpError`。

**`pollAccessToken(clientId, deviceCode)`**：POST；解析响应体（优先 `JSON.parse`；若失败按 `application/x-www-form-urlencoded` 解析 `k=v&…`）。分支：

- 含非空 `access_token` → `ok({ state:'authorized', accessToken, tokenType: token_type ?? 'bearer', scope: 响应 scope 或 null })`。
- `error === 'authorization_pending'` → `ok({state:'pending'})`。
- `error === 'slow_down'` → `ok({state:'slow_down', interval: Number(json.interval) > 0 ? Number(json.interval) : 0})`（0 表示由调用方按 +5 退避）。
- `error === 'expired_token'` → `ok({state:'expired'})`。
- `error === 'access_denied'` → `ok({state:'denied'})`。
- `error === 'incorrect_device_code' | 'incorrect_client_credentials' | 'unsupported_grant_type'` → `Err(code='INVALID_CLIENT_ID')`（附 body 错误串于 message 后缀）。
- 其他非 2xx → `Err(mapHttpError)`；其余 → `Err(INVALID_RESPONSE)`。

### 6.4 `auth.ts`

```ts
export const DEFAULT_SCOPE = 'read:user';
export const PAT_RE = /^[A-Za-z0-9_]{20,255}$/;

export interface EffectiveClientId { clientId: string; source: 'settings' | 'env' | 'none' }
export function effectiveClientId(settings: Pick<AppSettings, 'clientId'>): EffectiveClientId; // settings 去空白非空 → settings；否则 ENV_CLIENT_ID 非空 → env；否则 none

export interface SignInResult { session: AuthSession; profile: UserProfile }

export interface DeviceFlowHandlers {
  onCode: (code: DeviceCode) => void;
  onStatus?: (status: 'waiting' | 'slow_down') => void;
  signal?: AbortSignal;
}
export async function signInWithDeviceFlow(handlers: DeviceFlowHandlers): Promise<Result<SignInResult>>;
export async function signInWithPat(pat: string, signal?: AbortSignal): Promise<Result<SignInResult>>;

export type RestoreOutcome =
  | { state: 'signed_in'; session: AuthSession; profile: UserProfile }
  | { state: 'signed_out' }
  | { state: 'expired'; error: AppError }                                       // 已清除账号数据
  | { state: 'offline'; session: AuthSession; profile: UserProfile | null; error: AppError };

export async function restoreSession(): Promise<RestoreOutcome>;
/** 退出并清除：clearAccountData()（settings 保留） */
export async function signOutAndClear(): Promise<Result<void>>;
```

**`signInWithPat(pat)` 步骤**：

1. `trimmed = pat.trim()`；不匹配 `PAT_RE` → `Err(VALIDATION_ERROR, 'Token 格式不正确，请检查后重试')`。
2. `fetchCurrentUser(trimmed)`；失败原样返回其 `Err`（401 → `UNAUTHORIZED`，默认文案"登录凭据无效或已过期，请重新登录"可覆盖为 `Token 无效或已过期，请重新生成`）。
3. 成功 → `commitSignIn(token, 'pat', null, profile)`。

**`signInWithDeviceFlow(handlers)` 步骤**：

1. `settings = await loadSettings()`；`{clientId, source}` = `effectiveClientId(settings)`；`clientId === ''` → `Err(NO_CLIENT_ID, '尚未配置 OAuth Client ID，请先在设置中填写')`。
2. `fetchDeviceCode(clientId, DEFAULT_SCOPE, signal)`；失败返回 `Err`。
3. `handlers.onCode(code)`；`intervalMs = code.interval * 1000`；`deadline = Date.now() + code.expiresIn * 1000`。
4. 循环：
   - `await sleep(intervalMs, signal)`（可被 signal 立即打断 → 返回 `Err(CANCELLED)`）。
   - 若 `Date.now() >= deadline` → `Err(AUTH_EXPIRED)`。
   - `pollAccessToken(clientId, code.deviceCode, signal)`：
     - `Err(NETWORK_ERROR|TIMEOUT)`：`netFailures++`，若 `> 3` → 返回该 `Err`；否则 `await sleep(intervalMs, signal)` 后同一轮继续轮询（不重新 sleep 首间隔：实现为直接进入下一轮循环即可）。
     - 其他 `Err` → 返回。
     - `pending` → 继续（`onStatus?.('waiting')`）。
     - `slow_down` → `intervalMs = (res.interval > 0 ? res.interval : intervalMs / 1000 + 5) * 1000`；`onStatus?.('slow_down')`；继续。
     - `expired` → `Err(AUTH_EXPIRED)`；`denied` → `Err(AUTH_DENIED)`。
     - `authorized` → 跳出循环，进入 5。
5. `fetchCurrentUser(res.accessToken, signal)`；失败 → 返回 `Err`（401 时 message 覆盖为 `授权已通过但无法读取 GitHub 用户信息，请重试`）。
6. `commitSignIn(res.accessToken, 'oauth', res.scope, profile)` → `ok({session, profile})`。

**`commitSignIn(token, tokenType, scope, profile)`（内部）**：

1. `existingProfile = await loadProfile()`；若 `existingProfile && existingProfile.githubUserId !== profile.githubUserId` → `await clearAccountData()`。
2. 构造 `AuthSession{ token, tokenType, scope, obtainedAt: new Date().toISOString(), login: profile.login, githubUserId: profile.githubUserId }`。
3. `saveSession(session)` 失败 → `Err(STORAGE_ERROR)`；`saveProfile(profile)` 失败 → `Err(STORAGE_ERROR)`（session 已存的容忍：返回错误，由用户重试）。

**`restoreSession()` 步骤**：

1. `session = await loadSession()`；`null` → `{state:'signed_out'}`。
2. `cached = await loadProfile()`。
3. `res = await fetchCurrentUser(session.token)`：
   - `ok(profile)`：若 `cached && (cached.githubUserId !== profile.githubUserId || cached.login !== profile.login)` → `clearAccountData()`（随后 commit 式重存 session? **不重存**：该分支只清旧数据，保留 session 并用新 profile 覆盖保存：`saveProfile(profile)`；若 `session.githubUserId !== profile.githubUserId` 则更新 `session.login/githubUserId` 后 `saveSession`）。返回 `{state:'signed_in', session: 最新session, profile}`。
   - `UNAUTHORIZED`：`clearAccountData()` → `{state:'expired', error}`。
   - `NETWORK_ERROR | TIMEOUT`：`{state:'offline', session, profile: cached, error}`。
   - 其他错误（FORBIDDEN/限流等）：`{state:'offline', session, profile: cached, error}`（不视为过期，不清数据）。
4. `restoreSession` 永不 reject。

**`signOutAndClear()`**：`clearAccountData()`。

### 6.5 `classify.ts`

```ts
export const CATEGORY_NAMES = [
  '学习与资源', 'AI 与应用', '移动与跨端', '前端与 UI', '后端与云原生',
  '数据与算法', '开发工具', '安全与网络', '未分类',
] as const; // 顺序即匹配优先级；最后一项为兜底
export type CategoryName = (typeof CATEGORY_NAMES)[number];

export interface CategoryRule { category: CategoryName; keywords: readonly string[] }
/** CATEGORY_RULES 不含 '未分类'；顺序 = 匹配优先级 */
export const CATEGORY_RULES: readonly CategoryRule[];

export const LANGUAGE_FALLBACK: Readonly<Record<string, CategoryName>>;

export type ClassifyInput = Pick<StarredRepo, 'topics' | 'language' | 'name'>;
export function classifyRepo(repo: ClassifyInput): CategoryName;
export function isCategoryName(value: string): value is CategoryName;
```

**算法（必须逐字等价）**：

```ts
const split = (s: string): string[] => s.toLowerCase().trim().split(/[-_./\s]+/).filter(Boolean);

function tokenMatch(rule: CategoryRule, rawTopics: string[], topicTokens: Set<string>, nameTokens: Set<string>): boolean {
  return rule.keywords.some((kw) => rawTopics.includes(kw) || topicTokens.has(kw) || nameTokens.has(kw));
}

classifyRepo(repo) {
  const rawTopics = (repo.topics ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean);
  const topicTokens = new Set(rawTopics.flatMap(split));
  const nameTokens = new Set(split(repo.name ?? ''));
  // ① topics（原始 topic 或切分后的 token）
  for (const rule of CATEGORY_RULES) if (rule.keywords.some((kw) => rawTopics.includes(kw) || topicTokens.has(kw))) return rule.category;
  // ② name 切分 token
  for (const rule of CATEGORY_RULES) if (rule.keywords.some((kw) => nameTokens.has(kw))) return rule.category;
  // ③ language 兜底
  const lang = repo.language?.trim();
  if (lang && LANGUAGE_FALLBACK[lang]) return LANGUAGE_FALLBACK[lang];
  return '未分类';
}
```

> 注意：`tokenMatch` 仅作说明；实现必须按上面顺序：**先只用 topics 匹配全部规则，再只用 name tokens 匹配全部规则，最后 language**。

**`CATEGORY_RULES` 完整关键词表**（小写；含连字符的为完整 topic 名，其余同时按 token 匹配）：

| 优先级 | 分类 | keywords |
| --- | --- | --- |
| 1 | 学习与资源 | `awesome`, `awesome-list`, `tutorial`, `tutorials`, `course`, `courses`, `book`, `books`, `interview`, `interviews`, `roadmap`, `learning-notes`, `examples`, `example`, `cheatsheet`, `cheatsheets`, `notes`, `guide`, `guides`, `resources`, `study`, `leetcode` |
| 2 | AI 与应用 | `ai`, `llm`, `llms`, `gpt`, `chatgpt`, `agent`, `agents`, `ml`, `machine-learning`, `deep-learning`, `pytorch`, `tensorflow`, `langchain`, `rag`, `openai`, `claude`, `gemini`, `llama`, `stable-diffusion`, `diffusion`, `transformer`, `transformers`, `embedding`, `embeddings`, `vector-database`, `chatbot`, `mcp`, `llmops`, `inference`, `fine-tuning`, `copilot`, `prompt-engineering`, `prompts`, `nlp`, `computer-vision`, `generative-ai` |
| 3 | 移动与跨端 | `android`, `ios`, `flutter`, `react-native`, `swiftui`, `kotlin`, `mobile`, `miniprogram`, `wechat`, `wechat-miniprogram`, `harmonyos`, `capacitor`, `cordova`, `ionic`, `jetpack-compose`, `expo` |
| 4 | 前端与 UI | `react`, `reactjs`, `vue`, `vuejs`, `vue3`, `angular`, `svelte`, `sveltekit`, `nextjs`, `next.js`, `nuxt`, `nuxtjs`, `remix`, `astro`, `tailwind`, `tailwindcss`, `css`, `scss`, `sass`, `html`, `frontend`, `front-end`, `ui`, `ux`, `design-system`, `component-library`, `storybook`, `vite`, `webpack`, `electron`, `redux`, `zustand`, `jquery`, `bootstrap` |
| 5 | 后端与云原生 | `backend`, `back-end`, `server`, `api`, `rest-api`, `graphql`, `microservice`, `microservices`, `docker`, `kubernetes`, `k8s`, `cloud-native`, `serverless`, `nginx`, `redis`, `devops`, `ci-cd`, `self-hosted`, `kafka`, `rabbitmq`, `message-queue`, `distributed-systems`, `spring-boot`, `django`, `flask`, `fastapi`, `nodejs`, `node`, `grpc`, `express` |
| 6 | 数据与算法 | `data`, `database`, `databases`, `sql`, `nosql`, `analytics`, `visualization`, `etl`, `spark`, `pandas`, `jupyter`, `statistics`, `algorithm`, `algorithms`, `bigdata`, `data-science`, `data-analysis`, `data-visualization`, `data-engineering`, `bi`, `airflow`, `dbt`, `clickhouse`, `elasticsearch` |
| 7 | 开发工具 | `cli`, `terminal`, `devtools`, `developer-tools`, `ide`, `editor`, `vim`, `neovim`, `vscode`, `git`, `sdk`, `debugger`, `debugging`, `lint`, `linter`, `eslint`, `prettier`, `compiler`, `build-tools`, `package-manager`, `dotfiles`, `shell`, `bash`, `zsh`, `tmux`, `formatter` |
| 8 | 安全与网络 | `security`, `cybersecurity`, `pentest`, `penetration-testing`, `hacking`, `crypto`, `cryptography`, `encryption`, `vpn`, `proxy`, `firewall`, `network`, `networking`, `privacy`, `osint`, `malware`, `reverse-engineering` |

**`LANGUAGE_FALLBACK`**（键为 GitHub 语言名精确值）：

| 分类 | 语言 |
| --- | --- |
| 前端与 UI | `TypeScript`, `JavaScript`, `Vue`, `Svelte`, `Astro`, `HTML`, `CSS`, `SCSS`, `Less` |
| AI 与应用 | `Python` |
| 数据与算法 | `Jupyter Notebook` |
| 后端与云原生 | `Go`, `Rust`, `Java`, `C`, `C++`, `C#`, `PHP`, `Ruby`, `Elixir`, `Erlang`, `Shell`, `Dockerfile`, `HCL`, `Zig`, `Lua` |
| 移动与跨端 | `Kotlin`, `Swift`, `Dart`, `Objective-C`, `Objective-C++` |
| 开发工具 | `PowerShell`, `Vim Script`, `Batchfile`, `Makefile` |

### 6.6 `version.ts`

```ts
export function normalizeTag(raw: string): string;
export interface ParsedVersion {
  major: number; minor: number; patch: number;
  prerelease: readonly (string | number)[];
}
export function parseVersion(raw: string): ParsedVersion | null;
/** a<b → -1；相等 0；a>b → 1；任一方无法解析 → null。内部先 normalizeTag。 */
export function compareVersions(a: string, b: string): -1 | 0 | 1 | null;
/** 见 §11 规则 */
export function getBaselineStatus(
  baselineVersion: string | null,
  baselineInitialized: boolean,
  latestTag: string | null,
): BaselineStatus;
```

**`normalizeTag(raw)`**（按序）：

1. `s = raw.trim()`。
2. 去掉前导 `release-`、`release/`、`Release-`、`Release/`（不区分大小写，仅去掉一次，重复去至多 1 次后继续）。
3. 若 `s` 匹配 `^[vV](?=\d)` → 去掉首字符。
4. 去掉 `+` 及其后的 build 元数据（第一个 `+` 起截断）。
5. 返回 `s`（保留 `-prerelease` 段，大小写保留）。

**`parseVersion(raw)`**：`n = normalizeTag(raw)`；正则 `^(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?$`；不匹配 → `null`；`major/minor/patch = Number(...)`（缺省 0）；`prerelease`：无则 `[]`，有则按 `.` 切分，每段若 `^\d+$` → `Number`，否则保持字符串原样（区分大小写）。

**`compareVersions(a, b)`**：

1. `pa = parseVersion(a)`，`pb = parseVersion(b)`；任一为 `null` → `null`。
2. 依次比较 `major, minor, patch`，不等返回符号。
3. `preA = pa.prerelease`、`preB = pb.prerelease`：两者皆空 → `0`；`preA` 空且 `preB` 非空 → `1`；`preA` 非空且 `preB` 空 → `-1`。
4. 逐索引比较 prerelease 段，直到一方耗尽：段相等则继续；若一方先耗尽 → 段数多者更大（`1` / `-1`）。段比较：数字 vs 数字 → 数值；数字 vs 字符串 → 数字更小（`-1`）；字符串 vs 字符串 → `a < b ? -1 : 1`（UTF-16 码元比较，`<`/`>` 运算符）。
5. 全等 → `0`。

**`getBaselineStatus(baselineVersion, baselineInitialized, latestTag)`**：

```
if (baselineVersion === null || baselineVersion.trim() === '' || !baselineInitialized) {
  return 'unset';                       // 无基线
}
if (latestTag === null || latestTag.trim() === '') {
  return 'incomparable';                // 有基线但没有可用最新版
}
const cmp = compareVersions(latestTag, baselineVersion);
if (cmp === null) {
  return normalizeTag(latestTag) === normalizeTag(baselineVersion) ? 'equal' : 'incomparable';
}
if (cmp > 0) return 'behind';           // latest 更新 → 基线落后
if (cmp < 0) return 'ahead';
return 'equal';
```

> UI 语义：`behind` = 基线落后于最新 → "有新版本"，**唯一**计入"有更新"的状态；`ahead` = 基线高于最新 → "高于最新"；`incomparable` → "无法比较"；`unset` → "未设基线"；`equal` → "已是最新"。

### 6.7 `format.ts`

```ts
/** 版本号单一事实源 re-export：定义在 platform.ts；前端一律从 '@/lib/format'（或 '@/hooks'）导入 */
export { APP_VERSION } from './platform';

export const SHANGHAI_TIME_ZONE = 'Asia/Shanghai';
export const NO_VALUE = '—';                    // U+2014
export const NO_RELEASE_TEXT = '暂无 Release';

export const CHANGE_TYPE_LABELS: Record<ChangeType, string>;   // { stable:'正式版', prerelease:'测试版', none:'无 Release' }
export const BASELINE_STATUS_LABELS: Record<BaselineStatus, string>; // { equal:'已是最新', behind:'有新版本', ahead:'高于最新', incomparable:'无法比较', unset:'未设基线' }
export const RELEASE_STATUS_TEXT: Record<ReleaseStatus, string>;     // { ok:'', none:'暂无 Release', error:'获取失败', pending:'同步中…' }
export const AUTH_METHOD_LABELS: Record<TokenType, string>;          // { oauth:'OAuth 设备码', pat:'Personal Access Token' }

/** 北京时间 'YYYY-MM-DD HH:mm'；null/空/非法 → NO_VALUE；永不抛。 */
export function formatBeijingTime(iso: string | null | undefined): string;
/** 北京时间 'YYYY-MM-DD'；非法 → NO_VALUE */
export function formatBeijingDate(iso: string | null | undefined): string;
/** 'HH:mm'；非法 → NO_VALUE */
export function formatBeijingClock(iso: string | null | undefined): string;
/** 'YYYY-MM-DD HH:mm' 或 '—'，以 epoch 毫秒输入 */
export function formatBeijingFromMs(ms: number | null | undefined): string;
/** 千分位整数：1280 → '1,280'；负数/NaN → '0' */
export function formatCount(n: number): string;
/** 倒计时 mm:ss（秒数下限 0）：754 → '12:34' */
export function formatCountdown(totalSeconds: number): string;
/** 截断加省略号（总长 ≤ max，含省略号） */
export function truncate(text: string, max: number): string;
/** 显示名：name 去空白非空优先，否则 login */
export function displayName(profile: Pick<UserProfile, 'name' | 'login'>): string;
/** 首字母头像占位：取 login 首字符大写 */
export function avatarInitial(login: string): string;
/** 文案：'上次同步 12-24 08:15' / 无则 '尚未同步'（输入为 iso；展示为北京时间 'MM-DD HH:mm'） */
export function formatLastSyncLabel(iso: string | null | undefined, nowIso?: string): string;
```

> **`APP_VERSION` 单一事实源（v1.2）**：定义于 `platform.ts`（§6.1）；`format.ts` 原样 re-export；`@/hooks` 再 re-export。前端（如设置「关于」区展示版本号）**只从 `@/lib/format` 导入**（或经 `@/hooks`），不得直接 import `@/lib/platform`，不得自行读取 `package.json` 或 `import.meta.env`。

> **lib 级双语引擎（v1.3 增量）**：实现于 `src/lib/i18n.ts`（零第三方依赖，后端所有），`format.ts` 按白名单 re-export：
>
> ```ts
> export const SUPPORTED_LOCALES = ['zh-CN', 'en-US'] as const;
> export const DEFAULT_LOCALE: Locale = 'zh-CN';
> export function getLocale(): Locale;
> export function setLocale(locale: Locale): void;      // 同步、不抛、非法回退默认
> export type LibI18nKey = keyof typeof zhCN;          // 含 errors.*(21)、label.changeType.*、label.baselineStatus.*、common.*、category.*
> export function tLib(key: LibI18nKey, vars?: Record<string, string | number>): string; // {name} 插值；缺失回退 zh-CN 再回退 key，绝不抛
> export function categoryLabel(canonical: string, locale?: Locale): string; // 仅显示层映射 9 个 CATEGORY_NAMES，不改存储值
> ```
>
> `zhCN` / `enUS` 编译期 100% 对齐；`bootstrap()` 与 `updateSettings(patch)` 同步 `setLocale(settings.locale)` 与 `document.documentElement.lang`；`public/theme-init.js` 首帧从 `sc.v1.settings.locale` 恢复 `html[lang]`。主题 `system` 仍解析为 `dark`/`light`，其余 5 个 ID 原样写 `html[data-theme]`；`color-scheme` 由 `DARK_THEMES`（`dark`/`nebula`/`aurora`）决定。

时间实现要求：使用 `Intl.DateTimeFormat('en-CA', { timeZone: SHANGHAI_TIME_ZONE, year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hourCycle:'h23' })` 的 `formatToParts` 组装，或用固定偏移实现（`new Date(ms + 8*3600*1000)` 后取 UTC 字段；中国无夏令时，二者等价）。禁止使用 `toLocaleString()` 默认时区。用例见 §12。

`formatLastSyncLabel`：`nowIso` 仅用于测试（未使用可不实现该参数行为，保持签名）。实现在无 `nowIso` 时：`iso === null → '尚未同步'`；否则 `'上次同步 ' + 北京时间 'MM-DD HH:mm'`。

### 6.8 `meta.ts`（本地元数据编辑）

```ts
export function autoCategoryOf(repo: Pick<StarredRepo, 'topics' | 'language' | 'name'>): CategoryName;
export function createDefaultMeta(repo: StarredRepo, nowIso: string): RepoMeta; // { repoId, category: autoCategoryOf(repo), categorySource:'auto', baselineVersion:null, baselineSource:'unset', baselineInitialized:false, updatedAt: nowIso }
/** 读取 metaMap，修改并持久化（仅写 sc.v1.meta）。返回更新后的 RepoMeta。 */
export async function setRepoCategory(repoId: number, category: string): Promise<Result<RepoMeta>>;
export async function resetRepoCategory(repoId: number): Promise<Result<RepoMeta>>;
export async function setRepoBaseline(repoId: number, version: string): Promise<Result<RepoMeta>>;
export async function resetRepoBaselineToLatest(repoId: number): Promise<Result<RepoMeta>>;
```

规则（全部先 `loadRepos()` 校验 `repoId` 存在，否则 `Err(NOT_FOUND)`；再 `loadMetaMap()`，缺失则用 `createDefaultMeta(repo, nowIso)`）：

- `setRepoCategory`：`category` 必须 ∈ `CATEGORY_NAMES`（精确匹配），否则 `Err(VALIDATION_ERROR, '分类不在预置范围内')`；写 `category=category`、`categorySource='manual'`、`updatedAt=now`。
- `resetRepoCategory`：`category = autoCategoryOf(repo)`、`categorySource='auto'`、`updatedAt=now`。
- `setRepoBaseline(repoId, version)`：`v = version.trim()`；若 `v === ''` → 转调 `resetRepoBaselineToLatest`；长度 > 64 或含 `[^A-Za-z0-9._\-+/]` 字符 → `Err(VALIDATION_ERROR, '版本号只能包含字母、数字与 . _ - + /，且不超过 64 个字符')`；写 `baselineVersion=v`、`baselineSource='manual'`、`baselineInitialized=true`、`updatedAt=now`。
- `resetRepoBaselineToLatest`：`rel = (await loadReleases())[String(repoId)]`；若 `rel?.status === 'ok' && rel.latest` → `baselineVersion = rel.latest.tagName`、`baselineSource='init'`、`baselineInitialized=true`；否则 → `baselineVersion=null`、`baselineSource='unset'`、`baselineInitialized=false`；`updatedAt=now`。
- 写回 `saveMetaMap(map)`；失败 → `Err(STORAGE_ERROR)`。各函数互不并发写同一 key（UI 层对同仓库编辑串行，见 §8.2 字段与 §8.3 第 9 条）。

### 6.9 `sync.ts`

```ts
export interface RunSyncOptions {
  mode?: SyncMode;                       // 默认 'incremental'
  includePrerelease?: boolean;           // 缺省读取 settings.includePrerelease（测试用注入）
  signal?: AbortSignal;
  onEvent?: (event: SyncEvent) => void;
  now?: () => number;                    // 毫秒，默认 Date.now
}
export const SYNC_CONCURRENCY = 4;
export async function runSync(opts?: RunSyncOptions): Promise<SyncResult>;
/** 当前是否有同步在执行（供 hooks 与测试使用） */
export function isSyncRunning(): boolean;
```

**并发保护**：模块级 `running` 标志；已有同步进行中 → 立即返回 `{...空的 SyncResult, phase:'error', mode, error: appError('SYNC_BUSY'), persisted:false, startedAt=finishedAt=nowIso}`，不发事件。

**算法（规范）**：

```
runSync(opts):
  t0 = now(); startedAt = iso(t0); mode = opts.mode ?? 'incremental'
  makeResult(phase, patch) → SyncResult（未列字段按 0/false/null）
  emit = (e) => opts.onEvent?.(e)

  session = await loadSession()
  if (!session): emit done(error UNAUTHORIZED, persisted:false); return
  settings = await loadSettings(); include = opts.includePrerelease ?? settings.includePrerelease
  emit { sync:start, at: startedAt, mode }

  // 阶段 A：身份
  profR = await fetchCurrentUser(session.token, signal)
  if (!profR.ok):
      if abort → CANCELLED('cancelled')
      else phase 'error', error=profR.error, persisted=false
  profile = profR.data
  emit { sync:profile, profile }

  // 阶段 B：Star 表（整表，一次性取完才继续）
  starR = await fetchAllStarred(session.token, { signal })
  if (!starR.ok): 同上（abort→cancelled；否则 error 不落盘）

  // 阶段 C：对账
  prevRepos = await loadRepos(); prevById = Map(repoId→repo)
  releases = await loadReleases(); metaMap = await loadMetaMap()
  starred = starR.data; newIds = Set(starred.map(r=>r.repoId))
  removedIds = [...prevById.keys()].filter(id => !newIds.has(id))
  addedIds   = [...newIds].filter(id => !prevById.has(id))
  for id of removedIds: delete releases[String(id)]; delete metaMap[String(id)]
  // 注：releases/meta 中可能存在不在 prevById 的孤儿键（异常恢复）→ 一并删除（键 ∉ newIds 即删）

  // 阶段 D-0：决定待抓集合
  toFetch = []
  for repo of starred:
     ex = releases[String(repo.repoId)]
     if mode==='full' → need = true
     else if !ex → need = true
     else if ex.status==='error' || ex.status==='pending' → need = true
     else if ex.status==='none'  → need = (repo.pushedAt ?? null) !== (ex.basedOnPushedAt ?? null)
     else /* ok */               → need = (repo.pushedAt ?? null) !== (ex.basedOnPushedAt ?? null)
                                         || ex.includePrerelease !== include
     if need → toFetch.push(repo)
  skipped = starred.length - toFetch.length
  // 顺序：added 优先，其次上次 status==='error'，其余按 fullName 小写升序
  emit { sync:reconcile, totalStarred: starred.length, added: addedIds.length, removed: removedIds.length, toFetch: toFetch.length, skipped }

  // 阶段 D：抓取（工作池并发 SYNC_CONCURRENCY）
  completed=0; failed=0; fatal=null
  for each repo (pool):
     if fatal || signal.aborted → 不再领取新任务
     r = await fetchLatestRelease(session.token, repo.fullName, { includePrerelease: include, signal })
     if r.ok:
        releases[id] = { ...r.data, basedOnPushedAt: repo.pushedAt ?? null, includePrerelease: include }
        outcome='ok' if r.data.status==='ok' else 'none'
     else:
        code = r.error.code
        if code==='CANCELLED' → fatal=null; break-all（按 cancelled 处理）
        if isFatalSyncError(code):
           fatal = r.error; 若 code 为限流类 → emit { sync:rate-limit, retryAfterAt: (r.error.retryAfterAt ?? iso(now()+60000)), error: r.error }（仅一次）
           不写入该仓（若 releases[id] 不存在则写 error 占位，见下）
        else:  // 单仓失败
           // 不覆盖既有 ok/none 数据；无既有数据（或既有为 error/pending）时写占位：
           if (!releases[id] || ['error','pending'].includes(releases[id].status)):
               releases[id] = errorPlaceholder(code)   // {status:'error', latest:null, latestStable:null, latestPrerelease:null, fetchedAt:null, includePrerelease:include, basedOnPushedAt:null, errorCode:code}
        failed++（仅单仓失败计 failed；fatal 不计入 failed）
     completed++; emit { sync:progress, completed, total: toFetch.length, failed, repoFullName: repo.fullName, outcome, errorCode }
  wait 所有进行中任务结束

  // 决策
  if (signal.aborted || fatal?.code==='CANCELLED'): phase='cancelled', persisted=false, error=CANCELLED(仅 cancelled)
  else if (fatal?.code==='UNAUTHORIZED'): phase='error', persisted=false, error=fatal
  else if (fatal && isRateLimit(fatal.code)): phase='partial', persisted=true, error=fatal
  else: phase = failed>0 ? 'partial' : 'success', persisted=true, error=null

  if (!persisted): emit done(result); return

  // 阶段 E：分类与基线（对所有 starred）
  baselineInitialized = 0
  for repo of starred:
     m = metaMap[String(repo.repoId)]
     if (!m): m = createDefaultMeta(repo, finishedIso)
     if (m.categorySource==='auto'): m.category = autoCategoryOf(repo)
     rel = releases[String(repo.repoId)]
     if (!m.baselineInitialized && rel?.status==='ok' && rel.latest):
         m.baselineVersion = rel.latest.tagName; m.baselineSource='init'; m.baselineInitialized=true; m.updatedAt=finishedIso; baselineInitialized++
     metaMap[String(repo.repoId)] = m

  // 阶段 F：落盘（顺序固定）
  saveRepos(starred) → saveReleases(releases) → saveMetaMap(metaMap) → saveProfile(profile)
  → saveSyncSummary({ lastSuccessAt: finishedIso, lastAttemptAt: finishedIso, lastPhase: phase })
  // 任一 save 失败：不改变已判定 phase，但 result.persisted 仅在全部成功时为 true；
  // 失败时给 result.error 附加（若 error 为空）appError('STORAGE_ERROR')。

  // 阶段 G
  emit { sync:done, result }
  return result
```

补充规定：

- 所有 ISO 时间用 `new Date(now()).toISOString()`；`finishedAt` 在阶段 F 之前取一次即固定。
- `result.totalStarred = starred.length`；`result.added = addedIds.length`；`result.removed = removedIds.length`；`result.kept = totalStarred - added`；`result.fetched = toFetch.length`；`result.succeeded = completed - failedWithFatal?` → 定义：`succeeded = toFetch.length - failed - abortedCount`（未处理完的计 0）；`result.failed = failed`；`result.skipped = skipped`；`result.baselineInitialized`。
- `cancelled` 与 `UNAUTHORIZED`：**0 写入**（不调用任何 save/delete；`releases/meta` 的内存删除自然丢弃）。
- `rate-limit` 部分成功：已删的 removed 键、已抓到的 releases、repos、meta、profile、summary 均落盘；`saveSyncSummary.lastSuccessAt = finishedIso`、`lastPhase='partial'`。
- `sync:progress` 每次完成一个仓库发一次（含失败）；`completed` 单调递增，最大 = `toFetch.length`；`toFetch.length === 0` 时不发 progress，直接跳阶段 E。
- `runSync` 永不 reject（兜底 catch → `phase:'error'`, `error: appError('UNKNOWN')`, `persisted:false`，仍发 `sync:done`）。
- `isSyncRunning()` 同步返回当前是否在跑（`runSync` 开始置 true，`sync:done` 发出前置 false）。

### 6.10 `selectors.ts`

```ts
export interface BuildRowsInput {
  repos: StarredRepo[];
  releases: Record<string, ReleaseInfo>;
  meta: Record<string, RepoMeta>;
}
export interface RepoFilter {
  query: string;                     // 去空白、小写后做子串匹配
  category: string | 'all';          // 'all' 或 RepoRow.category 精确相等
  changeType: ChangeType | 'all';
}
export interface RepoSort {
  key: 'updatedAt' | 'starredAt' | 'name' | 'stars';
  dir: 'asc' | 'desc';
}
export interface RepoSummary {
  total: number; stable: number; prerelease: number; noRelease: number; failed: number; needsAttention: number;
}
export const DEFAULT_FILTER: RepoFilter;   // { query:'', category:'all', changeType:'all' }
export const DEFAULT_SORT: RepoSort;       // { key:'updatedAt', dir:'desc' }

export function buildRepoRows(input: BuildRowsInput): RepoRow[];
export function filterRows(rows: RepoRow[], filter: RepoFilter): RepoRow[];
export function sortRows(rows: RepoRow[], sort: RepoSort): RepoRow[];
export function summarizeRows(rows: RepoRow[]): RepoSummary;
```

**`buildRepoRows`**（对每个 repo）：

- `rel = releases[String(repoId)] ?? { status:'pending', latest:null, latestStable:null, latestPrerelease:null, fetchedAt:null, includePrerelease:true, basedOnPushedAt:null, errorCode:null }`。
- `autoCategory = autoCategoryOf(repo)`；`m = meta[String(repoId)]`；`category = m ? (m.categorySource === 'manual' ? m.category : autoCategory) : autoCategory`；`categorySource = m?.categorySource ?? 'auto'`。
- `baselineVersion = m?.baselineVersion ?? null`；`baselineSource = m?.baselineSource ?? 'unset'`。
- `latest = rel.status === 'ok' ? rel.latest : null`（`error/none/pending` 时界面不可拿旧 latest，字段恒 null）。
- `latestTag = rel.status === 'ok' && rel.latest ? rel.latest.tagName : null`；`baselineStatus = getBaselineStatus(baselineVersion, m?.baselineInitialized ?? false, latestTag)`。
- `changeType = latest ? (latest.prerelease ? 'prerelease' : 'stable') : 'none'`。
- `updatedAtIso = latest ? latest.publishedAt : null`；`updatedAtText = formatBeijingTime(updatedAtIso)`。
- `releaseUrl = rel.status === 'ok' && latest ? latest.htmlUrl : null`。
- `releaseStatus = rel.status`；`releaseErrorCode = rel.status === 'error' ? (rel.errorCode ?? 'UNKNOWN') : null`。
- `latestRelease = latest`；`latestStable = rel.status === 'ok' ? rel.latestStable : null`；`latestPrerelease = rel.status === 'ok' ? rel.latestPrerelease : null`。
- 其余字段直接从 `repo` 拷贝。
- 输出顺序 = 输入 `repos` 顺序（排序交由 `sortRows`）。

**`filterRows`**：`q = filter.query.trim().toLowerCase()`；当 `q` 非空，匹配任一：`fullName`、`name`、`owner`、`description`（null 视 ''）、`language`（null 视 ''）、`category`、`topics` 中任一项（全部小写化后 `includes(q)`）。`category !== 'all'` → `row.category === filter.category`。`changeType !== 'all'` → `row.changeType === filter.changeType`。不修改入参。

**`sortRows`**（返回新数组，稳定排序；用原索引作次键保证稳定）：

| key | 主比较 | 空值位置 |
| --- | --- | --- |
| `updatedAt` | `updatedAtIso` 字符串/时间比较 | 空值永远排最后（与 dir 无关） |
| `starredAt` | `starredAt` 比较 | 空值永远排最后 |
| `name` | `fullName.toLowerCase()` 按码元 `<`/`>` 比较（dir 反向） | — |
| `stars` | `stargazersCount` 数值 | — |

**`summarizeRows`**：`total = rows.length`；`stable = changeType==='stable' 数`；`prerelease = changeType==='prerelease' 数`；`noRelease = changeType==='none' 数`；`failed = releaseStatus==='error' 数`；`needsAttention = baselineStatus==='behind' 数`。（`stable + prerelease + noRelease === total`，`failed` 已计入 `noRelease`。）

---

### 6.11 `update.ts`（在线检查更新，v1.5 增量；纯逻辑 + 可注入传输层）
```ts
export const RELEASES_LATEST_URL = 'https://api.github.com/repos/ASlien/starCheck/releases/latest';
export const RELEASES_PAGE_URL = 'https://github.com/ASlien/starCheck/releases';
export const UPDATE_CHECK_TIMEOUT_MS = 30_000;
export const UPDATE_CHECK_HEADERS: Readonly<Record<string, string>>; // { Accept:'application/vnd.github+json', 'User-Agent':'starCheck', 'X-GitHub-Api-Version':'2022-11-28' }；绝不带 Authorization

export type UpdateTarget = 'windows' | 'macos' | 'android' | 'web';
export interface UpdateAsset { name: string; url: string; size: number } // url 必须是 https 且 host ∈ ['github.com','objects.githubusercontent.com','release-assets.githubusercontent.com']
export interface AppRelease {
  version: string;            // normalizeTag 后（不含 v 前缀）
  tagName: string;            // 原始 tag_name
  title: string | null;       // name
  notes: string | null;       // body
  publishedAt: string | null; // published_at
  htmlUrl: string;            // html_url（必须通过 isAllowedExternalUrl）
  assets: UpdateAsset[];      // 非法/非 https 白名单主机的资产被过滤掉
}
export type UpdateCheckResult =
  | { state: 'available'; release: AppRelease; asset: UpdateAsset | null }
  | { state: 'up-to-date'; release: AppRelease }
  | { state: 'error'; error: AppError };
export interface UpdateFetchResponse { status: number; body: string; headers?: Record<string, string> }
export type UpdateFetcher = () => Promise<Result<UpdateFetchResponse>>;
export interface UpdateCheckOptions { target?: UpdateTarget; arch?: string; currentVersion?: string; fetchLatest?: UpdateFetcher }

export function parseAppRelease(payload: unknown): Result<AppRelease>;   // 非法 → INVALID_RESPONSE
export function pickUpdateAsset(release: AppRelease, target: UpdateTarget, arch?: string): UpdateAsset | null;
export function targetFromPlatform(platform: string): UpdateTarget;      // win32/windows→windows；darwin/macos→macos；android→android；其余→web
export function detectArchHint(userAgent?: string): string;               // arm64|aarch64|armv8 → 'arm64'，否则 'x64'
export function formatBytes(bytes: number): string;                       // 0/负/NaN → '0 B'；1024 进制，非 B 保留一位小数（92_000_000 → '87.7 MB'）
export function mapUpdateHttpError(status: number, headers?: Record<string, string>): AppError; // 404→NOT_FOUND；403/429 且（429 或 x-ratelimit-remaining==='0' 或存在 retry-after）→RATE_LIMITED，否则 403→FORBIDDEN；≥500→SERVER_ERROR；其余→UNKNOWN（message 含状态码）
export async function checkForAppUpdate(opts?: UpdateCheckOptions): Promise<UpdateCheckResult>;
export function resolveDownloadUrl(release: AppRelease, asset: UpdateAsset | null, preferAsset: boolean): string; // preferAsset 且 asset 为 https://github.com/... 直链 → asset.url，否则 release.htmlUrl
```

**`checkForAppUpdate` 规则**：

- 传输默认 `getPlatform().http({ url: RELEASES_LATEST_URL, method:'GET', headers:{...UPDATE_CHECK_HEADERS}, timeoutMs: UPDATE_CHECK_TIMEOUT_MS })`；`opts.fetchLatest` 仅测试注入。
- 传输层返回 `Err` → 原样映射为 `{ state:'error', error }`；fetcher 抛异常 → `NETWORK_ERROR`；`status !== 200` → `mapUpdateHttpError(status, headers)`；`JSON.parse` 失败 / `parseAppRelease` 失败 → `INVALID_RESPONSE`。
- `compareVersions(release.version, currentVersion)`（`currentVersion` 默认 `APP_VERSION`）：`> 0` → `available`（`asset = pickUpdateAsset(release, target, arch)`，可为 `null`，由 UI 回退 release 页）；`<= 0` → `up-to-date`；`null`（任一方不可解析）→ `INVALID_RESPONSE`，不误报有新版本。

**`pickUpdateAsset` 规则**：`windows` → 精确匹配 `starCheck-<version>-win-x64-setup.exe`（不区分大小写），找不到 → `null`；`macos` → 仅看 `.dmg`，`arch` 含 `arm64`/`aarch64` 优先找含 `arm64` 的，否则找含 `x64` 的，都没有则取第一个 `.dmg`，无 `.dmg` → `null`；`android` → 精确匹配 `starCheck-<version>-android.apk`；`web` → `null`。

---

### 6.12 `update-route.ts`（下载线路纯逻辑，v1.1.4 增量；零依赖）

```ts
// src/lib/update-route.ts —— 零依赖纯逻辑（不 import storage / platform），供 storage / UI / 测试共用
export type { UpdateRoute } from './types';                                     // 'auto' | 'direct' | 'proxy'（类型源在 types.ts，此处重导出）
export const UPDATE_ROUTE_OPTIONS: readonly UpdateRoute[];                      // ['auto','direct','proxy']
export const UPDATE_PROXY_PRESETS: readonly string[];                           // ['https://gh-proxy.com/','https://gh-proxy.org/']（已退役的旧镜像不内置）
export const DEFAULT_UPDATE_ROUTE: UpdateRoute;                                 // 'auto'
export const DEFAULT_UPDATE_PROXY: string;                                      // 'https://gh-proxy.com/'
export const UPDATE_PROXY_MAX_LENGTH = 256;
export const PROXY_FALLBACK_LABEL = 'proxy';

export function normalizeProxyPrefix(raw: unknown): string | null;
export function buildProxyDownloadUrl(githubUrl: string, prefix: string): string | null;
export function proxyHostLabel(prefix: string): string;                        // hostname（如 'gh-proxy.com'）；非法 → 'proxy'
```

**规则**：

- `normalizeProxyPrefix`：仅接受 https 前缀地址。trim 后长度 1..256；**必须匹配 `^https://[^/?#\s]`**（拒绝 `https:///path` 这类空 authority 写法）；可被 `new URL` 解析；`protocol === 'https:'`；无 username/password；无 search/hash；hostname 非空；无 `..` 路径段；返回 `origin + pathname` 并确保以 `/` 结尾（自动补尾部 `/`）。非法 → `null`。**`electron/main.cjs` 的 `normalizeProxyPrefix(raw)` 与本节同规则（CommonJS 实现）**。
- `buildProxyDownloadUrl(githubUrl, prefix)`：`githubUrl` 必须 `https://github.com/ASlien/starCheck/releases/download/…`（host 必须 `github.com`、无凭证、pathname 小写后以 `/aslien/starcheck/releases/download/` 开头且其后非空），`prefix` 经 `normalizeProxyPrefix` 合法 → 返回 `${normalizedPrefix}${githubUrl}`（不做 URL 重编码）；否则 `null`。
- 线路语义（主进程执行）：`auto` = 下载前对直连与各代理做 256 KiB Range 测速（6s 超时），按速度降序尝试并在失败时回退；**全部探测失败时退化为按候选顺序（直连优先）尝试完整下载**；`direct` = 仅 GitHub 直连；`proxy` = 仅 `${prefix}${url}`。`updateRoute`/`updateProxy` 存于 `AppSettings`（`sc.v1.settings`，不升 `schemaVersion`）。

---

### 6.13 `sync-route.ts`（同步线路纯逻辑，v1.1.5 增量；零依赖）

```ts
// src/lib/sync-route.ts —— 依赖 types / update-route（不 import storage / platform / hooks），供 storage / UI / github / 测试共用
export type { SyncRoute } from './types';                                        // 'direct' | 'proxy'（类型源在 types.ts，此处重导出）
export const SYNC_ROUTE_OPTIONS: readonly SyncRoute[];                           // ['direct','proxy']
export const DEFAULT_SYNC_ROUTE: SyncRoute;                                      // 'direct'
export const DEFAULT_SYNC_PROXY: string;                                         // 'https://gh-proxy.com/'（= DEFAULT_UPDATE_PROXY）
export const SYNC_PROXY_PRESETS: readonly string[];                              // ['https://gh-proxy.com/','https://gh-proxy.org/']（= UPDATE_PROXY_PRESETS，已实测支持 api.github.com 前缀代理）
export const PROXIED_API_HOST = 'api.github.com';                                // 仅此主机可被代理（github.com 的 OAuth 端点永不代理）
export const MAX_API_URL_LENGTH = 4096;

export function buildProxyApiUrl(apiUrl: string, prefix: string): string | null; // apiUrl 须 https、无凭证、hostname==='api.github.com'、pathname 非根、≤4096；prefix 经 normalizeProxyPrefix；否则 null；返回 `${normalizedPrefix}${apiUrl}`
export interface ApiRouteConfig { route: SyncRoute; proxy: string }
export function setApiRouteConfig(cfg: { route?: unknown; proxy?: unknown }): ApiRouteConfig; // 非法回退默认；controller 在 bootstrap 与 updateSettings 时调用
export function getApiRouteConfig(): ApiRouteConfig;                             // 副本
export function activeSyncProxyPrefix(url?: string): string | null;              // 仅 route==='proxy' 且 url（若传）指向 api.github.com 时返回归一化前缀，否则 null
export function resetApiRouteConfig(): void;                                     // 仅测试用：恢复直连
```

**规则**：

- `github.ts` 的 `ghGet` 每次请求调用 `activeSyncProxyPrefix(url)`：非 null 时在 `getPlatform().http({…})` 里携带 `proxyPrefix`；`HttpRequestInit.proxyPrefix?: string | null` 仅 Electron 适配层透传给主进程（`StarcheckHttpRequest.proxyPrefix`，preload 仅透传非空字符串），web / Capacitor 忽略该字段（始终直连）。OAuth 设备码 / 换取 Token（`github.com`）与更新检查（`update.ts`）不经过 `ghGet`，永不走同步线路。
- 主进程 `starcheck:http`：`proxyPrefix` 非空且目标 host 为 `api.github.com` 时，先 `normalizeProxyPrefix` 判前缀合法性（非法 → `VALIDATION_ERROR`，不发起请求），再由 `buildProxyApiUrl`（与本节同规则，CommonJS 实现）拼接；前缀合法但该请求不适用代理（如地址过长 / 根路径）→ 记日志 `[starCheck][main] api proxy skipped: inapplicable target` 并直连。目标为 `github.com` 时忽略 `proxyPrefix` 直连。代理尝试预算 = `min(timeoutMs, max(500, min(floor(timeoutMs*0.6), timeoutMs-500)))`（极小 `timeoutMs` 下夹紧到不超过 `timeoutMs`）；代理返回 2xx/3xx，或 4xx/5xx 且带 `x-github-request-id` → 原样返回；代理传输失败 / 超时 / 响应体过大 / 无 `x-github-request-id` 的 4xx/5xx → 自动回退直连（预算 = `min(timeoutMs, max(deadline - now, 500))`）；取消（`http-abort`）→ `CANCELLED` 且不回退；回退仅写主进程日志 `[starCheck][main] api proxy fallback: <reason>`（不记录请求头/Token）。
- `syncRoute`/`syncProxy` 存于 `AppSettings`（`sc.v1.settings`，不升 `schemaVersion`）；设置 →「同步」仅在 `capabilities.electron === true` 时渲染「同步线路」块，默认 `direct`，选 `proxy` 时始终显示「Token 会经过该代理服务器」警告（testid `sync-proxy-warn`）。

---

## 7. 原生壳契约

### 7.1 Electron（Windows / macOS）

**安全基线（`electron/main.ts`）**：`contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`、`webSecurity: true`；`app.requestSingleInstanceLock()`（第二实例聚焦已有窗口）；`webContents.setWindowOpenHandler(() => ({ action: 'deny' }))`；`will-navigate` 阻止所有非 `file://` 的当前页导航（dev server `http://localhost:*` 除外）；`session.defaultSession.setPermissionRequestHandler((_wc, _p, cb) => cb(false))`；不注册任何自定义协议。窗口：`width 1320, height 860, minWidth 960, minHeight 640, backgroundColor '#070B14', show: false`（`ready-to-show` 后 show）；`autoHideMenuBar: true`；title `starCheck`；生产加载 `dist/index.html`，dev 加载 `process.env.VITE_DEV_SERVER_URL`。

**生产 CSP**（`index.html` `<meta http-equiv="Content-Security-Policy">`，Electron 生产与 web 共用一个可接受的值；dev 模式由 vite 插件/条件放宽 `ws:`、`http://localhost:*`）：

```
default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://avatars.githubusercontent.com; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-src 'none'
```

（Electron 走 IPC HTTP，无需 `connect-src` 到 api.github.com；web 预览模式若需直连，后端可在 web 构建下把 `https://api.github.com https://github.com` 加入 `connect-src`。）

**Preload（`electron/preload.ts`）** 通过 `contextBridge.exposeInMainWorld('starcheck', bridge)` 暴露，类型由后端在 `src/lib/global.d.ts` 声明（前端不直接使用）：

```ts
export interface StarcheckHttpRequest { requestId: string; url: string; method: 'GET' | 'POST'; headers?: Record<string, string>; body?: string | null; timeoutMs?: number; proxyPrefix?: string | null } // v1.1.5：proxyPrefix 仅透传非空字符串
export type StarcheckResult<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string; status?: number | null; retryAfterAt?: string | null } };
export interface StarcheckBridge {
  isElectron: true;
  appInfo(): Promise<{ version: string; platform: string }>;
  openExternal(url: string): Promise<StarcheckResult<null>>;
  http(req: StarcheckHttpRequest): Promise<StarcheckResult<{ status: number; headers: Record<string, string>; body: string }>>;
  httpAbort(requestId: string): void;
  secureGet(key: string): Promise<StarcheckResult<string | null>>;
  secureSet(key: string, value: string): Promise<StarcheckResult<null>>;
  secureRemove(key: string): Promise<StarcheckResult<null>>;
  // v1.4 增量：4 条受控通道，参数严格白名单；绝不接收 path/args/命令/图标路径/菜单文案
  trayGet(): Promise<StarcheckResult<{ available: boolean; enabled: boolean }>>;
  traySet(payload: { enabled: boolean; locale?: 'zh-CN' | 'en-US' }): Promise<StarcheckResult<{ enabled: boolean }>>;
  autoLaunchGet(): Promise<StarcheckResult<{ openAtLogin: boolean }>>;
  autoLaunchSet(payload: { openAtLogin: boolean }): Promise<StarcheckResult<{ openAtLogin: boolean }>>;
  // v1.5 增量：在线自动更新（仅 Windows NSIS 安装版可下载/安装；零参数通道不接受任何路径）
  updateCapability(): Promise<StarcheckResult<StarcheckUpdateCapability>>;
  updateDownload(payload: StarcheckUpdateDownloadPayload): Promise<StarcheckResult<{ fileName: string; bytes: number }>>;
  updateInstall(): Promise<StarcheckResult<null>>;
  updateCancel(): Promise<StarcheckResult<null>>;
  onUpdateProgress(callback: (progress: StarcheckUpdateProgress) => void): () => void;
}
export interface StarcheckUpdateCapability { canAutoUpdate: boolean; portable: boolean; platform: string; version: string }
export interface StarcheckUpdateProgress { phase: 'downloading' | 'downloaded' | 'error' | 'cancelled'; received: number; total: number; route?: string; error?: string }
export interface StarcheckUpdateDownloadPayload { url: string; fileName: string; size: number; route: UpdateRoute; proxy: string }
declare global { interface Window { starcheck?: StarcheckBridge } }
```

**IPC 通道表**（`ipcMain.handle` / `ipcMain.on`；channel 名固定）：

| 通道 | 方向/类型 | 入参 | 出参/行为 |
| --- | --- | --- | --- |
| `starcheck:app-info` | invoke | — | `{ version: app.getVersion(), platform: process.platform }` |
| `starcheck:open-external` | invoke | `url: string` | 主进程按 §6.1 白名单校验（https + `EXTERNAL_HOST_ALLOWLIST`），通过 → `shell.openExternal(url)` → `{ok:true,data:null}`；否则 `{ok:false,error:{code:'UNSAFE_URL', message:…}}`（错误码语义与 `errors.ts` 同名） |
| `starcheck:http` | invoke | `StarcheckHttpRequest`（v1.1.5 增可选 `proxyPrefix?: string`） | 主进程校验 `url` 为 https 且 host ∈ `API_HOST_ALLOWLIST`；用 Node/Electron `fetch(url, { method, headers, body, signal })` + `AbortController`（`timeoutMs` 默认 30000）与 `requestId` 取消表；返回 `{ status, headers: 全小写键 map, body: 文本 }`；异常映射 `NETWORK_ERROR`（fetch reject 且非 abort 非超时）/`TIMEOUT`/`CANCELLED` → `{ok:false,error}`。**v1.1.5 同步加速代理**：`proxyPrefix` 非空且 `url` host 为 `api.github.com` 时，先 `normalizeProxyPrefix` 判前缀合法性（前缀非法 → `VALIDATION_ERROR`，不发起请求），再由 `buildProxyApiUrl` 拼接 `${normalizedPrefix}${url}`（前缀合法但该请求不适用代理，如地址过长 / 根路径 → 记日志 `api proxy skipped` 并直连）；代理尝试预算为 `timeoutMs` 的 60%（至少留 500ms，且夹紧到不超过 `timeoutMs`），2xx/3xx 或带 `x-github-request-id` 的 4xx/5xx 原样返回，其余代理失败（传输错误/超时/响应体过大/代理自身错误页）自动回退直连并消耗剩余预算（同样夹紧到不超过 `timeoutMs`）；`http-abort` 取消整个请求（不回退）；`url` host 为 `github.com` 时忽略 `proxyPrefix` 直连 |
| `starcheck:http-abort` | send（`ipcRenderer.send`） | `requestId: string` | 触发该请求的 AbortController.abort() |
| `starcheck:secure-get` | invoke | `key: string` | 读 `userData/secure-store.json` 中该 key（base64 → `safeStorage.decryptString`）返回字符串；无 → `null`；解密失败 → `null`（视作无会话） |
| `starcheck:secure-set` | invoke | `key, value` | 若 `safeStorage.isEncryptionAvailable()` → `safeStorage.encryptString(value).toString('base64')` 存文件（`fs.writeFile` + `mode 0o600`，原子写临时文件后 rename）；否则返回 `{ok:false,error:{code:'PLATFORM_ERROR'}}`（**不落明文**） |
| `starcheck:secure-remove` | invoke | `key` | 从文件删除该键并写回 |
| `starcheck:tray-get`（v1.4） | invoke | —（零参数） | `{ok:true, data:{available:boolean, enabled:boolean}}`；`available` 表示托盘图标可解析、`enabled` 表示托盘已创建 |
| `starcheck:tray-set`（v1.4） | invoke | 严格 `{enabled:boolean, locale?:'zh-CN'\|'en-US'}` | 启用时图标首选 `nativeImage.createFromPath(process.execPath)`，empty 回退 `build/icon.ico`，再失败降级 `{ok:true,data:{enabled:false}}`；禁用时销毁托盘。菜单固定双语文案「恢复/Restore」「退出/Quit」，tooltip 固定 `'starCheck'`；`close` 在 `exitBehavior==='tray' && tray && !isQuitting` 时 `preventDefault()+hide()`；`before-quit` 置 `isQuitting=true`，`will-quit` 销毁托盘；`second-instance`/macOS `activate` 复用 `restoreWindow()`。任何额外字段/路径/菜单文案/命令 → `VALIDATION_ERROR` |
| `starcheck:autolaunch-get`（v1.4） | invoke | —（零参数） | `{ok:true, data:{openAtLogin:boolean}}`，来自 `app.getLoginItemSettings().openAtLogin`（OS 真实状态） |
| `starcheck:autolaunch-set`（v1.4） | invoke | 严格 `{openAtLogin:boolean}` | `app.setLoginItemSettings({openAtLogin, path:process.execPath})`（path 恒取主进程 exe，绝不来自 renderer），返回写入后 `app.getLoginItemSettings().openAtLogin` 真实值；读回不符（含空格便携版路径限制/系统策略）→ `{ok:false,error:{code:'PLATFORM_ERROR'}}`；额外字段 → `VALIDATION_ERROR` |
| `starcheck:update-capability`（v1.5） | invoke | —（零参数） | `{ok:true, data:{canAutoUpdate, portable, platform, version}}`；`portable = !!(PORTABLE_EXECUTABLE_DIR \|\| PORTABLE_EXECUTABLE_FILE)`；`canAutoUpdate = app.isPackaged === true && process.platform === 'win32' && !portable`；`version = app.getVersion()` |
| `starcheck:update-download`（v1.5；v1.1.4 扩为 5 字段） | invoke | 严格 `{url:string, fileName:string, size:number, route:UpdateRoute, proxy:string}`（`isStrictObject`，额外/缺失字段 → `VALIDATION_ERROR`） | `url` 经 `parseAllowedUrl(url, UPDATE_HOST_ALLOWLIST)`（https、无凭证、端口 443、host ∈ `['github.com','objects.githubusercontent.com','release-assets.githubusercontent.com']`，否则 `UNSAFE_URL`），**且 `url.pathname` 小写后必须以 `/aslien/starcheck/releases/download/` 开头且前缀后非空（`UPDATE_PATH_PREFIX`），否则 `UNSAFE_URL`**；`fileName` 必须匹配 `/^[A-Za-z0-9][A-Za-z0-9._-]*\.exe$/i` 且长度 ≤128、不含 `/`、`\`、`..`（否则 `VALIDATION_ERROR`）；`size` 有限正数且 ≤ 300MB（否则 `VALIDATION_ERROR`）；**`route` 必须 ∈ `['auto','direct','proxy']`、`proxy` 必须为长度 ≤256 的字符串（否则 `VALIDATION_ERROR`）；`route !== 'direct'` 时 `proxy` 须经 `normalizeProxyPrefix` 合法（否则 `VALIDATION_ERROR`「加速代理地址无效」）**；`!canAutoUpdate` → `PLATFORM_ERROR`；已有下载进行中 → `PLATFORM_ERROR`。**线路（v1.1.4）**：`buildRouteCandidates(originalUrl, route, proxy)` → `direct` = `[GitHub 直连]`；`proxy` = `[${normalizedProxy}${url}]`；`auto` = `[直连, 配置代理, …内置预设 UPDATE_PROXY_PRESETS=['https://gh-proxy.com/','https://gh-proxy.org/']]`（按 URL 去重）；`auto` 先并行探测（`GET` + `Range: bytes=0-262143`、每条独立 `AbortController` + 6000ms 超时、仅 `res.ok && status ∈ {200,206}` 有效、读满 256KiB 或流结束即停并 `reader.cancel()`、`speed = bytes / max(elapsedMs,1)`），按速度降序尝试完整下载，候选失败即清理 `.part` 并回退下一条；**全部探测失败 → 退化为按候选顺序（直连优先）尝试完整下载，全部完整下载失败才 `NETWORK_ERROR`**；探测阶段用户取消 → `CANCELLED`。`net.fetch(candidate.url, { method:'GET', signal, redirect:'follow' })` 流式写入 `path.join(app.getPath('temp'),'starCheck-update', fileName + '.part')`，逐块累计字节数（超 300MB / `content-length` 超限 → 中止并清理），**响应带 `content-length`（有限且 >0）时校验 `received === declared`，不一致按下载失败处理（删除 `.part`、不 rename、不写 `downloadedUpdate`、返回 `NETWORK_ERROR`）**，完成后 `rename` 为 `fileName`；全程以约 200ms 节流 `webContents.send('starcheck:update-progress', { phase, received, total, route, error? })`（`phase ∈ downloading/downloaded/error/cancelled`；`route` 为当前线路标签 `'GitHub'` 或代理 hostname）；成功 → `{ok:true, data:{ fileName, bytes }}`（**不返回绝对路径**）；失败/取消 → 删除 `.part`，`{ok:false, error:{code:'NETWORK_ERROR'\|'CANCELLED', message}}`；同一时间仅一个下载任务 |
| `starcheck:update-install`（v1.5） | invoke | —（零参数，不接受任何路径/参数） | 校验 `downloadedUpdate` 存在且 `path.dirname(filePath) === path.join(app.getPath('temp'),'starCheck-update')`、`path.basename(filePath) === fileName`、文件名合法、`stat` 为普通文件且 size > 0（否则 `PLATFORM_ERROR`/`VALIDATION_ERROR`）；**校验通过后立即 `downloadedUpdate = null`（用后即清：重复调用返回 `PLATFORM_ERROR`「尚未下载更新包」，`spawn` 只被调用一次；启动失败也保持清空，用户重新下载即可）**；`spawn(filePath, ['/S'], { detached:true, stdio:'ignore' })`（**绝不使用 `shell`**、无字符串拼接命令）静默启动 NSIS 安装包，并 **await 子进程 `spawn`/`error` 事件确认真实启动（真实 ChildProcess 成功时同步即有 `pid`，无 `pid` 时等待事件；不加超时兜底按成功）**：启动失败 → `{ok:false, error:{code:'PLATFORM_ERROR'}}` 且**不置 `isQuitting`、不 `unref`、不 `app.quit()`**；启动成功 → `unref()`、`isQuitting = true`、`setTimeout(() => app.quit(), 150)` 走「真正退出」路径（不被关闭提示/托盘拦截）→ `{ok:true, data:null}` |
| `starcheck:update-cancel`（v1.5） | invoke | —（零参数） | 中止进行中的下载（`AbortController.abort()`）并清理 `.part`；无进行中任务 → `{ok:true, data:null}` |
| `starcheck:update-progress`（v1.5；v1.1.4 增 `route`） | send（主进程 → 渲染进程） | `{phase, received, total, route?, error?}` | 仅由 `update-download` 主动推送；`route` 为当前线路标签（`'GitHub'` / 代理 hostname）；preload `onUpdateProgress(cb)` 只透传白名单字段（`route` 仅透传 1..64 字符字符串，非法则省略）并返回取消订阅函数 |

主进程实现约束：仅注册上表通道；新增 4 条通道必须严格字段白名单，参数非法一律 `VALIDATION_ERROR`，系统异常一律 `PLATFORM_ERROR`，`path` 永远取 `process.execPath`；`key` 必须以 `sc.v1.` 开头否则拒绝；`http` 的 `requestId` 由渲染进程生成（`crypto.randomUUID()`）。**v1.5 更新通道补充约束**：`update-install`/`update-cancel`/`update-capability` 为零参数通道，preload 侧 `invoke()` 不传任何参数；`update-download` 在 preload 侧先做 `hasOnlyKeys(payload, ['url','fileName','size','route','proxy'])` 与类型校验，主进程再次校验（不信任渲染进程）；下载/安装全程无 `shell: true`、无命令字符串拼接、无 `exec*`；已下载文件路径仅保存在主进程内存（`downloadedUpdate`），渲染进程无法指定安装路径；`update-install` 读取校验后即清空 `downloadedUpdate`，并等待 `spawn`/`error` 事件确认真正启动后才置 `isQuitting` 并退出（启动失败返回 `PLATFORM_ERROR` 且不退出）；`update-download` 仅放行 `github.com/ASlien/starCheck/releases/download/` 路径并校验 `content-length` 与实际字节数一致。**v1.1.4 下载线路补充约束**：代理 URL 只能由「经 `normalizeProxyPrefix` 校验的 https 前缀 + 已校验的原始 GitHub 下载 URL」拼接（`buildProxyDownloadUrl` 拒绝非 github.com 主机与非 starCheck 路径），**不接受渲染进程传入任意目标地址**；`normalizeProxyPrefix` 规则（TS 与 main.cjs 同规则）：trim 后长度 1..256、须匹配 `^https://[^/?#\s]`（拒绝 `https:///path` 空 authority）、`protocol === 'https:'`、无 username/password、无 search/hash、hostname 非空、无 `..` 路径段，返回 `origin + pathname` 且以 `/` 结尾，非法 → null；内置预设仅 `['https://gh-proxy.com/','https://gh-proxy.org/']`（已退役的旧镜像不内置）；探测与下载均带 `AbortSignal` 与超时（探测 6000ms）；探测失败路径会 `res.body.cancel()` 释放连接，用户取消（`update-cancel`）在探测阶段同样返回 `CANCELLED` 且不发起完整下载；更新检查（`api.github.com` JSON）始终直连、不走代理。`update-install` 复用 `isQuitting` 标志直接退出，不经过 `close` 事件提示或托盘隐藏。`platform.ts` 的 electron 实现对 `bridge.*` 的 `ok:false` 结果转换为 `AppError`（code 字符串映射到 `AppErrorCode`，未知码 → `PLATFORM_ERROR`）。Electron `onResume` = window `focus`；`onBackButton` = no-op；`copyText` = `navigator.clipboard.writeText`（失败 → `PLATFORM_ERROR`）。`getSecureStorageKind()` 返回 `'electron-safeStorage'`。

> **v1.4 D5 + D9（P1）最终根治与 P3 实测限制**：便携版 portable(NSIS) 包装器默认解包到构建期固定的 `%TEMP%\<archive-root>`，第一实例运行时文件被映射锁定，第二实例包装器卡在 `extractUsing7za` 静默重试，故 `second-instance` 不触发。曾使用主进程 `startPortableLaunchWatcher()`（250ms 扫描 `%TEMP%\ns*.tmp`，凭 `app-64.7z` 标记提前 `restoreWindow()`；不新增 IPC、不改 userData/安全基线），但第 2 轮 QA 实测发现 D9（P1）：在第二次包装器尚未拉起 Electron 前提前恢复窗口，用户切「退出程序」关闭首实例释放单实例锁后，迟到的第二 Electron 在 2.085s / 5–10s 内作为新实例复活；第 3 轮 QA 干净环境确认 `unpackDirName:false` 根治本身生效（标准 `second-instance` 恢复 496ms，`secondInstance=2`），观察器提前恢复正是 D9 复活竞态与 D10 误判根因。临时 `useZip: true` 虽根治但体积 85,570,461 B → 122,901,693 B（+43.63%）已回退。**最终方案**：`build.portable.unpackDirName: false` + `scripts/patch-electron-builder-unpack-dir.mjs` 幂等修补 electron-builder 26.18.0 `NsisTarget.js:353`（`!unpackDirName` 缺陷）+ `scripts.postinstall`，每次启动解包到唯一 `$PLUGINSDIR\app`，`DEBUG=electron-builder` 实测 makensis 无 `-DUNPACK_DIR_NAME`，标准 `second-instance` 恢复且退出不复活，payload 仍 7z、体积约 85.5 MB（较 useZip 小约 30.4%）；**`startPortableLaunchWatcher()` 已移除**，恢复完全由标准 `second-instance` 承担，`STARCHECK_DEBUG` 诊断日志保留；第 4 轮干净环境复验（S5×2 + 退出不复活 5s/10s 双路径）待最终确认。其余限制见 PRD §8.1：D6 Windows 通知区溢出与强杀后 Explorer 刷新延迟；D7 便携版临时目录清理导致自启失效；D8 含空格路径写 HKCU Run 未加引号（以 OS 读回值为真相）。

**electron-builder**（后端配置于 `package.json` 的 `build` 字段或 `electron-builder.yml`）：`appId: io.github.aslien.starcheck`、`productName: starCheck`、`files: [dist/**, electron-dist/**, package.json]`、`win.target: [nsis, portable]`、`mac.target: [dmg, zip]`（可选 `"mac": {"identity": null}` 跳过签名）、`artifactName: starCheck-${version}-${os}-${arch}.${ext}`。脚本：`npm run dev`（vite）、`npm run dev:electron`（并发 vite + electron 指向 dev server，或先 build 再 electron .）、`npm run build`（`tsc -b && vite build`）、`npm run build:electron`（编译 electron/ 且打包）、`npm run build:android`（`vite build` + `npx cap sync android` + `cd android && gradlew assembleDebug`）。

### 7.2 构建期环境变量

- `VITE_GITHUB_CLIENT_ID`：可选，构建注入默认 OAuth Client ID（`.env.example` 注明）。`src/lib/platform.ts` 导出 `ENV_CLIENT_ID`。
- `APP_VERSION`：构建期 define 或直接 `import pkg from '../../package.json'`（resolveJsonModule）皆可；在 `platform.ts` 定义并导出为 `APP_VERSION`，由 `format.ts`（§6.7）与 `@/hooks`（§8）re-export，保持单一事实源。

### 7.3 Capacitor（Android）

- `capacitor.config.ts`：`appId: 'io.github.aslien.starcheck'`、`appName: 'starCheck'`、`webDir: 'dist'`、`server: { androidScheme: 'https' }`、`plugins: { CapacitorHttp: { enabled: true } }`。
- `platform.ts` 的 capacitor 实现：
  - `http` → `CapacitorHttp.request({ url, method, headers, data: body ?? undefined, ... })`（`@capacitor/core` 内置 `CapacitorHttp`，原生层请求，无 CORS）；返回 `{ status: res.status, headers: 全小写 map（res.headers 值可能非字符串，统一 String(v)）, body: typeof res.data === 'string' ? res.data : JSON.stringify(res.data ?? '') }`；reject → `NETWORK_ERROR`；结合 `AbortSignal` 在 abort 时尽力忽略（不能真正中断则丢弃结果并返回 `CANCELLED`）；`timeoutMs` 以 `Promise.race` 实现。
  - `openExternal` → `Browser.open({ url })`（`@capacitor/browser`）失败时回退 `window.open(url, '_system', 'noopener')`；白名单校验同 §6.1。
  - `getPlainStorage()` / `getSecureStorage()` → `@capacitor/preferences`（`Preferences.get/set/remove`）。安全存储前缀：`secure:`（即实际 key 为 `secure:sc.v1.session`）；`getSecureStorageKind()` 返回 `'capacitor-preferences'`。**已知限制**：Preferences 为应用私有目录存储、非系统级加密，需在 README 标注；不得因此降级为明文 `localStorage`。
  - `onResume` → `App.addListener('appStateChange', ({ isActive }) => { if (isActive) cb(); })`；`onOnline` / `isOnline` 同 web 事件（`window.addEventListener('online')` / `navigator.onLine`）；`onBackButton` → 压入内部观察回调列表（可多个；只观察，不消费事件）；`copyText` → `navigator.clipboard.writeText`（失败回退 `document.execCommand('copy')` 可选，失败 `PLATFORM_ERROR`）；`appVersion` → `App.getInfo()` 的 `version`（失败 `'0.0.0'`）。
- **返回键统一处理（v1.2）**：仅 Capacitor Android 且 `platform` 初始化时注册**唯一一次** `App.addListener('backButton', handler)`：
  ```
  handler:/n    依次调用 onBackButton(cb) 登记的观察回调（按登记顺序；单个回调抛错则吞掉并 console.warn，继续后续）
    const ev = new CustomEvent('starcheck:back', { cancelable: true });
    window.dispatchEvent(ev);
    if (!ev.defaultPrevented) { await App.exitApp(); }   // 无浮层消费 → 默认退出应用
    // defaultPrevented === true → 前端已关闭最顶层浮层，不退出
  ```
  Electron / web **不注册**该监听、**永不派发** `starcheck:back`。`platform` 只注册一次（模块级 guard，避免热更新/重复初始化叠加监听）。
- Android 清单/资源要求（后端执行）：`minSdk 26`+、`targetSdk` 取 Capacitor 默认；`android:allowBackup="false"`；`android:usesCleartextTraffic="false"`；主题深色状态栏（`windowLightStatusBar=false` 默认暗底）；`MainActivity` 继承 `BridgeActivity`；不新增任何危险权限（INTERNET 由 Capacitor 模板提供）。
- 前端需为 WebView 安全区留白：`--safe-top: env(safe-area-inset-top, 0px)` 等（前端在 `tokens.css` 定义并在顶栏/底部弹层/Toast 使用）。

### 7.4 web 预览（开发）

- `http` → `fetch(url, { method, headers, body, signal })`，同上映射；`AbortSignal.timeout` 或手动计时；`openExternal` → `window.open(url, '_blank', 'noopener,noreferrer')`（先白名单校验）；存储：`localStorage`（key 原样；安全存储等同明文，`getSecureStorageKind()` → `'web-localStorage'`）。README 注明：浏览器预览受 OAuth 端点 CORS 影响可能无法完成设备码登录，正式使用走 Electron/Android。

---

## 8. Hooks 与 React 集成（`src/hooks/index.ts` 统一出口）

```ts
// src/hooks/index.ts
export { AppStateProvider } from './AppStateProvider';
export { useAuth } from './useAuth';
export { useSync } from './useSync';
export { useRepoData } from './useRepoData';
export { useSettings } from './useSettings';
export { useAutoSync } from './useAutoSync';
export { openExternalUrl } from './openExternal';
export { copyText } from './clipboard';
export { APP_VERSION } from '@/lib/format';
export type { AuthStatus, AuthController, SyncController, RepoDataController, SettingsController } from './types';
// v1.4 增量：原生托盘 / 开机自启（实现见 ./native）
export { capabilities, getTrayState, setTrayEnabled, getAutoLaunch, setAutoLaunch } from './native';
export type { Capabilities } from './native'; // { electron: boolean; tray: boolean; autoLaunch: boolean; updater: boolean }
// v1.5 增量：在线检查更新 / 应用内自动更新（实现见 ./native 与 ./useUpdateCheck）
export { getUpdateCapability, downloadUpdate, installUpdate, cancelUpdateDownload, onUpdateProgress } from './native';
export { useUpdateCheck, runUpdateCheck, hydrateUpdateState, dismissUpdateBanner, subscribeUpdate, getUpdateSnapshot, __resetUpdateStoreForTests } from './useUpdateCheck';
export type { UpdatePhase, UpdateSnapshot } from './useUpdateCheck';
```

`openExternalUrl(url: string | null | undefined): Promise<boolean>` —— 全应用唯一外链出口（见 §8.5、§13）。
`copyText(text: string | null | undefined): Promise<boolean>` —— 全应用唯一的剪贴板写入口（复制授权码专用）。
`APP_VERSION: string` —— 版本号，经 `@/lib/format` re-export 自 `platform.ts`（前端推荐直接 `import { APP_VERSION } from '@/lib/format'`）。

### 8.1 `openExternalUrl` 与 `copyText` 契约

```ts
// 语义：url 为 null/undefined/'' → 立即返回 false，不发任何调用；
// 否则 await getPlatform().openExternal(url)；ok → true；err（UNSAFE_URL / PLATFORM_ERROR）→ false（不抛异常，不向外抛）。
export function openExternalUrl(url: string | null | undefined): Promise<boolean>;

// 语义：text 为 null/undefined/'' → 立即返回 false，不发任何调用；
// 否则 await getPlatform().copyText(text)；ok → true；err（PLATFORM_ERROR 等）→ false（不抛异常）。
// 典型调用：设备码面板「复制授权码」按钮；成功 Toast「授权码已复制」，失败 Toast「复制失败，请手动选择授权码复制」。
export function copyText(text: string | null | undefined): Promise<boolean>;
```

前端**禁止**直接访问 `navigator.clipboard`、`document.execCommand` 或 `@/lib/platform`，剪贴板操作一律走 `copyText`。

**Release 链接交互与文案（硬约定）**：Release 链接一律把 `row.releaseUrl`（仅 `releaseStatus === 'ok'` 时非空）传给 `openExternalUrl`，点击直达最新 Release 页面，**不设中间详情页、不设确认弹层**。动作文案统一为「下载」：桌面表格文本按钮 `下载 ↗`；移动/平板卡片底部整宽按钮 `下载 Release`；`aria-label="在系统浏览器中打开最新 Release 下载页"`；`row.releaseUrl === null` 时按钮禁用（无 Release 时文案「暂无 Release」）。

所有 hook 的 store 为**模块级单例**（实现建议：轻量外部 store + 订阅集合 + `useSyncExternalStore`；不引入第三方库）。同一 hook 被多个组件调用共享同一份状态。在 `AppStateProvider` 之外调用 hook 属编程错误（可抛错）。

### 8.2 类型与控制器

```ts
export type AuthStatus = 'bootstrapping' | 'signed_out' | 'device_pending' | 'pat_verifying' | 'signed_in' | 'offline_signed_in';

export interface AuthController {
  status: AuthStatus;
  session: AuthSession | null;
  profile: UserProfile | null;
  deviceCode: DeviceCode | null;          // 仅 device_pending 时非空
  deviceExpiresAt: IsoDateTime | null;    // 仅 device_pending 时非空（用于倒计时）
  authError: AppError | null;             // 最近一次登录/恢复失败；新操作开始时清空
  expiredNotice: boolean;                 // 会话过期导致的登出提示；登录成功后复位
  startDeviceFlow(): Promise<void>;       // signed_out → device_pending；失败 → authError + 回 signed_out
  cancelDeviceFlow(): void;               // device_pending → signed_out（不产生 authError）
  signInWithPat(pat: string): Promise<boolean>; // pat_verifying → signed_in / 回 signed_out + authError
  signOut(): Promise<void>;               // 确认后的退出：停止定时/取消同步/清数据 → signed_out，expiredNotice=false
  clearAuthError(): void;
  dismissExpiredNotice(): void;
  openVerificationPage(): Promise<void>;  // openExternal(deviceCode.verificationUri)
}

export interface SyncState {
  phase: SyncPhase;                 // 初始 'idle'
  mode: SyncMode | null;
  startedAt: IsoDateTime | null;
  finishedAt: IsoDateTime | null;
  total: number;                    // = 本次待抓仓库数（toFetch）
  completed: number;
  failed: number;
  currentRepo: string | null;       // 最近完成的仓库 fullName（或最近一次 progress 的 repoFullName）
  error: AppError | null;
  result: SyncResult | null;        // 最近一次 SyncResult
  lastSuccessAt: IsoDateTime | null; // = summary.lastSuccessAt
  lastAttemptAt: IsoDateTime | null;
  nextAutoSyncAt: IsoDateTime | null;
  rateLimitedUntil: IsoDateTime | null; // 限流恢复时刻；到点后自动清 null
}

export interface SyncController {
  state: SyncState;
  canSync: boolean;                                       // auth.status==='signed_in' && phase!=='syncing' && !(rateLimitedUntil>now)
  syncNow(mode?: SyncMode): Promise<SyncResult | null>;   // 默认 'full'；不可同步（未登录/离线/同步中/限流中）→ 返回 null 不发请求
  cancelSync(): void;                                     // 仅 syncing 有效
  clearSyncNotice(): void;                                // 清空 error 显示（state.phase 保持不变）
}

export interface RepoDataController {
  ready: boolean;                       // 首次从存储加载完成
  rows: RepoRow[];                      // buildRepoRows 结果（未过滤/未排序）
  summary: RepoSummary;                 // summarizeRows(rows)
  metaUpdatingRepoIds: number[];        // 正在写入的 repoId 列表
  dataError: AppError | null;
  reload(): Promise<void>;              // 重读 repos/releases/meta 并重建 rows
  setCategory(repoId: number, category: string): Promise<boolean>;
  resetCategory(repoId: number): Promise<boolean>;
  setBaseline(repoId: number, version: string): Promise<boolean>; // 空串等价 resetBaseline
  resetBaseline(repoId: number): Promise<boolean>;
  clearDataError(): void;
}

export interface SettingsController {
  settings: AppSettings;
  effectiveClientId: string;
  clientIdSource: 'settings' | 'env' | 'none';
  updateSettings(patch: Partial<Omit<AppSettings, 'schemaVersion'>>): Promise<void>; // 合并 → sanitize → 保存 → 应用副作用
  resetClientIdOverride(): Promise<void>;   // settings.clientId='' 并保存
}
```

### 8.3 `AppStateProvider` 行为（后端实现规范）

1. 仅挂载一次副作用（`useEffect(..., [])`，模块级 guard 防 React 18 StrictMode 双执行）：
   - 读 settings → 应用主题（`html[data-theme]`、`document.documentElement.style.colorScheme`、订阅 `matchMedia('(prefers-color-scheme: dark)')` 在 `theme==='system'` 时跟随）；设置 `html[data-platform]` = `platform.kind`。
   - `auth` 初始化：`restoreSession()`：`signed_in` → 状态 `signed_in`（并 `repoData.reload()`）；`expired` → `signed_out` + `expiredNotice=true` + 清空 repoData（rows 空）；`offline` → `offline_signed_in`（profile 可用时展示）+ `repoData.reload()`；`signed_out` → `signed_out`；在结果返回前保持 `bootstrapping`。
   - 读 `sync summary` 填充 `lastSuccessAt/lastAttemptAt`。
2. 登录成功（`startDeviceFlow`/`signInWithPat` 返回成功后）内部顺序：置 `signed_in` → `repoData.reload()`（此时为空）→ 清 sync 提示 → **自动 `syncNow('full')`**（不 await 阻塞 UI；失败结果照常进 state）。
3. `useSync` 订阅 `runSync` 的 `onEvent` 更新 `SyncState`；`sync:done` 后：更新 summary 字段；`repoData.reload()`；若 `result.error?.code === 'UNAUTHORIZED'` → 调 auth 的过期处理（清数据、`signed_out`、`expiredNotice=true`）；若 `result.phase === 'partial' || 'success'` → 更新 `lastSuccessAt`。
4. `syncNow` 预检顺序：`auth.status !== 'signed_in'` → 返回 `null`；`state.phase === 'syncing'` 或 `isSyncRunning()` → 返回 `null`；`!platform.isOnline()` → 若 `lastSuccessAt === null` 置 `phase='error'`、`error=appError('NETWORK_ERROR')`，否则仅置 `error=appError('NETWORK_ERROR')` 保留原 phase；返回 `null`，不发请求。`rateLimitedUntil` 晚于当前时刻 → 置 `error=appError(code, { retryAfterAt: rateLimitedUntil })`（code 沿用上次限流错误码，默认 `RATE_LIMITED`），返回 `null`，不发请求。
5. `signOut()`：若 syncing → `cancelSync()`；等待其结束（`await` 当前同步 Promise 的 finally）；`signOutAndClear()`；`repoData.reload()`；置 `signed_out`、`expiredNotice=false`、重置 SyncState（保留 summary null）。`useSync` 定时器停止。
6. `cancelDeviceFlow()`：abort 内部 AbortController；`startDeviceFlow` 返回后若 `status` 仍为该流程 → 回 `signed_out`。
7. `signInWithPat`：先校验未通过直接返回 `false` 并设 `authError`（`VALIDATION_ERROR`）；流程中 `status='pat_verifying'`；成功走第 2 步。
8. 主题/设置：`updateSettings(patch)`：`next = sanitizeSettings({...settings, ...patch})` → `saveSettings` → 更新 store → 应用主题/间隔（若 `syncIntervalMinutes` 或 `autoSync` 改变 → 重算 `nextAutoSyncAt`；若 `includePrerelease` 改变 → 仅记日志/提示，不强制同步；若新值下"自动同步到期"成立则交由 `useAutoSync` 触发）。若 `patch.clientId !== undefined` → `trim()` 后写入。
9. `RepoDataController` 的编辑方法：若 `metaUpdatingRepoIds` 含该 `repoId` → 直接返回 `false`（串行）；加入列表 → 调对应 `meta.ts` 函数 → 成功则 `reload()` 返回 `true`；失败设 `dataError` 返回 `false`；`finally` 移除。`setBaseline(repoId, '')` 调 `resetBaseline`。
10. 所有对外方法在失败时不得抛异常（返回 false/null 并写入 `authError`/`dataError`/`state.error`）。

### 8.4 `useAutoSync()`（在 `App.tsx` 内、Provider 下一个顶层组件调用一次；后端实现）

- 订阅 auth/settings/sync 状态；根据 §PRD 8.3 计算 `nextAutoSyncAt` 并写入 `SyncState.nextAutoSyncAt`。
- 条件满足（`signed_in`、`autoSync`、在线、非 syncing、`now >= due`、不与 `rateLimitedUntil` 冲突）→ 调 `syncNow('incremental')`。
- 订阅 `platform.onResume`、`platform.onOnline`：若满足条件立即触发增量同步；`offline_signed_in` 时先 `restoreSession()` 复验，成功则升为 `signed_in` 并 `repoData.reload()`。
- 定时器：单 `setTimeout` 每 30s 或到 `min(due, now+30s)` 重新评估；卸载时清理。无到期时 `nextAutoSyncAt = null`。
- 退避：`sync:done` 若 `phase==='partial'|'error'` 且 `error` 为限流 → `rateLimitedUntil = retryAfterAt`；`nextAutoSyncAt` 取 `max(lastSuccessAt + interval, now + max(5min, interval/4), rateLimitedUntil)`；`success` 后回到 `lastSuccessAt + interval`。

### 8.5 前端调用示例（对接骨架）

```tsx
// src/App.tsx（前端）
import { AppStateProvider, useAuth } from '@/hooks';
function Root() {
  const auth = useAuth();
  if (auth.status === 'bootstrapping') return <BootScreen />;
  if (auth.status === 'signed_out' || auth.status === 'device_pending' || auth.status === 'pat_verifying') return <LoginScreen />;
  return <ConsoleScreen />; // 内用 useSync()/useRepoData()/useSettings()，并调用 useAutoSync()（放在 ConsoleScreen 顶层一次）
}
export default function App() { return <AppStateProvider><Root /></AppStateProvider>; }
```

（`useAutoSync()` 必须在 `signed_in/offline_signed_in` 分支挂载的组件内调用一次；若前端选择在 `Root` 内无条件调用亦可，后端需保证在未登录时安全 no-op。）

### 8.6 Android 返回键：`starcheck:back` 事件（v1.2）

- **后端（`platform.ts`）**：Capacitor Android 在 `platform` 初始化时注册唯一一次 `App.addListener('backButton', handler)`（§7.3）；顺序固定：① 调用 `onBackButton` 观察回调；② `window.dispatchEvent(new CustomEvent('starcheck:back', { cancelable: true }))`；③ `ev.defaultPrevented === true` → 不退出，否则 `App.exitApp()`。Electron / web 永不派发该事件，`onBackButton` 为 no-op。
- **hooks**：`@/hooks` **不新增**任何返回键订阅 API（无需 `useBackButton`）。
- **前端**：在 `App` 顶层挂**一个** `window.addEventListener('starcheck:back', handler)`，内部维护浮层栈（按打开顺序：确认弹窗 > 底部弹层 / 编辑 Popover > 设置面板/抽屉；后打开者位于栈顶）。`handler(e: Event)`：
  - 浮层栈非空 → `e.preventDefault()` 并**只关闭栈顶**浮层（还原焦点/滚动锁），不退出应用；再次按返回键继续逐层关闭，直至栈空。
  - 浮层栈为空 → **不**调用 `preventDefault()`（事件交给 platform 的默认 `App.exitApp()`）。
- **不属于浮层**（不监听 / 不消费返回键）：Toast、Banner、分类/基线行内编辑输入框本身、列表滚动位置与普通页面内容。
- **测试**：可在 jsdom 下 `window.dispatchEvent(new Event('starcheck:back', { cancelable: true }))` 验证前端浮层栈关闭逻辑；Electron/web 下派发该事件属未定义行为（前端监听器仍按栈处理，但永不会由 platform 触发）。

### 8.7 在线更新：`useUpdateCheck()` 与更新状态 store（v1.5 增量）

```ts
// src/hooks/useUpdateCheck.ts（经 @/hooks 再导出）
export type UpdatePhase = 'idle' | 'checking' | 'up-to-date' | 'available' | 'error';
export interface UpdateSnapshot {
  phase: UpdatePhase;
  release: AppRelease | null;       // available / up-to-date 时非空
  asset: UpdateAsset | null;        // available 时为 pickUpdateAsset 结果（可为 null）
  error: AppError | null;           // error 时非空
  lastCheckAt: string | null;       // 最近一次成功检查（UTC ISO）；失败不覆盖
  dismissedVersion: string | null;  // 已关闭 Banner 的版本号
}
export const AUTO_CHECK_INITIAL_DELAY_MS = 2_500;
export const AUTO_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;   // 6h
export const AUTO_CHECK_MIN_GAP_MS = 24 * 60 * 60 * 1000;   // 启动时自动检查最小间隔 24h

export function useUpdateCheck(): void;                              // 挂在 App 层（登录页也生效，不依赖登录态）
export function getUpdateSnapshot(): UpdateSnapshot;                 // useSyncExternalStore 的 getSnapshot
export function subscribeUpdate(listener: () => void): () => void;   // 返回取消订阅
export function hydrateUpdateState(): Promise<void>;                 // 幂等读取 sc.v1.update 回填 lastCheckAt/dismissedVersion
export function runUpdateCheck(manual?: boolean): Promise<void>;     // manual 默认 true；复用进行中的 inflight
export function dismissUpdateBanner(): void;                         // 记录当前 release.version 为 dismissedVersion 并持久化
export function __resetUpdateStoreForTests(): void;                  // 仅测试用

// src/hooks/native.ts（fail-safe：非 Electron / 桥缺失 → {ok:false,error} 或 noop，永不抛）
export function getUpdateCapability(): Promise<Result<StarcheckUpdateCapability>>;
export function downloadUpdate(payload: StarcheckUpdateDownloadPayload): Promise<Result<{ fileName: string; bytes: number }>>; // v1.1.4：透传 route/proxy
export function installUpdate(): Promise<Result<null>>;
export function cancelUpdateDownload(): Promise<Result<null>>;
export function onUpdateProgress(callback: (progress: StarcheckUpdateProgress) => void): () => void;
```

- **调度（`useUpdateCheck`）**：订阅 `settings.autoCheckUpdates`；为 `true` 时挂载后延迟 2.5s 检查一次（仅当从未成功检查或距 `lastCheckAt` ≥ 24h，调用 `runUpdateCheck(false)` 静默检查），之后每 6h `runUpdateCheck(false)`；开关为 `false` 时不设定时器（已在进行的那次忽略）；卸载/开关切换清理定时器。
- **检查目标**：Electron → `getUpdateCapability()` 的 `platform` 经 `targetFromPlatform`；Capacitor → `'android'`；其余 → `'web'`；`arch` 取 `detectArchHint()`。
- **状态迁移**：`runUpdateCheck` 置 `phase='checking'` → `available` / `up-to-date`（写入 `lastCheckAt = new Date().toISOString()`，并持久化 `{ lastCheckAt, latestVersion: release.version, dismissedVersion }` 到 `sc.v1.update`）；`error`（不覆盖 `lastCheckAt`，不写持久化）。`available` 且 `manual === true` 时清空 `dismissedVersion`（手动检查不受 dismissed 影响）。
- **持久化**：仅 `sc.v1.update`（§9），设备级，不随退出登录清除；`clearAllData` 才删除。
- **前端约定**：`UpdateSection.tsx`（设置面板「启动与退出」之后、「关于」之前，全平台显示）与控制台 `ConsoleScreen` Banner（`phase==='available'` 且 `dismissedVersion !== release.version` 时显示「发现新版本 vX.Y.Z」+「查看」`ui.openSettings('update')` + 关闭 `dismissUpdateBanner`）共用同一 store；所有文案 key 见 `src/i18n/ui.ts` 的 `update.*`（zh-CN / en-US 双语齐全）。
- **应用内更新前提**：`capabilities.updater === true`（Electron 桥的 `updateCapability`/`updateDownload`/`updateInstall`/`updateCancel`/`onUpdateProgress` 五个方法全部存在）且 `capability.canAutoUpdate === true` 且 `asset !== null && asset.size > 0`（主进程 `update-download` 要求 `size` 为有限正数，资产缺 `size` 时解析为 0 → 一律降级为「前往下载页」并提示资产缺失）；下载/已下载/安装中状态保存在组件本地 state，关闭设置面板后不保留（已列入 README/PRD 已知限制）；`update-download` 的 URL 除 host 白名单外还要求 pathname 以 `/ASlien/starCheck/releases/download/` 开头（大小写不敏感），`content-length` 与实收字节数不一致按下载失败处理；`update-install` 用后即清 `downloadedUpdate`，等待 `spawn`/`error` 确认启动成功才退出，启动失败返回 `PLATFORM_ERROR`（UI 回到「重启并安装」并提示安装失败）。
- **同步线路 UI（v1.1.5）**：设置面板「同步」分区在同步间隔之后、同步信息列表之前渲染「同步线路」块，**仅当 `capabilities.electron === true` 时渲染**（其它平台不渲染且适配层忽略 `proxyPrefix`）。两选一分段控件（`role="radiogroup"` + 每项 `role="radio"`/`aria-checked`，testid `sync-route-direct` / `sync-route-proxy`），点击即 `settings.updateSettings({ syncRoute })` 并 `showToast`（`settings.syncRouteProxyToast` / `settings.syncRouteDirectToast`）；`syncRoute === 'proxy'` 时显示「同步加速代理」行：预设 `sync-proxy-gh-proxy-com` / `sync-proxy-gh-proxy-org` + `sync-proxy-custom`（当前保存值不在预设内即视为自定义），自定义时显示 `.input`（testid `sync-proxy-input`），**失焦或 Enter 才校验**：`normalizeProxyPrefix` 合法 → `updateSettings({ syncProxy: normalized })`，非法 → 显示 `update.proxyInvalid`（testid `sync-proxy-error`）且不保存；该行**始终**显示 Token 警告（testid `sync-proxy-warn`，`role="note"`，文案 `settings.syncProxyWarn`）；`syncRoute === 'direct'` 时隐藏代理设置但保留已保存值。`controller.bootstrap` 与 `updateSettings` 均调用 `setApiRouteConfig({ route, proxy })`，切换后立即对后续 `ghGet` 请求生效。
- **下载线路 UI（v1.1.4）**：设置面板「更新」分区在自动检查开关之后、立即检查按钮之前渲染「下载线路」块，**仅当 `capability?.canAutoUpdate === true` 时渲染**（非安装版/非 Electron 不渲染）。三选一分段控件（`role="radiogroup"` + 每项 `role="radio"`/`aria-checked`，testid `update-route-auto` / `update-route-direct` / `update-route-proxy`），点击即 `settings.updateSettings({ updateRoute })`。`route !== 'direct'` 时显示「加速代理」行：预设 `update-proxy-gh-proxy-com` / `update-proxy-gh-proxy-org` + `update-proxy-custom`（当前保存值不在预设内即视为自定义），自定义时显示 `.input`（testid `update-proxy-input`），**失焦或 Enter 才校验**：`normalizeProxyPrefix` 合法 → `updateSettings({ updateProxy: normalized })`，非法 → 显示 `update.proxyInvalid`（testid `update-proxy-error`）且不保存；`route === 'direct'` 时隐藏代理设置但保留已保存值。`downloadUpdate` 传 `route: settings.updateRoute`、`proxy: settings.updateProxy`；进度区在 `route` 已知时显示 `update.downloadVia`（testid `update-download-route`，进度事件带 `route` 时以事件为准，否则用已选线路的预期标签：`direct` → `'GitHub'`、`proxy` → `proxyHostLabel(updateProxy)`、`auto` → 测速结果到达前不显示）。

---

## 9. 持久化 Key 与数据形态

见 §6.2 常量。存储位置：

| 端 | 明文 KV | 安全 KV |
| --- | --- | --- |
| Electron | `window.localStorage`（`file://` 源） | `userData/secure-store.json`（键名即逻辑 key；值 `safeStorage.encryptString` 的 base64） |
| Capacitor Android | `@capacitor/preferences`，key = 逻辑 key | `@capacitor/preferences`，key = `secure:` + 逻辑 key（`sc.v1.session` → `secure:sc.v1.session`） |
| web | `localStorage` key = 逻辑 key | 同明文（文档标注不安全，仅开发预览） |

**迁移/清理规则**：仅存在 `sc.v1.*` 命名空间；`clearAccountData` 删除 `session/profile/repos/releases/meta/sync` 6 个键；`clearAllData` 另删 `settings` 与 `update`（v1.5）。`sc.v1.update`（v1.5）为设备级更新状态 `{ lastCheckAt, latestVersion, dismissedVersion }`，**不随退出登录清除**。发现 `sc.v1.settings.schemaVersion !== 1` → `sanitizeSettings` 回退默认并把原始字符串备份到 `sc.v1.settings.bak`。孤儿键处理：同步时 `releases/meta` 中键不在最新 starred 集合 → 删除。不做其他历史版本迁移。

---

## 10. 同步进度事件与结果（摘要）

- 事件序列（正常成功，有抓取任务）：`sync:start` → `sync:profile` → `sync:reconcile` → `sync:progress` × toFetch.length → `sync:done`。
- 无抓取任务（增量全跳过）：`start → profile → reconcile(toFetch:0, skipped:N) → done`。
- 限流致命：`… → sync:progress(若干) → sync:rate-limit → sync:done(phase:'partial', error:RATE_LIMITED|SECONDARY_RATE_LIMITED, persisted:true)`。
- 401（任意阶段）：`… → sync:done(phase:'error', error:UNAUTHORIZED, persisted:false)`。
- 取消：`… → sync:done(phase:'cancelled', error:CANCELLED, persisted:false)`。
- `/user/starred` 失败：`start → profile → done(phase:'error', error:<原错误>, persisted:false)`（无 reconcile/progress）。
- `SyncState` 维护：`sync:start` → phase 'syncing', 清零计数；`reconcile` → total=toFetch；`progress` → completed/failed/currentRepo；`sync:done` → phase/finishedAt/error/result。

---

## 11. UTC+8 与版本比较规则（精确可测）

**UTC+8**：所有展示时间均为 `Asia/Shanghai`，格式 `YYYY-MM-DD HH:mm`（24 小时制、补零、无秒、无时区后缀，界面标签/`aria-label`/`title` 注明"北京时间"）。不依赖运行环境时区。实现二选一：`Intl.DateTimeFormat(..., timeZone:'Asia/Shanghai')` 组装，或 `new Date(ms + 28800000)` 取 `getUTC*` 字段（中国自 1991 年起无夏令时，两者等价）。

必测样例：

| 输入（UTC ISO） | `formatBeijingTime` |
| --- | --- |
| `2026-12-24T00:15:00Z` | `2026-12-24 08:15` |
| `2026-12-24T16:30:00Z` | `2026-12-25 00:30` |
| `2026-12-31T16:00:00Z` | `2027-01-01 00:00` |
| `2024-02-29T23:59:59Z` | `2024-03-01 07:59` |
| `null` / `''` / `'not-a-date'` | `—` |

**版本比较**：实现见 §6.6；`normalizeTag` 样例：`' v1.2.0 '` → `'1.2.0'`；`'V2.0.0-rc.1+build.5'` → `'2.0.0-rc.1'`；`'release-1.0.0'` → `'1.0.0'`；`'release/1.0.0'` → `'1.0.0'`；`'ver1.0'` → `'ver1.0'`（不处理）；`'2024.05.01'` → `'2024.05.01'`；`'v'` → `'v'`。

`compareVersions` 样例：`('1.2.0','v1.2.0')=0`；`('1.10.0','1.9.9')=1`；`('1.2','1.2.0')=0`；`('2.0.0-beta.1','2.0.0')=-1`；`('2.0.0-beta.1','2.0.0-alpha.9')=1`；`('1.0.0-alpha','1.0.0-alpha.1')=-1`；`('1.0.0-alpha.beta','1.0.0-alpha.1')=1`（字符串段 > 数字段）；`('1.0.0-rc.1','1.0.0-rc.2')=-1`；`('1.0.0-1','1.0.0-alpha')=-1`；`('1.0.0+build1','1.0.0+build2')=0`；`('nightly-2024','v1.0.0')=null`；`('1.2.3.4','1.2.3')=null`。

`getBaselineStatus` 样例：`(null,false,'v1.0.0')='unset'`；`(null,true,'v1.0.0')='unset'`；`('v1.0.0',true,null)='incomparable'`；`('v1.0.0',false,'v1.0.0')='unset'`（未初始化优先于比较）；`('v1.0.0',true,'v1.0.0')='equal'`；`('1.0.0',true,'v1.1.0')='behind'`；`('v2.0.0',true,'v1.9.0')='ahead'`；`('nightly',true,'v1.0.0')='incomparable'`；`('nightly',true,'nightly')='equal'`。

---

## 12. 测试契约（`tests/**`，Vitest；后端负责；`npm run test` 必过）

必须覆盖（每个 `describe` 对应一个 lib 模块）：

1. `version.test.ts`：§11 全部样例 + `normalizeTag` 边界。
2. `format.test.ts`：§11 时间样例 + `formatCount(1280)='1,280'`、`formatCountdown(754)='12:34'`、`formatCountdown(-3)='00:00'`、`truncate('abcdef',4)='abc…'`（或 `'abc…'` 3 字符+省略号，按总长 ≤ max 实现）、`displayName` 回退、`formatLastSyncLabel`。
3. `classify.test.ts`：§6.5 规则表抽测：`{topics:['awesome','react'],language:'JavaScript',name:'x'}` → `学习与资源`；`{topics:['machine-learning'],language:'Python',name:'m'}` → `AI 与应用`（不得落入学习与资源）；`{topics:['react-native'],language:'TypeScript',name:'app'}` → `移动与跨端`；`{topics:['react','docker'],language:'TypeScript',name:'x'}` → `前端与 UI`（前端优先级高于后端）；`{topics:[],language:'Go',name:'gin'}` → `后端与云原生`；`{topics:['design-system'],language:null,name:'ui-kit'}` → `前端与 UI`；`{topics:[],language:null,name:'acme-tool'}` → `未分类`；name token 命中：`{topics:[],language:'Rust',name:'awesome-rust'}` → `学习与资源`（name 阶段先于 language）。`LANGUAGE_FALLBACK` 全表遍历断言 ∈ `CATEGORY_NAMES`。
4. `github.test.ts`（注入 `__setPlatformForTests` 的假适配器，队列式返回 HTTP 响应）：`mapHttpError` 全部分支（401、403+remaining=0+reset、429+retry-after、403、404、422、502、其他）；`fetchCurrentUser` 形状校验；`fetchAllStarred` 两页拼接、star+json 包装、直接 repo 形状、第 2 页 500 → 整体 Err、重复 repoId 去重、终止条件；`fetchLatestRelease`：关闭测试版 404→none、200→ok、403→Err；开启测试版：不依赖顺序（乱序数组按下标计算最新）、过滤 draft、全 draft→none、最新为正式版/测试版两例、空数组→none、`FULL_NAME_RE` 非法→VALIDATION_ERROR；`fetchDeviceCode` 200 与 `device_flow_disabled`/`incorrect_client_credentials`；`pollAccessToken` 表单编码响应与 JSON 响应、5 种状态。
5. `auth.test.ts`（假适配器 + `vi.useFakeTimers`）：`effectiveClientId` 三档；无 Client ID → `NO_CLIENT_ID` 不发请求；设备码成功流（onCode 被调、pending 若干次后 authorized → fetchCurrentUser → 写 session/profile）；`slow_down` 自适应间隔；`expired` → `AUTH_EXPIRED`；`denied` → `AUTH_DENIED`；轮询中 abort → `CANCELLED`；PAT 非法格式 → `VALIDATION_ERROR` 不发请求；PAT 401 → `UNAUTHORIZED`；不同账号登录先 `clearAccountData`；`restoreSession` 四分支（signed_in/expired(清数据)/offline(保留)/signed_out）。
6. `storage.test.ts`：`sanitizeSettings` 各种脏输入；损坏 JSON 读取回退；`clearAccountData` 保留 settings、删除其余 6 键；`saveSession(null)` 删除安全键。
7. `sync.test.ts`（假适配器 + 内存 KV；`now` 注入固定时钟）：首次全量（3 仓：1 有正式版、1 有 release 但 prerelease、1 无 release(404)）→ 基线初始化 2 个（含 prerelease 最新）、无 release 的 `baselineInitialized=false`；事件序列含 `reconcile/progress/done` 计数正确；**取消 Star**：第二次同步 starred 少 1 → removed=1、releases/meta 该键被删、其它保留；**增量跳过**：pushedAt 与 includePrerelease 未变 → 不发 releases 请求（fetched=0, skipped=N）；pushedAt 变化 → 只抓该仓；切换 includePrerelease → 全量重取；**手动基线不被覆盖**：meta 里 `baselineSource='manual', baselineInitialized=true, baselineVersion='v0.9.0'`，同步后 latest='v1.2.0' 仍保持 manual；**手动分类不被覆盖**，auto 分类被重算；`/user/starred` 500 → phase error、0 写入（存储快照全等）；401 出现在 releases 阶段 → phase error、0 写入、error.code UNAUTHORIZED；限流（403 remaining=0）在若干成功后 → phase partial、persisted true、错误 RATE_LIMITED、`sync:rate-limit` 一次；单仓 500 → 该仓 error 占位、最终 partial、已有 ok 数据不被覆盖；`SYNC_BUSY` 并发调用；`full` 模式全抓取；`success` 后 summary.lastSuccessAt=finishedAt。
8. `meta.test.ts`：四函数成功路径与校验失败（分类非法、基线非法字符、超长、空串等价重置、无 Release 重置→unset、repo 不存在→NOT_FOUND）。
9. `selectors.test.ts`：`buildRepoRows`（pending 占位、error 行 latest=null、changeType、updatedAtText、releaseUrl 仅在 ok）、`filterRows`（query 命中 description/topics/category、category 精确、changeType 过滤、空 query）、`sortRows`（updatedAt 空值永远最后、desc/asc、name、stars、稳定性）、`summarizeRows`。
10. 可选 UI 冒烟（jsdom + Testing Library）：`App` 在假适配器下渲染不崩溃（无必须）。
11. `update.test.ts`（v1.5）：`parseAppRelease` 合法/非法字段、`pickUpdateAsset` 四平台、`checkForAppUpdate` 的 available/up-to-date/404/403/429/5xx/非法 JSON/传输层错误（注入 `fetchLatest`，不发真实网络请求，并断言请求头不含 `Authorization`）；`tests/lib/storage.test.ts` 补 `autoCheckUpdates` 默认与 sanitize、`sc.v1.update` 读写与清理规则；`tests/electron/update.test.ts` 覆盖新通道注册、URL/文件名校验、无 shell 拼接、`update-install` 不接收路径；`tests/console/UpdateSection.test.tsx` 覆盖开关渲染/切换与下载安装流程。

---

## 13. 并行开发拼合检查清单

前端可先按本文档类型 + mock 数据独立实现全部 UI；拼合时逐项核对：

- [ ] `@/hooks` 导出与 §8.1–§8.2 完全同名同形（含 `openExternalUrl`、`copyText`）；`AppStateProvider` 无必需 props。
- [ ] `RepoRow` 字段与 PRD §6.2 七列 + 身份区所需字段全部可用（`owner/name/description/fullName/category/categorySource/baselineVersion/baselineStatus/latestRelease/updatedAtText/changeType/releaseUrl/releaseStatus/releaseErrorCode/archived/repoId`）。
- [ ] 外链唯一出口：前端所有外链（Release 链接、设置中的 Token 帮助/仓库链接、设备码授权页）统一调用 `@/hooks` 导出的 `openExternalUrl(url)`；不得自行 `window.open`/`<a target>` 外跳。实现语义：`url` 为空 → `false`；否则 `platform.openExternal(url)` 成功 → `true`，失败（`UNSAFE_URL`/`PLATFORM_ERROR`）→ `false`，由前端按返回值弹 Toast「链接不在允许的外部域名白名单内，已阻止打开」。设备码授权页由 `auth.openVerificationPage()` 打开（内部亦走 `platform.openExternal`）。
- [ ] Release 链接文案与行为：桌面表格文本按钮「下载 ↗」、移动/平板卡片整宽按钮「下载 Release」，点击即 `openExternalUrl(row.releaseUrl)` 直达最新 Release 页面，无中间详情页/确认弹层；`releaseUrl === null` 时按钮禁用。
- [ ] 剪贴板唯一出口：设备码面板「复制授权码」调用 `@/hooks` 的 `copyText(deviceCode.userCode)`（`@/hooks` 额外导出 `openExternalUrl`、`copyText`）；前端不直接触碰 `navigator.clipboard`/`document.execCommand`/`platform`；返回 `false` 时 Toast「复制失败，请手动选择授权码复制」，成功 Toast「授权码已复制」。
- [ ] 版本号单一事实源（v1.2）：`APP_VERSION` 定义于 `platform.ts`，由 `@/lib/format` re-export、`@/hooks` 亦可 re-export；前端从 `@/lib/format`（或 `@/hooks`）导入，**不得**直接 import `@/lib/platform`，也不自行读取 `package.json`/`import.meta.env`。
- [ ] Android 返回键（v1.2）：前端在 `App` 顶层监听 `window` 的 `'starcheck:back'`，浮层栈非空时 `preventDefault()` 且只关闭栈顶，栈空时不阻止（platform → `App.exitApp()`）；`@/hooks` 无新增返回键 API；Electron / web 永不派发该事件。
- [ ] 原生托盘/开机自启（v1.4）：前端仅通过 `@/hooks` 导出的 `capabilities`、`getTrayState()`、`setTrayEnabled(enabled, locale?)`、`getAutoLaunch()`、`setAutoLaunch(openAtLogin)` 访问能力，不得直接触碰 `window.starcheck`；非 Electron 平台 `capabilities.electron=false` 且包装函数返回 `{ok:false,error}` 永不抛；`autoLaunch` 设置镜像以 OS 真实状态为准，读取失败不静默改系统状态。
- [ ] 在线更新（v1.5）：前端仅通过 `@/hooks` 导出的 `getUpdateCapability()`、`downloadUpdate(payload)`、`installUpdate()`、`cancelUpdateDownload()`、`onUpdateProgress(cb)`、`useUpdateCheck()`、`runUpdateCheck(manual?)`、`hydrateUpdateState()`、`dismissUpdateBanner()`、`subscribeUpdate`、`getUpdateSnapshot` 访问更新能力，不得直接触碰 `window.starcheck`；检查逻辑只用 `src/lib/update.ts` 的纯函数（不自行 fetch/不自行比较版本）；更新状态键 `sc.v1.update` 不随退出登录清除；自动检查受 `settings.autoCheckUpdates`（默认 `true`，旧数据缺失回退 `true`）控制；`canAutoUpdate=false`（便携版/macOS/Android/Web）一律走「前往下载页」`openExternalUrl(...)`；新文案 `update.*` 在 zh-CN 与 en-US 双语齐全。
- [ ] 下载线路（v1.1.4）：线路纯逻辑只在 `src/lib/update-route.ts`（不 import storage/platform）；`AppSettings.updateRoute`（默认 `auto`）/`updateProxy`（默认 `https://gh-proxy.com/`）由 `sanitizeSettings` 归一化，旧数据缺字段回退默认且 `schemaVersion` 仍为 `1`；`update-download` payload 为 5 字段（preload 与主进程双重校验）；`auto` 先 256 KiB Range 测速再按速度降序尝试完整下载并回退，全部探测失败时退化为按候选顺序（直连优先）尝试完整下载；进度事件带 `route`（`'GitHub'` / 代理 hostname）；线路设置仅在 `canAutoUpdate === true` 时渲染；代理 URL 仅由「合法 https 前缀 + 已校验原始 URL」拼接。
- [ ] 同步线路（v1.1.5）：同步线路纯逻辑在 `src/lib/sync-route.ts`（依赖 types / update-route，不 import storage/platform/hooks）；`AppSettings.syncRoute`（默认 `direct`）/`syncProxy`（默认 `https://gh-proxy.com/`）由 `sanitizeSettings` 归一化，旧数据缺字段回退默认且 `schemaVersion` 仍为 `1`；`ghGet` 仅对 `api.github.com` 携带 `proxyPrefix`（默认不携带）；preload 仅透传非空字符串 `proxyPrefix`；主进程只允许 `api.github.com` + 合法 https 前缀（`buildProxyApiUrl`），代理失败自动回退直连、GitHub 真实错误（带 `x-github-request-id`）不误回退、取消不回退、`github.com` 端点忽略代理、非法前缀 `VALIDATION_ERROR` 且不发起请求；同步线路 UI 仅在 `capabilities.electron === true` 时渲染且开启代理时始终显示 Token 警告；git 加速脚本 `scripts/git-accelerate.mjs` 零依赖、只改 git 配置（`setup` / `unset` / `status` / `clone`），文档 `docs/GIT_ACCELERATION.md`。
- [ ] 主题：provider 写 `html[data-theme]` / `html[data-platform]`；前端 CSS 仅依赖这两个属性与 `prefers-color-scheme`。
- [ ] Toast 的展示由前端 `SyncController`/`AuthController` 状态驱动（如 `state.result`、`authError`），后端不渲染 UI。
- [ ] 三端构建脚本可运行：`npm run dev`（web 预览）、`npm run dev:electron`、`npm run build`、`npm run build:electron`、`npm run build:android`、`npm run typecheck`、`npm run test`。
- [ ] 文件所有权无越界（`git status` 核对）。

---

## 14. 变更管理

- 本文档为 v1.5（v1.0 定稿，v1.1 按主理人裁决回填，v1.2 补记 `APP_VERSION` re-export 与 Android 返回键 `starcheck:back` 机制，v1.3 仅增量 `AppSettings.locale`、`ThemePreference` 6 值、lib 级双语引擎与 Electron afterPack locales 裁剪，v1.4 仅增量 `AppSettings.exitBehavior`/`autoLaunch`、4 条受控 IPC 与 `@/hooks` fail-safe 原生能力包装，v1.5 仅增量 `AppSettings.autoCheckUpdates`、`UpdateState`/`sc.v1.update`、`src/lib/update.ts`（§6.11）、`StarcheckBridge` 更新桥与 4 条更新 IPC 通道 + `starcheck:update-progress` 事件、`@/hooks` 更新包装与 `useUpdateCheck` store（§8.7），v1.1.4 仅增量 `UpdateRoute`/`AppSettings.updateRoute`/`updateProxy`、`src/lib/update-route.ts`（§6.12）、`update-download` payload 扩为 5 字段与 `update-progress` 增 `route`，v1.1.5 仅增量 `SyncRoute`/`AppSettings.syncRoute`/`syncProxy`、`src/lib/sync-route.ts`（§6.13）、`HttpRequestInit.proxyPrefix` / `StarcheckHttpRequest.proxyPrefix` 与 `starcheck:http` 的代理+回退语义、`github.ts` 的 `ghGet` 透传与同步线路 UI（§8.7），并新增独立脚本 `scripts/git-accelerate.mjs`（不改冻结契约）），不改动冻结契约）；字段、签名、存储 key、IPC 通道、错误码、默认文案的任何改动必须：① 经主理人确认；② 先改 `docs/INTERFACE.md`（必要时同步 `docs/PRD.md`）；③ 通过 SendMessage 同时通知前端与后端工程师。
- 未经契约的"顺手优化"（如改 key 名、改错误码、改 hook 名）视为破坏性变更，禁止。
