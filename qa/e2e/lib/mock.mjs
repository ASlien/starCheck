// starCheck QA · GitHub 协议级 mock（仅内存，无真实网络/无真实凭据）
// 被 page 通过 context.route 拦截后调用。任何非白名单 URL 都会记入 unexpected 并 404。

export const FAKE_OAUTH_TOKEN = 'gho_QA_MOCK_not_a_real_token_000001'; // 仅 mock 用，非真实凭据
export const FAKE_PAT = 'ghp_QA_MOCK_not_a_real_pat_000000001'; // 仅 mock 用，非真实凭据
export const FAKE_PAT_BAD = 'ghp_QA_MOCK_revoked_pat_0000000000001';
export const FAKE_PAT_USER2 = 'ghp_QA_MOCK_user2_pat_0000000000001';

export const USER1 = { login: 'qa-orbit', id: 900001, name: '观测员 QA', avatar_url: 'https://avatars.githubusercontent.com/u/900001?v=4', html_url: 'https://github.com/qa-orbit' };
export const USER2 = { login: 'other-station', id: 900002, name: null, avatar_url: 'https://avatars.githubusercontent.com/u/900002?v=4', html_url: 'https://github.com/other-station' };

const rel = (id, tag, name, prerelease, publishedAt, createdAt, draft = false) => ({
  id,
  tag_name: tag,
  name,
  html_url: `https://github.com/${'__OWNER__'}/__REPO__/releases/tag/${tag}`,
  published_at: publishedAt,
  created_at: createdAt,
  prerelease,
  draft,
});

function withUrl(repoFullName, r) {
  const [o, n] = repoFullName.split('/');
  return { ...r, html_url: `https://github.com/${o}/${n}/releases/tag/${r.tag_name}` };
}

/** 主数据集（8 仓，覆盖 stable / prerelease / 无 Release / 单仓 500 / 归档 / 未分类） */
export function mainRepos() {
  const raw = [
    {
      id: 1001, full_name: 'orbital/react-ui-kit', name: 'react-ui-kit', description: 'React 组件库与设计系统', language: 'TypeScript',
      topics: ['react', 'design-system'], stargazers_count: 4200, pushed_at: '2026-12-23T18:00:00Z', starred_at: '2026-11-01T10:00:00Z',
      // 故意乱序（旧在前），验证应用侧按 publishedAt 排序
      releases: [rel(1100, 'v2.3.0', 'v2.3.0 · Compact Rows', false, '2026-11-20T09:00:00Z', '2026-11-20T08:00:00Z'),
                 rel(1101, 'v2.4.0', 'v2.4.0 · Orbit Grid', false, '2026-12-23T18:30:00Z', '2026-12-23T17:00:00Z')],
    },
    {
      id: 1002, full_name: 'nebula/llm-agent', name: 'llm-agent', description: '基于 LLM 的本地 Agent 框架', language: 'Python',
      topics: ['llm', 'agent'], stargazers_count: 9800, pushed_at: '2026-12-24T09:00:00Z', starred_at: '2026-10-05T03:00:00Z',
      releases: [rel(1201, 'v0.8.1', 'v0.8.1 · Stable', false, '2026-12-15T02:00:00Z', '2026-12-15T01:00:00Z'),
                 rel(1202, 'v0.9.0-beta.2', 'v0.9.0-beta.2', true, '2026-12-22T10:00:00Z', '2026-12-22T09:00:00Z'),
                 rel(1203, 'v1.0.0-beta.3', 'v1.0.0-beta.3', true, '2026-12-24T09:00:00Z', '2026-12-24T08:30:00Z'),
                 rel(1299, 'v9.9.9-draft', '草稿版本（不应出现）', false, '2026-12-30T00:00:00Z', '2026-12-30T00:00:00Z', true)],
    },
    {
      id: 1003, full_name: 'harbor/docker-ops', name: 'docker-ops', description: 'Docker 与 Kubernetes 运维脚本集', language: 'Go',
      topics: ['docker', 'kubernetes'], stargazers_count: 3100, pushed_at: '2026-12-21T12:00:00Z', starred_at: '2026-09-12T12:00:00Z',
      releases: [rel(1301, 'v3.0.0-rc.1', 'v3.0.0-rc.1', true, '2026-12-21T12:00:00Z', '2026-12-21T11:00:00Z')],
    },
    {
      id: 1004, full_name: 'atlas/awesome-tools', name: 'awesome-tools', description: '精选工具清单（长期无 Release）', language: null,
      topics: ['awesome', 'awesome-list'], stargazers_count: 15600, pushed_at: '2026-12-10T00:00:00Z', starred_at: '2026-08-01T00:00:00Z',
      releases: [],
    },
    {
      id: 1005, full_name: 'quark/cli-tools', name: 'cli-tools', description: '命令行效率工具（Release 接口 500）', language: 'Rust',
      topics: ['cli'], stargazers_count: 740, pushed_at: '2026-12-19T00:00:00Z', starred_at: '2026-07-07T07:00:00Z',
      releases: [rel(1501, 'v0.4.2', 'v0.4.2', false, '2026-12-18T00:00:00Z', '2026-12-18T00:00:00Z')], forceStatus: 500,
    },
    {
      id: 1006, full_name: 'zen/pipeline', name: 'pipeline', description: '数据处理流水线', language: 'Go',
      topics: [], stargazers_count: 220, pushed_at: '2026-12-20T00:15:00Z', starred_at: '2026-06-01T06:00:00Z',
      releases: [rel(1601, 'v1.2.0', 'v1.2.0', false, '2026-12-20T00:15:00Z', '2026-12-20T00:00:00Z')],
    },
    {
      id: 1007, full_name: 'lumen/mobile-kit', name: 'mobile-kit', description: 'Android 与 Capacitor 组件（跨日样例）', language: 'Kotlin',
      topics: ['android', 'capacitor'], stargazers_count: 1340, pushed_at: '2026-12-24T16:30:00Z', starred_at: '2026-05-20T05:00:00Z',
      releases: [rel(1701, 'v1.5.0', 'v1.5.0 · Tidal', false, '2026-12-24T16:30:00Z', '2026-12-24T16:00:00Z')],
    },
    {
      id: 1008, full_name: 'delta/sandbox', name: 'sandbox', description: '实验性沙箱工具（用于验证取消 Star）', language: null,
      topics: [], stargazers_count: 60, pushed_at: '2026-11-11T11:00:00Z', starred_at: '2026-04-04T04:00:00Z',
      releases: [],
    },
  ];
  return raw.map((r) => applyUrls(r));
}

