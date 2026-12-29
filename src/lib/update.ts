/**
 * 在线检查更新（v1.5 增量；全平台：Electron / Android / Web）。
 *
 * 纯逻辑 + 可注入依赖，便于单测：
 *  - 请求 GitHub Releases 最新发布（公开数据，**不带 Authorization**，不泄露用户 token）；
 *  - 解析 tag_name / name / body / published_at / html_url / assets；
 *  - 与 `APP_VERSION` 比较（compareVersions），仅当最新版本更大时为 available；
 *  - 按平台挑选可下载资产（Windows 安装包 / macOS dmg / Android apk / Web 无）。
 * 依赖方向：errors, i18n, version, platform, types ← update。
 */
import { appError, err, ok, type AppError, type Result } from './errors';
import { tLib } from './i18n';
import { APP_VERSION, getPlatform, isAllowedExternalUrl } from './platform';
import { compareVersions, normalizeTag, parseVersion } from './version';

/** 最新 Release 端点（公开只读；`/releases/latest` 返回最新非 prerelease、非 draft 的发布）。 */
export const RELEASES_LATEST_URL = 'https://api.github.com/repos/ASlien/starCheck/releases/latest';
/** 仓库 Releases 页面（回退下载入口）。 */
export const RELEASES_PAGE_URL = 'https://github.com/ASlien/starCheck/releases';
/** 检查更新请求超时（毫秒）。 */
export const UPDATE_CHECK_TIMEOUT_MS = 30_000;

/** 更新检查只请求公开数据：绝不附带 Authorization / Cookie。 */
export const UPDATE_CHECK_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  Accept: 'application/vnd.github+json',
  'User-Agent': 'starCheck',
  'X-GitHub-Api-Version': '2022-11-28',
});

/** 更新目标平台（用于挑选资产；与 Electron process.platform 解耦）。 */
export type UpdateTarget = 'windows' | 'macos' | 'android' | 'web';

/** Release 附件（仅保留名称 / https 下载地址 / 字节数）。 */
export interface UpdateAsset {
  name: string;
  url: string;
  size: number;
}

/** 从 GitHub Releases API 解析出的应用发布信息。 */
export interface AppRelease {
  /** normalizeTag 后的版本号（不含 v 前缀，保留 prerelease 段）。 */
  version: string;
  /** 原始 tag_name（含 v 前缀）。 */
  tagName: string;
  title: string | null;
  notes: string | null;
  publishedAt: string | null;
  htmlUrl: string;
  assets: UpdateAsset[];
}

/** 检查更新结果（三态）。 */
export type UpdateCheckResult =
  | { state: 'available'; release: AppRelease; asset: UpdateAsset | null }
  | { state: 'up-to-date'; release: AppRelease }
  | { state: 'error'; error: AppError };

/** 单次检查的传输层结果（默认经 PlatformAdapter.http，测试可注入）。 */
export interface UpdateFetchResponse {
  status: number;
  body: string;
  headers?: Record<string, string>;
}

export type UpdateFetcher = () => Promise<Result<UpdateFetchResponse>>;

export interface UpdateCheckOptions {
  /** 目标平台；默认 'web'（无自动更新资产）。 */
  target?: UpdateTarget;
  /** CPU 架构提示（macOS dmg 选择用：'arm64' | 'x64'）。 */
  arch?: string;
  /** 当前版本；默认 APP_VERSION。 */
  currentVersion?: string;
  /** 仅测试注入：自定义传输层。 */
  fetchLatest?: UpdateFetcher;
}

/** 资产下载地址允许的 https 主机（与主进程 update-download 白名单一致）。 */
const ASSET_HOST_ALLOWLIST: readonly string[] = [
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
];

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function invalidResponse(): AppError {
  return appError('INVALID_RESPONSE', { message: tLib('update.invalidResponse') });
}

