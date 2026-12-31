/**
 * GitHub 白名单端点封装（INTERFACE §6.3）。
 * 允许的端点只有：GET /user、GET /user/starred、GET /repos/{o}/{r}/releases[/latest]、
 * POST /login/device/code、POST /login/oauth/access_token。全部经 getPlatform().http 发出。
 */
import { appError, defaultErrorMessage, err, ok, type AppError, type Result } from './errors';
import { getPlatform, type HttpResponse } from './platform';
import { activeSyncProxyPrefix } from './sync-route';
import type {
  DeviceCode,
  IsoDateTime,
  ReleaseInfo,
  ReleaseSnapshot,
  StarredRepo,
  UserProfile,
} from './types';

export const GITHUB_API_BASE = 'https://api.github.com';
export const GITHUB_API_VERSION = '2022-11-28';
export const REQUEST_TIMEOUT_MS = 30000;
export const STARRED_PER_PAGE = 100;
export const MAX_STARRED_PAGES = 100;
export const RELEASES_PER_PAGE = 100;
export const MAX_RELEASE_PAGES = 20;
export const FULL_NAME_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

/** 设备码流程固定端点（host ∈ API_HOST_ALLOWLIST: github.com） */
const DEVICE_CODE_URL = 'https://github.com/login/device/code';
const ACCESS_TOKEN_URL = 'https://github.com/login/oauth/access_token';
const DEVICE_VERIFICATION_URI = 'https://github.com/login/device';
const USER_AGENT = 'starCheck';
const DEVICE_FLOW_GRANT_TYPE = 'urn:ietf:params:oauth:grant-type:device_code';

const FORM_HEADERS: Record<string, string> = {
  Accept: 'application/json',
  'Content-Type': 'application/x-www-form-urlencoded',
  'User-Agent': USER_AGENT,
};

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function nowIso(): IsoDateTime {
  return new Date().toISOString();
}

/** 大小写无关地取响应头（契约：headers 键已小写，此处仍做防御）。 */
function hget(headers: Record<string, string>, name: string): string | null {
  const target = name.toLowerCase();
  const direct = headers[target];
  if (typeof direct === 'string') return direct;
  for (const k of Object.keys(headers)) {
    if (k.toLowerCase() === target) {
      const v = headers[k];
      return typeof v === 'string' ? v : null;
    }
  }
  return null;
}

/** 把 HTTP 响应映射为 AppError（纯函数，nowMs 默认 Date.now）。判定顺序严格按契约。 */
export function mapHttpError(
  res: { status: number; headers: Record<string, string>; body: string },
  nowMs?: number,
): AppError {
  const now = typeof nowMs === 'number' && Number.isFinite(nowMs) ? nowMs : Date.now();
  const status = typeof res?.status === 'number' ? res.status : 0;
  const headers = res?.headers ?? {};

  // 1. 401
  if (status === 401) return appError('UNAUTHORIZED', { status });

  const remaining = hget(headers, 'x-ratelimit-remaining');
  const reset = hget(headers, 'x-ratelimit-reset');
  const retryAfter = hget(headers, 'retry-after');

  if (status === 403 || status === 429) {
    // 2. 主限额
    if (remaining !== null && remaining.trim() === '0') {
      const epochSecs = reset === null ? NaN : Number(reset.trim());
      const retryMs = Number.isFinite(epochSecs) && epochSecs > 0 ? epochSecs * 1000 : now + 60_000;
      return appError('RATE_LIMITED', { status, retryAfterAt: new Date(retryMs).toISOString() });
    }
    // 3. 次级限额
    if (retryAfter !== null && retryAfter.trim() !== '') {
      const secs = Number(retryAfter.trim());
      const retryMs = Number.isFinite(secs) && secs >= 0 ? now + secs * 1000 : now + 60_000;
      return appError('SECONDARY_RATE_LIMITED', { status, retryAfterAt: new Date(retryMs).toISOString() });
    }
  }
  // 4. 403
  if (status === 403) return appError('FORBIDDEN', { status });
  // 5. 404
  if (status === 404) return appError('NOT_FOUND', { status });
  // 6. 422
  if (status === 422) return appError('VALIDATION_ERROR', { status });
  // 7. 5xx
  if (status >= 500) return appError('SERVER_ERROR', { status });
  // 8. 其他
  return appError('UNKNOWN', { status });
}