/**
 * 展示用干净数据集：与 mainRepos 相同的 8 仓，但 1005 quark/cli-tools 的 Release 接口恢复 200（不再 500）。
 * 用于拍摄「全成功同步、无错误横幅、无失败行」的主展示截图；失败/限流态仍用 mainRepos 单独拍摄。
 */
export function showcaseRepos() {
  const repos = structuredClone(mainRepos());
  const r1005 = repos.find((r) => r.id === 1005);
  delete r1005.forceStatus;
  r1005.description = '命令行效率工具';
  return repos;
}

function applyUrls(repo) {
  repo.releases = (repo.releases ?? []).map((x) => withUrl(repo.full_name, x));
  return repo;
}

/** 生成 N 个用于分页验证的仓库（每仓 1 个 Release） */
export function pagedRepos(n) {
  const out = [];
  for (let i = 1; i <= n; i += 1) {
    const id = 5000 + i;
    const full = `paged-org-${i % 7}/repo-${String(i).padStart(3, '0')}`;
    out.push(applyUrls({
      id,
      full_name: full,
      name: `repo-${String(i).padStart(3, '0')}`,
      description: `分页验证仓库 #${i}`,
      language: 'TypeScript',
      topics: ['cli'],
      stargazers_count: i,
      pushed_at: '2026-12-01T00:00:00Z',
      starred_at: `2026-11-${String(1 + (i % 28)).padStart(2, '0')}T00:00:00Z`,
      releases: [rel(90000 + i, `v1.0.${i}`, `v1.0.${i}`, false, '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z')],
    }));
  }
  return out;
}

/** 第二账号的仓库（用于切换账号隔离验证） */
export function user2Repos() {
  return [
    applyUrls({
      id: 2001, full_name: 'other-station/beacon', name: 'beacon', description: '仅属于第二账号的仓库', language: 'Go',
      topics: ['cli'], stargazers_count: 77, pushed_at: '2026-12-23T00:00:00Z', starred_at: '2026-12-01T00:00:00Z',
      releases: [rel(2101, 'v0.1.0', 'v0.1.0 · Beacon', false, '2026-12-23T00:00:00Z', '2026-12-23T00:00:00Z')],
    }),
    applyUrls({
      id: 2002, full_name: 'other-station/relay', name: 'relay', description: '第二账号的另一仓库', language: 'Rust',
      topics: ['network'], stargazers_count: 12, pushed_at: '2026-12-22T00:00:00Z', starred_at: '2026-12-02T00:00:00Z',
      releases: [],
    }),
  ];
}

