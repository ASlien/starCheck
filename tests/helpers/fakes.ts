/**
 * 测试替身：内存 KV、队列式 HTTP 的 PlatformAdapter（通过 __setPlatformForTests 注入）。
 * 不发起任何真实网络请求。
 */
import { appError, err, ok, type Result } from '@/lib/errors';
import {
  __setPlatformForTests,
  type HttpRequestInit,
  type HttpResponse,
  type PlatformAdapter,
} from '@/lib/platform';
import type { KVAdapter } from '@/lib/types';

export class MemoryKV implements KVAdapter {
  readonly map = new Map<string, string>();
  failOnGet = false;
  failOnSet = false;
  failOnRemove = false;

  async get(key: string): Promise<string | null> {
    if (this.failOnGet) throw new Error('kv get failed');
    return this.map.has(key) ? (this.map.get(key) as string) : null;
  }

  async set(key: string, value: string): Promise<void> {
    if (this.failOnSet) throw new Error('kv set failed');
    this.map.set(key, value);
  }

  async remove(key: string): Promise<void> {
    if (this.failOnRemove) throw new Error('kv remove failed');
    this.map.delete(key);
  }

  snapshot(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const k of Array.from(this.map.keys()).sort()) out[k] = this.map.get(k) as string;
    return out;
  }
}

function lowerHeaders(h: Record<string, string> | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!h) return out;
  for (const k of Object.keys(h)) out[k.toLowerCase()] = h[k] as string;
  return out;
}

export function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}): HttpResponse {
  return { status, headers: lowerHeaders(headers), body: JSON.stringify(body) };
}

export function textResponse(status: number, body: string, headers: Record<string, string> = {}): HttpResponse {
  return { status, headers: lowerHeaders(headers), body };
}

export type HttpHandler = (req: HttpRequestInit) => Result<HttpResponse> | Promise<Result<HttpResponse>>;

export interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
}

export function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

export interface FakePlatform {
  adapter: PlatformAdapter;
  httpCalls: HttpRequestInit[];
  openings: string[];
  copied: string[];
  plain: MemoryKV;
  secure: MemoryKV;
  /** 响应队列：按调用顺序消费；元素可为 HttpResponse（自动包装为 200/非 200 的 ok 结果）或自定义 handler */
  queue: Array<HttpResponse | HttpHandler>;
  enqueue(...items: Array<HttpResponse | HttpHandler>): void;
  setOnline(v: boolean): void;
  fireResume(): void;
  fireOnline(): void;
  /** 队列耗尽后使用的兜底路由（按 URL 分发的持久 handler，不被消费） */
  fallback: HttpHandler | null;
  /** 设置/清除兜底路由 */
  setFallback(h: HttpHandler | null): void;
  /** 断言队列已消费完 */
  pendingCount(): number;
}