function parseJson(text: string): { parsed: true; value: unknown } | { parsed: false } {
  try {
    return { parsed: true, value: JSON.parse(text) };
  } catch {
    return { parsed: false };
  }
}

/** 优先 JSON.parse；失败则按 application/x-www-form-urlencoded 解析 `k=v&…`。 */
function parseBodyFlexible(body: string): Record<string, unknown> | null {
  const text = typeof body === 'string' ? body.trim() : '';
  if (text === '') return null;
  const json = parseJson(text);
  if (json.parsed) return isRecord(json.value) ? json.value : null;
  try {
    const params = new URLSearchParams(text);
    const out: Record<string, unknown> = {};
    let any = false;
    params.forEach((value, key) => {
      out[key] = value;
      any = true;
    });
    return any ? out : null;
  } catch {
    return null;
  }
}

function formEncode(pairs: ReadonlyArray<readonly [string, string]>): string {
  return pairs.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
}

function apiHeaders(token: string, accept: string): Record<string, string> {
  return {
    Accept: accept,
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': GITHUB_API_VERSION,
    'User-Agent': USER_AGENT,
  };
}

async function ghGet(token: string, url: string, accept: string, signal?: AbortSignal): Promise<Result<HttpResponse>> {
  // v1.1.5：用户显式开启「加速代理」同步线路时，仅对 api.github.com 的 GET 请求携带代理前缀；
  // 默认直连（activeSyncProxyPrefix 返回 null）。主进程负责前缀拼接与失败自动回退直连。
  const proxyPrefix = activeSyncProxyPrefix(url);
  return getPlatform().http({
    url,
    method: 'GET',
    headers: apiHeaders(token, accept),
    timeoutMs: REQUEST_TIMEOUT_MS,
    signal,
    ...(proxyPrefix !== null ? { proxyPrefix } : {}),
  });
}

function is2xx(status: number): boolean {
  return status >= 200 && status < 300;
}

/* ------------------------------------------------------------------ *
 * GET /user
 * ------------------------------------------------------------------ */

export async function fetchCurrentUser(token: string, signal?: AbortSignal): Promise<Result<UserProfile>> {
  try {
    if (typeof token !== 'string' || token === '') return err(appError('UNAUTHORIZED'));
    const res = await ghGet(token, `${GITHUB_API_BASE}/user`, 'application/vnd.github+json', signal);
    if (!res.ok) return err(res.error);
    const r = res.data;
    if (!is2xx(r.status)) return err(mapHttpError(r));
    const json = parseJson(r.body);
    if (!json.parsed || !isRecord(json.value)) return err(appError('INVALID_RESPONSE'));
    const j = json.value;
    if (typeof j.login !== 'string' || j.login === '') return err(appError('INVALID_RESPONSE'));
    if (typeof j.id !== 'number' || !Number.isFinite(j.id)) return err(appError('INVALID_RESPONSE'));
    return ok({
      login: j.login,
      githubUserId: j.id,
      name: typeof j.name === 'string' ? j.name : null,
      avatarUrl: typeof j.avatar_url === 'string' ? j.avatar_url : '',
      htmlUrl: typeof j.html_url === 'string' ? j.html_url : '',
    });
  } catch {
    return err(appError('UNKNOWN'));
  }
}

/* ------------------------------------------------------------------ *
 * GET /user/starred
 * ------------------------------------------------------------------ */

export interface StarredPageInfo {
  page: number;
  count: number;
  cumulative: number;
}