export function createMock(opts = {}) {
  const state = {
    user: opts.user ?? USER1,
    repos: opts.repos ?? (opts.clean ? showcaseRepos() : mainRepos()),
    validTokens: new Map(opts.tokens ?? [
      [FAKE_OAUTH_TOKEN, 'user1'],
      [FAKE_PAT, 'user1'],
      [FAKE_PAT_USER2, 'user2'],
    ]),
    userByToken: {
      user1: opts.user ?? USER1,
      user2: USER2,
    },
    reposByToken: new Map(),
    // 设备码脚本
    device: {
      codeStatus: 200,
      codeBody: { device_code: 'qa_mock_device_code_not_real', user_code: 'WDJB-MJHT', verification_uri: 'https://github.com/login/device', expires_in: 900, interval: 1 },
      pollScript: [{ token: FAKE_OAUTH_TOKEN, token_type: 'bearer', scope: 'read:user' }],
      pollCalls: 0,
      codeCalls: 0,
    },
    // 网络/限流模拟开关
    networkDown: false,
    apiDownFor: null, // 'starred' | 'releases' | 'user'
    rateLimitOnStarred: null, // { resetEpoch }
    rateLimitRepoNames: [], // 指定仓库 release 请求返回 403 限流
    releaseDelayMs: 0,
    starredDelayMs: 0,
    requests: [],
    unexpected: [],
    // 默认：user1 用 repos；其余 token 使用 reposByToken
    reposForUser(login) {
      if (login === 'user2') return opts.user2Repos ?? user2Repos();
      return state.repos;
    },
  };

  function record(entry) {
    state.requests.push(entry);
    return entry;
  }

  function classifyToken(authHeader, tokenValue) {
    return state.validTokens.get(tokenValue) ?? null;
  }

  async function handle(route) {
    const req = route.request();
    const url = req.url();
    const method = req.method();
    if (url.startsWith('https://avatars.githubusercontent.com/') || url.startsWith('https://github.com/identicons/')) {
      record({ url, method, kind: 'avatar' });
      return route.fulfill({ status: 200, contentType: 'image/png', body: AVATAR_PNG });
    }
    let u;
    try { u = new URL(url); } catch { state.unexpected.push(url); return route.fulfill({ status: 404, body: '' }); }

    const headers = req.headers();
    const json = (status, body, extraHeaders = {}) => route.fulfill({
      status,
      contentType: 'application/json; charset=utf-8',
      headers: { 'access-control-allow-origin': '*', 'access-control-expose-headers': '*', ...extraHeaders },
      body: JSON.stringify(body),
    });

    if (state.networkDown) {
      record({ url, method, kind: 'network-down' });
      return route.abort('failed');
    }

    /* ---------------- github.com（OAuth 设备码流程） ---------------- */
    if (u.origin === 'https://github.com' && url === 'https://github.com/login/device/code' && method === 'POST') {
      state.device.codeCalls += 1;
      const body = req.postData() ?? '';
      record({ url, method, kind: 'device-code', headers: filterHeaders(headers), body: redactBody(body) });
      if (state.device.codeStatus === 200) return json(200, state.device.codeBody);
      return json(state.device.codeStatus, state.device.codeBody);
    }
    if (u.origin === 'https://github.com' && url === 'https://github.com/login/oauth/access_token' && method === 'POST') {
      state.device.pollCalls += 1;
      const body = req.postData() ?? '';
      record({ url, method, kind: 'access-token', headers: filterHeaders(headers), body: redactBody(body), deviceCodeEchoed: body.includes('device_code=') && !body.includes('device_code=&') });
      const idx = Math.min(state.device.pollCalls - 1, state.device.pollScript.length - 1);
      const step = state.device.pollScript[idx];
      if (step === 'pending') return json(200, { error: 'authorization_pending', error_description: 'pending', interval: 1 });
      if (step === 'slow_down') return json(200, { error: 'slow_down', error_description: 'slow down', interval: 1 });
      if (step === 'expired') return json(200, { error: 'expired_token' });
      if (step === 'denied') return json(200, { error: 'access_denied' });
      return json(200, { access_token: step.token, token_type: step.token_type ?? 'bearer', scope: step.scope ?? 'read:user' });
    }

    /* ---------------- api.github.com ---------------- */
    if (u.origin === 'https://api.github.com') {
      const auth = headers['authorization'] ?? '';
      const tokenValue = auth.startsWith('Bearer ') ? auth.slice(7) : '';
      const who = classifyToken(auth, tokenValue);
      record({ url, method, kind: 'api', authenticated: Boolean(who), hasBearer: /^Bearer \S+$/.test(auth), headers: filterHeaders(headers) });

      if (!who) return json(401, { message: 'Bad credentials', documentation_url: 'https://docs.github.com/rest' });

      if (state.apiDownFor === 'starred' && u.pathname === '/user/starred') return json(500, { message: 'Server Error' });

      if (u.pathname === '/user' && method === 'GET') {
        return json(200, state.userByToken[who] ?? state.user);
      }

      if (u.pathname === '/user/starred' && method === 'GET') {
        const page = Number(u.searchParams.get('page') ?? '1');
        const perPage = Number(u.searchParams.get('per_page') ?? '100');
        if (state.rateLimitOnStarred) {
          return json(403, { message: 'API rate limit exceeded for user.' }, {
            'x-ratelimit-limit': '5000',
            'x-ratelimit-remaining': '0',
            'x-ratelimit-reset': String(state.rateLimitOnStarred.resetEpoch),
          });
        }
        if (state.starredDelayMs > 0) await sleep(state.starredDelayMs);
        const list = state.reposForUser(who);
        const start = (page - 1) * perPage;
        const slice = list.slice(start, start + perPage);
        return json(200, slice.map((r) => ({ starred_at: r.starred_at, repo: toRepoJson(r) })));
      }

      const mRel = /^\/repos\/([^/]+\/[^/]+)\/releases(\/latest)?$/.exec(u.pathname);
      if (mRel) {
        const full = mRel[1];
        const isLatest = Boolean(mRel[2]);
        const list = [...state.reposForUser(who)];
        // 也允许通过 state.repos 覆盖（主数据集修改后 user1 仍以 state.repos 为准）
        if (who === 'user1') list.splice(0, list.length, ...state.repos);
        const repo = list.find((r) => r.full_name === full);
        if (!repo) { state.unexpected.push(`release for unknown repo ${full}`); return json(404, { message: 'Not Found' }); }
        if (state.rateLimitRepoNames.includes(full)) {
          return json(403, { message: 'API rate limit exceeded for user.' }, {
            'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 60),
          });
        }
        if (state.releaseDelayMs > 0) await sleep(state.releaseDelayMs);
        if (repo.forceStatus && repo.forceStatus !== 200) return json(repo.forceStatus, { message: 'Server Error' });
        if (repo.releases === [] || repo.releases === null) {
          return isLatest ? json(404, { message: 'Not Found' }) : json(200, []);
        }
        const rels = repo.releases.filter((r) => !r.draft);
        if (isLatest) {
          const stables = rels.filter((r) => !r.prerelease).sort(byPublishedDesc);
          if (stables.length === 0) return json(404, { message: 'Not Found' });
          return json(200, stables[0]);
        }
        return json(200, repo.releases);
      }
      state.unexpected.push(`${method} ${url}`);
      return json(404, { message: 'Not Found' });
    }

    state.unexpected.push(`${method} ${url}`);
    return route.fulfill({ status: 404, contentType: 'text/plain', body: 'unexpected' });
  }

  return { state, handle };
}