/** 解析单个附件；名称/地址非法或非 https 白名单主机 → null。 */
function parseAsset(raw: unknown): UpdateAsset | null {
  if (!isRecord(raw)) return null;
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  const url = typeof raw.browser_download_url === 'string' ? raw.browser_download_url.trim() : '';
  if (name === '' || url === '') return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') return null;
  if (parsed.username !== '' || parsed.password !== '') return null;
  if (!ASSET_HOST_ALLOWLIST.includes(parsed.hostname.toLowerCase())) return null;
  const size = typeof raw.size === 'number' && Number.isFinite(raw.size) && raw.size > 0 ? Math.floor(raw.size) : 0;
  return { name, url, size };
}

/**
 * 解析 `/releases/latest` 的 JSON：
 * tag_name / html_url 必填且合法；版本号必须可解析（否则 INVALID_RESPONSE，避免误报有新版本）。
 */
export function parseAppRelease(payload: unknown): Result<AppRelease> {
  if (!isRecord(payload)) return err(invalidResponse());
  const tagName = typeof payload.tag_name === 'string' ? payload.tag_name.trim() : '';
  const htmlUrl = typeof payload.html_url === 'string' ? payload.html_url.trim() : '';
  if (tagName === '' || htmlUrl === '') return err(invalidResponse());
  if (!isAllowedExternalUrl(htmlUrl)) return err(invalidResponse());
  const version = normalizeTag(tagName);
  if (parseVersion(version) === null) return err(invalidResponse());
  const title = typeof payload.name === 'string' && payload.name.trim() !== '' ? payload.name.trim() : null;
  const notes = typeof payload.body === 'string' ? payload.body : null;
  const publishedAt =
    typeof payload.published_at === 'string' && payload.published_at.trim() !== '' ? payload.published_at.trim() : null;
  const assets: UpdateAsset[] = [];
  if (Array.isArray(payload.assets)) {
    for (const item of payload.assets) {
      const asset = parseAsset(item);
      if (asset) assets.push(asset);
    }
  }
  return ok({ version, tagName, title, notes, publishedAt, htmlUrl, assets });
}

/**
 * 按平台挑选更新资产（找不到 → null，由调用方回退到 Release 页面）：
 *  - Windows：`starCheck-<ver>-win-x64-setup.exe`（NSIS 安装包）
 *  - macOS：优先架构匹配的 `.dmg`（arm64 / x64），否则任意 `.dmg`
 *  - Android：`starCheck-<ver>-android.apk`
 *  - Web：null
 */
export function pickUpdateAsset(release: AppRelease, target: UpdateTarget, arch?: string): UpdateAsset | null {
  const assets = Array.isArray(release.assets) ? release.assets : [];
  const version = release.version.toLowerCase();
  if (target === 'windows') {
    const want = `starcheck-${version}-win-x64-setup.exe`;
    return assets.find((a) => a.name.toLowerCase() === want) ?? null;
  }
  if (target === 'android') {
    const want = `starcheck-${version}-android.apk`;
    return assets.find((a) => a.name.toLowerCase() === want) ?? null;
  }
  if (target === 'macos') {
    const dmgs = assets.filter((a) => /\.dmg$/i.test(a.name));
    if (dmgs.length === 0) return null;
    const hint = (arch ?? '').toLowerCase();
    const wantArch = hint === 'arm64' || hint === 'aarch64' ? 'arm64' : 'x64';
    return dmgs.find((a) => a.name.toLowerCase().includes(wantArch)) ?? dmgs[0] ?? null;
  }
  return null;
}

/** Electron 主进程 `process.platform` → 更新目标平台；未知/linux → 'web'（不提供自动更新资产）。 */
export function targetFromPlatform(platform: string): UpdateTarget {
  const p = String(platform ?? '').toLowerCase();
  if (p === 'win32' || p === 'windows') return 'windows';
  if (p === 'darwin' || p === 'macos') return 'macos';
  if (p === 'android') return 'android';
  return 'web';
}

/** 从 UA 推断 CPU 架构提示（仅用于 macOS dmg 选择）；无法判断 → 'x64'。 */
export function detectArchHint(userAgent?: string): string {
  let ua = userAgent ?? '';
  if (ua === '') {
    try {
      ua = typeof navigator !== 'undefined' && typeof navigator.userAgent === 'string' ? navigator.userAgent : '';
    } catch {
      ua = '';
    }
  }
  return /arm64|aarch64|armv8/i.test(ua) ? 'arm64' : 'x64';
}