function mapStarredItem(item: unknown): StarredRepo | null {
  if (!isRecord(item)) return null;
  const wrapped = isRecord(item.repo) ? item.repo : null;
  const repo = wrapped ?? item;
  const starredAt =
    typeof item.starred_at === 'string' && item.starred_at !== ''
      ? item.starred_at
      : typeof repo.starred_at === 'string' && repo.starred_at !== ''
        ? repo.starred_at
        : null;

  const repoId = repo.id;
  if (typeof repoId !== 'number' || !Number.isFinite(repoId)) return null;
  const fullName = repo.full_name;
  if (typeof fullName !== 'string' || fullName === '') return null;

  const ownerObj = isRecord(repo.owner) ? repo.owner : null;
  const ownerLogin = ownerObj && typeof ownerObj.login === 'string' ? ownerObj.login : '';
  const nameFallback = fullName.includes('/') ? (fullName.split('/')[1] ?? fullName) : fullName;

  return {
    repoId,
    fullName,
    owner: ownerLogin !== '' ? ownerLogin : (fullName.split('/')[0] ?? ''),
    name: typeof repo.name === 'string' && repo.name !== '' ? repo.name : nameFallback,
    description: typeof repo.description === 'string' ? repo.description : null,
    htmlUrl: typeof repo.html_url === 'string' ? repo.html_url : '',
    language: typeof repo.language === 'string' ? repo.language : null,
    topics: Array.isArray(repo.topics) ? repo.topics.filter((t): t is string => typeof t === 'string') : [],
    stargazersCount:
      typeof repo.stargazers_count === 'number' && Number.isFinite(repo.stargazers_count)
        ? repo.stargazers_count
        : 0,
    archived: repo.archived === true,
    fork: repo.fork === true,
    isPrivate: repo.private === true,
    defaultBranch: typeof repo.default_branch === 'string' ? repo.default_branch : '',
    pushedAt: typeof repo.pushed_at === 'string' && repo.pushed_at !== '' ? repo.pushed_at : null,
    starredAt,
  };
}

export async function fetchAllStarred(
  token: string,
  opts?: { signal?: AbortSignal; onPage?: (info: StarredPageInfo) => void },
): Promise<Result<StarredRepo[]>> {
  try {
    const signal = opts?.signal;
    const all: StarredRepo[] = [];
    for (let page = 1; page <= MAX_STARRED_PAGES; page += 1) {
      if (signal?.aborted) return err(appError('CANCELLED'));
      const url = `${GITHUB_API_BASE}/user/starred?per_page=${STARRED_PER_PAGE}&page=${page}`;
      const res = await ghGet(token, url, 'application/vnd.github.star+json', signal);
      if (!res.ok) return err(res.error);
      const r = res.data;
      if (!is2xx(r.status)) return err(mapHttpError(r));
      const json = parseJson(r.body);
      if (!json.parsed || !Array.isArray(json.value)) return err(appError('INVALID_RESPONSE'));
      const items = json.value;
      for (const item of items) {
        const repo = mapStarredItem(item);
        if (repo) all.push(repo);
      }
      try {
        opts?.onPage?.({ page, count: items.length, cumulative: all.length });
      } catch {
        /* 回调异常不影响抓取 */
      }
      if (items.length < STARRED_PER_PAGE) break;
    }
    // 按 repoId 去重（后者覆盖前者），不保证排序
    const byId = new Map<number, StarredRepo>();
    for (const repo of all) byId.set(repo.repoId, repo);
    return ok(Array.from(byId.values()));
  } catch {
    return err(appError('UNKNOWN'));
  }
}

/* ------------------------------------------------------------------ *
 * GET /repos/{owner}/{repo}/releases[/latest]
 * ------------------------------------------------------------------ */