export function createFakePlatform(opts: { online?: boolean } = {}): FakePlatform {
  let online = opts.online !== false;
  const httpCalls: HttpRequestInit[] = [];
  const openings: string[] = [];
  const copied: string[] = [];
  const plain = new MemoryKV();
  const secure = new MemoryKV();
  const queue: Array<HttpResponse | HttpHandler> = [];
  const resumeCbs: Array<() => void> = [];
  const onlineCbs: Array<() => void> = [];
  let fallback: HttpHandler | null = null;

  const adapter: PlatformAdapter = {
    kind: 'web',
    appVersion: '0.0.0-test',
    async openExternal(url: string): Promise<Result<void>> {
      if (!/^https:\/\//.test(url)) return err(appError('UNSAFE_URL'));
      openings.push(url);
      return ok<void>(undefined);
    },
    async http(req: HttpRequestInit): Promise<Result<HttpResponse>> {
      httpCalls.push(req);
      if (req.signal?.aborted) return err(appError('CANCELLED'));
      const item = queue.shift() ?? fallback;
      if (!item) {
        return err(appError('UNKNOWN', { message: `no queued response for ${req.method} ${req.url}` }));
      }
      if (typeof item === 'function') {
        try {
          return await item(req);
        } catch (e) {
          return err(appError('UNKNOWN', { message: `fake handler threw: ${String(e)}` }));
        }
      }
      return ok(item);
    },
    getPlainStorage: () => plain,
    getSecureStorage: () => secure,
    getSecureStorageKind: () => 'web-localStorage',
    async copyText(text: string): Promise<Result<void>> {
      copied.push(text);
      return ok<void>(undefined);
    },
    onResume(cb: () => void): () => void {
      resumeCbs.push(cb);
      return () => {
        const i = resumeCbs.indexOf(cb);
        if (i >= 0) resumeCbs.splice(i, 1);
      };
    },
    onOnline(cb: () => void): () => void {
      onlineCbs.push(cb);
      return () => {
        const i = onlineCbs.indexOf(cb);
        if (i >= 0) onlineCbs.splice(i, 1);
      };
    },
    isOnline: () => online,
    onBackButton: () => () => {
      /* no-op */
    },
  };

  const fake: FakePlatform = {
    adapter,
    httpCalls,
    openings,
    copied,
    plain,
    secure,
    queue,
    enqueue(...items) {
      queue.push(...items);
    },
    get fallback() {
      return fallback;
    },
    set fallback(h: HttpHandler | null) {
      fallback = h;
    },
    setFallback(h: HttpHandler | null) {
      fallback = h;
    },
    setOnline(v: boolean) {
      online = v;
    },
    fireResume() {
      for (const cb of [...resumeCbs]) cb();
    },
    fireOnline() {
      for (const cb of [...onlineCbs]) cb();
    },
    pendingCount() {
      return queue.length;
    },
  };

  __setPlatformForTests(adapter);
  return fake;
}

/* ------------------------------------------------------------------ *
 * GitHub API 假响应构造器
 * ------------------------------------------------------------------ */

export interface FakeUser {
  login: string;
  id: number;
  name?: string | null;
  avatar_url?: string;
  html_url?: string;
}

export function userJson(u: FakeUser): Record<string, unknown> {
  return {
    login: u.login,
    id: u.id,
    name: u.name === undefined ? null : u.name,
    avatar_url: u.avatar_url ?? `https://avatars.githubusercontent.com/u/${u.id}?v=4`,
    html_url: u.html_url ?? `https://github.com/${u.login}`,
  };
}

export interface FakeRepoInput {
  id: number;
  full_name: string;
  description?: string | null;
  language?: string | null;
  topics?: string[];
  stargazers_count?: number;
  archived?: boolean;
  fork?: boolean;
  private?: boolean;
  pushed_at?: string | null;
  starred_at?: string | null;
}

export function repoJson(r: FakeRepoInput): Record<string, unknown> {
  const owner = r.full_name.split('/')[0] ?? 'owner';
  const name = r.full_name.split('/')[1] ?? r.full_name;
  const repo: Record<string, unknown> = {
    id: r.id,
    full_name: r.full_name,
    name,
    owner: { login: owner },
    description: r.description ?? null,
    html_url: `https://github.com/${r.full_name}`,
    language: r.language ?? null,
    topics: r.topics ?? [],
    stargazers_count: r.stargazers_count ?? 0,
    archived: r.archived ?? false,
    fork: r.fork ?? false,
    private: r.private ?? false,
    default_branch: 'main',
    pushed_at: r.pushed_at ?? null,
  };
  return repo;
}

/** star+json 包装元素 */
export function starredItem(r: FakeRepoInput): Record<string, unknown> {
  return { starred_at: r.starred_at ?? '2026-01-01T00:00:00Z', repo: repoJson(r) };
}

export interface FakeReleaseInput {
  id: number;
  tag_name: string;
  name?: string | null;
  published_at?: string | null;
  created_at?: string;
  prerelease?: boolean;
  draft?: boolean;
  body?: string | null;
}

export function releaseJson(tagOrInput: string | FakeReleaseInput, id = 1): Record<string, unknown> {
  if (typeof tagOrInput === 'string') {
    return {
      id,
      tag_name: tagOrInput,
      name: tagOrInput,
      html_url: `https://github.com/acme/demo/releases/tag/${tagOrInput}`,
      published_at: '2026-12-24T00:15:00Z',
      created_at: '2026-12-24T00:00:00Z',
      prerelease: false,
      draft: false,
    };
  }
  const r = tagOrInput;
  return {
    id: r.id,
    tag_name: r.tag_name,
    name: r.name === undefined ? r.tag_name : r.name,
    html_url: `https://github.com/acme/demo/releases/tag/${r.tag_name}`,
    published_at: r.published_at === undefined ? '2026-12-24T00:15:00Z' : r.published_at,
    created_at: r.created_at ?? '2026-12-24T00:00:00Z',
    prerelease: r.prerelease ?? false,
    draft: r.draft ?? false,
    ...(r.body !== undefined ? { body: r.body } : {}),
  };
}