/** 字节数 → '92.1 MB' 之类可读文本；非法/非正 → '0 B'。 */
export function formatBytes(bytes: number): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  const text = idx === 0 ? String(Math.round(value)) : value.toFixed(1);
  return `${text} ${units[idx]}`;
}

/** HTTP 状态码 → 可读 AppError（404 / 403 / 429 / 5xx / 其他）。 */
export function mapUpdateHttpError(status: number, headers?: Record<string, string>): AppError {
  const h = headers ?? {};
  if (status === 404) return appError('NOT_FOUND', { message: tLib('update.noRelease'), status });
  if (status === 403 || status === 429) {
    const remaining = h['x-ratelimit-remaining'];
    const retryAfter = h['retry-after'];
    if (status === 429 || remaining === '0' || retryAfter !== undefined) {
      return appError('RATE_LIMITED', { message: tLib('update.rateLimited'), status });
    }
    return appError('FORBIDDEN', { message: tLib('update.forbidden'), status });
  }
  if (status >= 500) return appError('SERVER_ERROR', { message: tLib('update.serverError'), status });
  return appError('UNKNOWN', { message: tLib('update.httpError', { status }), status });
}

function defaultFetchLatest(): Promise<Result<UpdateFetchResponse>> {
  return getPlatform().http({
    url: RELEASES_LATEST_URL,
    method: 'GET',
    headers: { ...UPDATE_CHECK_HEADERS },
    timeoutMs: UPDATE_CHECK_TIMEOUT_MS,
  });
}

/**
 * 检查是否有新版本：
 *  - 200 → 解析 → compareVersions(latest, current)；>0 → available（附按平台挑选的资产），否则 up-to-date；
 *  - 404 → NOT_FOUND（尚无 Release）；403/429 → RATE_LIMITED / FORBIDDEN；5xx → SERVER_ERROR；
 *  - 非法 JSON / 版本无法解析 → INVALID_RESPONSE；传输层失败沿用平台错误码。
 * 永不抛。
 */
export async function checkForAppUpdate(opts: UpdateCheckOptions = {}): Promise<UpdateCheckResult> {
  const target: UpdateTarget = opts.target ?? 'web';
  const currentVersion = typeof opts.currentVersion === 'string' && opts.currentVersion !== '' ? opts.currentVersion : APP_VERSION;
  const fetcher: UpdateFetcher = typeof opts.fetchLatest === 'function' ? opts.fetchLatest : defaultFetchLatest;

  let res: Result<UpdateFetchResponse>;
  try {
    res = await fetcher();
  } catch {
    return { state: 'error', error: appError('NETWORK_ERROR') };
  }
  if (!res || typeof res.ok !== 'boolean') return { state: 'error', error: appError('UNKNOWN') };
  if (!res.ok) return { state: 'error', error: res.error };
  const data = res.data;
  if (!data || typeof data.status !== 'number') return { state: 'error', error: invalidResponse() };
  if (data.status !== 200) return { state: 'error', error: mapUpdateHttpError(data.status, data.headers) };

  let json: unknown;
  try {
    json = JSON.parse(data.body);
  } catch {
    return { state: 'error', error: invalidResponse() };
  }
  const parsed = parseAppRelease(json);
  if (!parsed.ok) return { state: 'error', error: parsed.error };
  const release = parsed.data;

  const cmp = compareVersions(release.version, currentVersion);
  if (cmp === null) return { state: 'error', error: invalidResponse() };
  if (cmp > 0) return { state: 'available', release, asset: pickUpdateAsset(release, target, opts.arch) };
  return { state: 'up-to-date', release };
}

/**
 * 选择外链打开地址：优先 https://github.com 的资产直链（如 Android APK），否则回退 Release 页面。
 * 仅当 preferAsset 为 true 且资产 URL 属于 github.com 时才使用直链（保证通过主进程外链白名单）。
 */
export function resolveDownloadUrl(release: AppRelease, asset: UpdateAsset | null, preferAsset: boolean): string {
  if (preferAsset && asset && /^https:\/\/github\.com\//i.test(asset.url)) return asset.url;
  return release.htmlUrl;
}