function toSnapshot(raw: unknown): ReleaseSnapshot | null {
  if (!isRecord(raw)) return null;
  const id = raw.id;
  if (typeof id !== 'number' || !Number.isFinite(id)) return null;
  const tagName = raw.tag_name;
  if (typeof tagName !== 'string' || tagName.trim() === '') return null;
  const htmlUrl = raw.html_url;
  if (typeof htmlUrl !== 'string' || htmlUrl === '') return null;
  const createdAt = typeof raw.created_at === 'string' && raw.created_at !== '' ? raw.created_at : null;
  const publishedRaw = typeof raw.published_at === 'string' && raw.published_at !== '' ? raw.published_at : null;
  const publishedAt = publishedRaw ?? createdAt;
  if (publishedAt === null) return null;
  return {
    releaseId: id,
    tagName,
    title: typeof raw.name === 'string' && raw.name !== '' ? raw.name : null,
    htmlUrl,
    publishedAt,
    createdAt: createdAt ?? publishedAt,
    prerelease: raw.prerelease === true,
    ...(typeof raw.body === 'string' ? { body: raw.body } : {}),
  };
}

function timeValue(iso: string): number {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

/** publishedAt 降序 → createdAt 降序 → releaseId 降序（不依赖 API 返回顺序）。 */
function sortSnapshots(list: ReleaseSnapshot[]): ReleaseSnapshot[] {
  return list.slice().sort((a, b) => {
    const p = timeValue(b.publishedAt) - timeValue(a.publishedAt);
    if (p !== 0) return p;
    const c = timeValue(b.createdAt) - timeValue(a.createdAt);
    if (c !== 0) return c;
    return b.releaseId - a.releaseId;
  });
}

function baseReleaseInfo(includePrerelease: boolean): ReleaseInfo {
  return {
    status: 'none',
    latest: null,
    latestStable: null,
    latestPrerelease: null,
    fetchedAt: null,
    includePrerelease,
    basedOnPushedAt: null,
    errorCode: null,
  };
}

export async function fetchLatestRelease(
  token: string,
  fullName: string,
  opts?: { includePrerelease?: boolean; signal?: AbortSignal },
): Promise<Result<ReleaseInfo>> {
  try {
    const includePrerelease = opts?.includePrerelease !== false;
    if (typeof fullName !== 'string' || !FULL_NAME_RE.test(fullName)) {
      return err(appError('VALIDATION_ERROR'));
    }
    const signal = opts?.signal;
    const base = baseReleaseInfo(includePrerelease);
    const accept = 'application/vnd.github+json';

    if (!includePrerelease) {
      const url = `${GITHUB_API_BASE}/repos/${fullName}/releases/latest`;
      const res = await ghGet(token, url, accept, signal);
      if (!res.ok) return err(res.error);
      const r = res.data;
      if (r.status === 404) return ok({ ...base, fetchedAt: nowIso() });
      if (r.status !== 200) return err(mapHttpError(r));
      const json = parseJson(r.body);
      if (!json.parsed) return err(appError('INVALID_RESPONSE'));
      const snap = toSnapshot(json.value);
      if (!snap) return err(appError('INVALID_RESPONSE'));
      return ok({
        ...base,
        status: 'ok',
        latest: snap,
        latestStable: snap.prerelease ? null : snap,
        latestPrerelease: snap.prerelease ? snap : null,
        fetchedAt: nowIso(),
      });
    }

    const url = `${GITHUB_API_BASE}/repos/${fullName}/releases?per_page=${RELEASES_PER_PAGE}&page=1`;
    const res = await ghGet(token, url, accept, signal);
    if (!res.ok) return err(res.error);
    const r = res.data;
    if (r.status === 404) return ok({ ...base, fetchedAt: nowIso() });
    if (r.status !== 200) return err(mapHttpError(r));
    const json = parseJson(r.body);
    if (!json.parsed || !Array.isArray(json.value)) return err(appError('INVALID_RESPONSE'));
    const rawList = json.value;
    const snaps: ReleaseSnapshot[] = [];
    for (const item of rawList) {
      if (isRecord(item) && item.draft === true) continue;
      const snap = toSnapshot(item);
      if (snap) snaps.push(snap);
    }
    if (snaps.length === 0) return ok({ ...base, fetchedAt: nowIso() });
    const sorted = sortSnapshots(snaps);
    const latest = sorted[0] ?? null;
    if (!latest) return ok({ ...base, fetchedAt: nowIso() });
    const latestStable = sorted.find((s) => !s.prerelease) ?? null;
    const latestPrerelease = sorted.find((s) => s.prerelease) ?? null;
    return ok({
      ...base,
      status: 'ok',
      latest,
      latestStable,
      latestPrerelease,
      fetchedAt: nowIso(),
    });
  } catch {
    return err(appError('UNKNOWN'));
  }
}

/**
 * 分页抓取仓库「已经发布的所有版本」（排除 draft），按发布时间降序返回。
 * 用于基线版本检索选择与悬浮更新记录；仅访问白名单内的 GET /repos/{o}/{r}/releases。
 */
export async function fetchAllReleases(
  token: string,
  fullName: string,
  opts?: { signal?: AbortSignal; maxPages?: number },
): Promise<Result<ReleaseSnapshot[]>> {
  try {
    if (typeof fullName !== 'string' || !FULL_NAME_RE.test(fullName)) {
      return err(appError('VALIDATION_ERROR'));
    }
    const signal = opts?.signal;
    const maxPages = Math.max(1, Math.min(MAX_RELEASE_PAGES, Math.floor(opts?.maxPages ?? MAX_RELEASE_PAGES)));
    const accept = 'application/vnd.github+json';
    const all: ReleaseSnapshot[] = [];
    for (let page = 1; page <= maxPages; page += 1) {
      if (signal?.aborted) return err(appError('CANCELLED'));
      const url = `${GITHUB_API_BASE}/repos/${fullName}/releases?per_page=${RELEASES_PER_PAGE}&page=${page}`;
      const res = await ghGet(token, url, accept, signal);
      if (!res.ok) return err(res.error);
      const r = res.data;
      if (r.status === 404) return ok([]);
      if (r.status !== 200) return err(mapHttpError(r));
      const json = parseJson(r.body);
      if (!json.parsed || !Array.isArray(json.value)) return err(appError('INVALID_RESPONSE'));
      for (const item of json.value) {
        if (isRecord(item) && item.draft === true) continue;
        const snap = toSnapshot(item);
        if (snap) all.push(snap);
      }
      if (json.value.length < RELEASES_PER_PAGE) break;
    }
    const seen = new Set<number>();
    const unique: ReleaseSnapshot[] = [];
    for (const snap of all) {
      if (seen.has(snap.releaseId)) continue;
      seen.add(snap.releaseId);
      unique.push(snap);
    }
    return ok(sortSnapshots(unique));
  } catch {
    return err(appError('UNKNOWN'));
  }
}

/* ------------------------------------------------------------------ *
 * OAuth Device Flow：POST /login/device/code、POST /login/oauth/access_token
 * ------------------------------------------------------------------ */

function mapDeviceCodeError(body: Record<string, unknown> | null, res: { status: number; headers: Record<string, string>; body: string }): AppError | null {
  const code = body && typeof body.error === 'string' ? body.error : '';
  if (code === 'device_flow_disabled') return appError('DEVICE_FLOW_DISABLED', { status: res.status });
  if (code === 'incorrect_client_credentials' || code === 'unsupported_grant_type' || code === 'unauthorized_client') {
    return appError('INVALID_CLIENT_ID', { status: res.status });
  }
  if (res.status === 404) return appError('INVALID_CLIENT_ID', { status: res.status });
  if (res.status === 401 || res.status === 403) return mapHttpError(res);
  return null;
}

export async function fetchDeviceCode(clientId: string, scope: string, signal?: AbortSignal): Promise<Result<DeviceCode>> {
  try {
    if (typeof clientId !== 'string' || clientId.trim() === '') {
      return err(appError('NO_CLIENT_ID'));
    }
    const res = await getPlatform().http({
      url: DEVICE_CODE_URL,
      method: 'POST',
      headers: { ...FORM_HEADERS },
      body: formEncode([
        ['client_id', clientId],
        ['scope', scope],
      ]),
      timeoutMs: REQUEST_TIMEOUT_MS,
      signal,
    });
    if (!res.ok) return err(res.error);
    const r = res.data;
    const body = parseBodyFlexible(r.body);
    if (is2xx(r.status)) {
      const deviceCodeRaw = body?.device_code;
      const userCodeRaw = body?.user_code;
      if (typeof deviceCodeRaw === 'string' && deviceCodeRaw !== '' && typeof userCodeRaw === 'string' && userCodeRaw !== '') {
        const expiresInNum = Number(body?.expires_in);
        const intervalNum = Number(body?.interval);
        return ok({
          deviceCode: deviceCodeRaw,
          userCode: userCodeRaw,
          verificationUri: DEVICE_VERIFICATION_URI,
          expiresIn: Number.isFinite(expiresInNum) && expiresInNum > 0 ? Math.floor(expiresInNum) : 900,
          interval: Number.isFinite(intervalNum) && intervalNum > 0 ? Math.floor(intervalNum) : 5,
        });
      }
      const mapped = mapDeviceCodeError(body, r);
      if (mapped) return err(mapped);
      return err(appError('INVALID_RESPONSE'));
    }
    const mapped = mapDeviceCodeError(body, r);
    return err(mapped ?? mapHttpError(r));
  } catch {
    return err(appError('UNKNOWN'));
  }
}

export type DeviceTokenPoll =
  | { state: 'authorized'; accessToken: string; tokenType: string; scope: string | null }
  | { state: 'pending' }
  | { state: 'slow_down'; interval: number } // 以响应中的 interval 为准；0 表示调用方按 +5 退避
  | { state: 'expired' }
  | { state: 'denied' };

export async function pollAccessToken(
  clientId: string,
  deviceCode: string,
  signal?: AbortSignal,
): Promise<Result<DeviceTokenPoll>> {
  try {
    const res = await getPlatform().http({
      url: ACCESS_TOKEN_URL,
      method: 'POST',
      headers: { ...FORM_HEADERS },
      body: formEncode([
        ['client_id', clientId],
        ['device_code', deviceCode],
        ['grant_type', DEVICE_FLOW_GRANT_TYPE],
      ]),
      timeoutMs: REQUEST_TIMEOUT_MS,
      signal,
    });
    if (!res.ok) return err(res.error);
    const r = res.data;
    const body = parseBodyFlexible(r.body);
    if (body) {
      const token = body.access_token;
      if (typeof token === 'string' && token !== '') {
        const tokenType = typeof body.token_type === 'string' && body.token_type !== '' ? body.token_type : 'bearer';
        const scope = typeof body.scope === 'string' && body.scope !== '' ? body.scope : null;
        return ok({ state: 'authorized', accessToken: token, tokenType, scope });
      }
      const error = typeof body.error === 'string' ? body.error : '';
      if (error === 'authorization_pending') return ok({ state: 'pending' });
      if (error === 'slow_down') {
        const iv = Number(body.interval);
        return ok({ state: 'slow_down', interval: Number.isFinite(iv) && iv > 0 ? Math.floor(iv) : 0 });
      }
      if (error === 'expired_token') return ok({ state: 'expired' });
      if (error === 'access_denied') return ok({ state: 'denied' });
      if (
        error === 'incorrect_device_code' ||
        error === 'incorrect_client_credentials' ||
        error === 'unsupported_grant_type'
      ) {
        return err(
          appError('INVALID_CLIENT_ID', {
            message: `${defaultErrorMessage('INVALID_CLIENT_ID')}（${error}）`,
            status: r.status,
          }),
        );
      }
      if (error === 'device_flow_disabled') return err(appError('DEVICE_FLOW_DISABLED', { status: r.status }));
    }
    if (!is2xx(r.status)) return err(mapHttpError(r));
    return err(appError('INVALID_RESPONSE'));
  } catch {
    return err(appError('UNKNOWN'));
  }
}