function byPublishedDesc(a, b) {
  return Date.parse(b.published_at) - Date.parse(a.published_at);
}
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

function toRepoJson(r) {
  const [owner, name] = r.full_name.split('/');
  return {
    id: r.id,
    full_name: r.full_name,
    name: r.name ?? name,
    owner: { login: owner, id: 1, type: 'Organization' },
    description: r.description ?? null,
    html_url: `https://github.com/${r.full_name}`,
    language: r.language ?? null,
    topics: r.topics ?? [],
    stargazers_count: r.stargazers_count ?? 0,
    archived: r.archived === true,
    fork: r.fork === true,
    private: r.private === true,
    default_branch: 'main',
    pushed_at: r.pushed_at ?? null,
  };
}

function filterHeaders(h) {
  const out = {};
  for (const k of Object.keys(h)) {
    const lk = k.toLowerCase();
    if (['accept', 'authorization', 'user-agent', 'x-github-api-version', 'content-type', 'origin', 'referer'].includes(lk)) {
      out[lk] = lk === 'authorization' ? redactAuth(h[k]) : h[k];
    }
  }
  return out;
}
function redactAuth(v) {
  if (typeof v !== 'string') return '';
  const m = /^Bearer\s+(.*)$/.exec(v);
  if (!m) return v;
  const t = m[1];
  return `Bearer ${t.slice(0, 4)}…<redacted:${t.length}>`;
}
function redactBody(body) {
  return String(body).replace(/(device_code=)[^&]+/, '$1<redacted>');
}

// 1x1 深空蓝 PNG（头像占位，避免任何外部真实请求）
export const AVATAR_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAFElEQVR4nGP8z8Dwn4GBgYmBgQEAHQkCAf3l0GIAAAAASUVORK5CYII=',
  'base64',
);
