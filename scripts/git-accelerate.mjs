#!/usr/bin/env node
/**
 * git 仓库拉取加速脚本（v1.1.5 增量）。
 *
 * 作用：给本机 git 配置「拉取走加速代理、推送仍直连 GitHub」，只影响以
 * `https://github.com/` 开头的地址；也可用 `clone` 一次性经代理克隆。
 *
 * 用法：
 *   node scripts/git-accelerate.mjs setup [--proxy <前缀>] [--scope global|local] [--dry-run]
 *   node scripts/git-accelerate.mjs unset [--scope global|local] [--dry-run]
 *   node scripts/git-accelerate.mjs status [--json]
 *   node scripts/git-accelerate.mjs clone <仓库地址|owner/repo> [--proxy <前缀>] [--dir <目录>] [--depth <n>] [--branch <分支>] [--dry-run]
 *   node scripts/git-accelerate.mjs --help
 *
 * 原理（git 原生 url 重写）：
 *   git config <scope> url."<前缀>https://github.com/".insteadOf    "https://github.com/"
 *   git config <scope> url."https://github.com/".pushInsteadOf       "https://github.com/"
 * 第一条让 fetch / clone / pull 的 `https://github.com/...` 变成 `<前缀>https://github.com/...`；
 * 第二条让 push 命中 pushInsteadOf 而不再被 insteadOf 改写，从而保持直连（已实测）。
 *
 * 零依赖：只用 node: 内置模块，Node >= 18。
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** 默认加速代理前缀（与 src/lib/update-route.ts 的 DEFAULT_UPDATE_PROXY 一致）。 */
export const DEFAULT_PROXY_PREFIX = 'https://gh-proxy.com/';

/** 被重写的 GitHub https 前缀（insteadOf / pushInsteadOf 的匹配值）。 */
export const GITHUB_HTTPS_PREFIX = 'https://github.com/';

/** setup 写后离线自检用的样例仓库地址（`git ls-remote --get-url` 只展开 URL 重写，不联网）。 */
const SELF_CHECK_URL = `${GITHUB_HTTPS_PREFIX}ASlien/starCheck.git`;

/** 代理前缀最大长度（与 src/lib/update-route.ts 的 UPDATE_PROXY_MAX_LENGTH 一致）。 */
export const PROXY_MAX_LENGTH = 256;

/** 支持的子命令。 */
const COMMANDS = new Set(['setup', 'unset', 'status', 'clone', 'help']);

/** git 配置键的变量名（git 输出时统一小写，比较时大小写不敏感）。 */
const VARIABLE_INSTEAD_OF = 'insteadof';
const VARIABLE_PUSH_INSTEAD_OF = 'pushinsteadof';

/** 退出码：0 成功 / 1 git 执行失败 / 2 用法或参数错误。 */
const EXIT_OK = 0;
const EXIT_GIT_FAILED = 1;
const EXIT_USAGE = 2;

/** owner 段：GitHub 用户名 / 组织名（字母数字开头，允许 . _ -）。 */
const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,98})$/;

/** repo 段：仓库名（允许 . _ -，如 foo.js）。 */
const REPO_RE = /^[A-Za-z0-9._-]{1,100}$/;

/** 帮助文本。 */
const HELP_TEXT = `[starCheck][git-accelerate] git 仓库拉取加速工具（只改 git 配置，不影响 starCheck 应用）

用法：
  node scripts/git-accelerate.mjs setup  [--proxy <前缀>] [--scope global|local] [--dry-run]
      写入 git 配置：https://github.com/ 的 fetch / clone / pull 走加速代理，push 仍直连 GitHub。
      默认 --proxy ${DEFAULT_PROXY_PREFIX}，默认 --scope global。
  node scripts/git-accelerate.mjs unset  [--scope global|local] [--dry-run]
      删除上面写入的两条配置，恢复直连。
  node scripts/git-accelerate.mjs status [--json]
      查看当前配置；--json 输出 { configured, fetchPrefix, pushDirect, entries }。
  node scripts/git-accelerate.mjs clone  <仓库地址|owner/repo> [--proxy <前缀>] [--dir <目录>] [--depth <n>] [--branch <分支>] [--dry-run]
      一次性经代理克隆，不改动 git 配置；只接受 https://github.com/<owner>/<repo> 或 <owner>/<repo>。
  node scripts/git-accelerate.mjs --help
      显示本帮助。

说明：
  - 只重写以 ${GITHUB_HTTPS_PREFIX} 开头的地址，SSH（git@github.com:...）不受影响。
  - 代理前缀必须是 https 地址（不带凭证、query、hash），长度 1..${PROXY_MAX_LENGTH}；路径中的 \`..\`（含 %2e%2e 编码）由 URL 解析归一化。
  - 公共加速实例是第三方服务，可用性无保证；私有仓库请自建代理，且不要把 Token 写进 URL。
  - 详细原理与自建方案见 docs/GIT_ACCELERATION.md。
`;

/**
 * 归一化加速代理前缀：仅接受 https 前缀地址。
 * 规则（与 src/lib/update-route.ts 的 normalizeProxyPrefix 完全一致）：
 * trim 后长度 1..256；`https://` 后紧跟主机名首字符；可被 URL 解析；protocol === 'https:'；
 * 无内嵌凭证；无 query / hash；hostname 非空；结果 `origin + pathname` 且以 `/` 结尾，长度 <= 256。
 * 路径按 URL 规则归一化：普通 `..` 与百分号编码形式（如 `%2e%2e`）会被 URL 解析消解，不会保留为穿越路径；
 * 解析后 pathname 仍含 `..` 段时直接拒绝（纵深防御）。非法 → null。
 * @param {unknown} raw 用户输入的前缀
 * @returns {string|null} 归一化后的前缀，非法时为 null
 */
export function normalizeProxyPrefix(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > PROXY_MAX_LENGTH) return null;
  // 严格前缀：`https://` 后必须紧跟主机名首字符（拒绝 `https:///path` 这类空 authority 写法）
  if (!/^https:\/\/[^/?#\s]/i.test(trimmed)) return null;
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') return null;
  if (parsed.username !== '' || parsed.password !== '') return null;
  if (parsed.search !== '' || parsed.hash !== '') return null;
  if (parsed.hostname === '') return null;
  // 纵深防御：URL 解析已归一化普通 `..` 与 `%2e%2e` 形式，这里再拒绝解析结果中残留的 `..` 段
  if (parsed.pathname.split('/').includes('..')) return null;
  const origin = parsed.origin;
  if (typeof origin !== 'string' || !origin.startsWith('https://')) return null;
  let prefix = `${origin}${parsed.pathname}`;
  if (!prefix.endsWith('/')) prefix += '/';
  if (prefix.length > PROXY_MAX_LENGTH) return null;
  return prefix;
}

/**
 * 按 insteadOf 语义重写一个拉取地址：`${前缀}${githubUrl}`。
 * 只接受以 `https://github.com/` 开头的 https 地址。
 * @param {unknown} url 原始 GitHub https 地址
 * @param {unknown} prefix 代理前缀
 * @returns {string|null} 重写后的地址；入参非法时 null
 */
export function rewriteFetchUrl(url, prefix) {
  if (typeof url !== 'string') return null;
  const raw = url.trim();
  if (raw.length === 0 || raw.length > 2048) return null;
  if (!/^https:\/\/github\.com\//i.test(raw)) return null;
  const normalized = normalizeProxyPrefix(prefix);
  if (normalized === null) return null;
  return `${normalized}${raw}`;
}

/**
 * 解析仓库输入：`https://github.com/<owner>/<repo>(.git)?(子路径|尾斜杠)?` 或 `<owner>/<repo>`。
 * 多余子路径（如 /tree/main）会被忽略，只取前两段；仓库名末尾的 `.git` 会被去掉。
 * @param {unknown} input 用户输入的仓库地址或简写
 * @returns {{ owner: string, repo: string, canonicalUrl: string }|null} 解析结果；非法时 null
 */
export function parseRepoSpec(input) {
  if (typeof input !== 'string') return null;
  const raw = input.trim();
  if (raw.length === 0 || raw.length > 512) return null;
  let owner = '';
  let repo = '';
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) {
    // 完整 URL：只接受 https://github.com/<owner>/<repo>...
    let parsed;
    try {
      parsed = new URL(raw);
    } catch {
      return null;
    }
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username !== '' || parsed.password !== '') return null;
    if (parsed.hostname.toLowerCase() !== 'github.com') return null;
    const segments = parsed.pathname.split('/').filter((s) => s !== '');
    if (segments.length < 2) return null;
    owner = segments[0];
    repo = segments[1];
  } else {
    // owner/repo 简写：拒绝 git@host:owner/repo 与任何带 @ / : 的写法
    if (raw.includes('@') || raw.includes(':')) return null;
    const segments = raw.replace(/\/+$/, '').split('/');
    if (segments.length !== 2) return null;
    owner = segments[0];
    repo = segments[1];
  }
  if (repo.toLowerCase().endsWith('.git')) repo = repo.slice(0, -4);
  if (!OWNER_RE.test(owner) || !REPO_RE.test(repo)) return null;
  if (repo === '.' || repo === '..') return null;
  return { owner, repo, canonicalUrl: `${GITHUB_HTTPS_PREFIX}${owner}/${repo}.git` };
}

/**
 * 构造一次性经代理克隆的地址：`<前缀>https://github.com/<owner>/<repo>.git`。
 * @param {unknown} input 仓库地址或 owner/repo
 * @param {unknown} prefix 代理前缀
 * @returns {string|null} 克隆地址；入参非法时 null
 */
export function buildProxyCloneUrl(input, prefix) {
  const normalized = normalizeProxyPrefix(prefix);
  if (normalized === null) return null;
  const spec = parseRepoSpec(input);
  if (spec === null) return null;
  return `${normalized}${spec.canonicalUrl}`;
}

/**
 * 为无法解析的仓库输入给出中文原因（用于 clone 的错误提示）。
 * @param {unknown} input 用户输入的仓库地址
 * @returns {string} 中文错误说明
 */
export function describeCloneInputError(input) {
  const raw = typeof input === 'string' ? input.trim() : '';
  if (raw === '') return '缺少仓库地址：请提供 https://github.com/<owner>/<repo> 或 <owner>/<repo>。';
  if (/^git@/i.test(raw)) {
    return `不支持 SSH 地址：${raw}。加速代理只处理 https 地址，SSH 请直接使用 git clone。`;
  }
  if (/^(ssh|git):\/\//i.test(raw)) {
    return `不支持该协议：${raw}。只支持 https://github.com/<owner>/<repo> 或 <owner>/<repo>。`;
  }
  if (/^http:\/\//i.test(raw)) {
    return `不支持 http 地址：${raw}。请改用 https://github.com/<owner>/<repo>。`;
  }
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) {
    let host = '';
    try {
      host = new URL(raw).hostname;
    } catch {
      host = '';
    }
    if (host.toLowerCase() !== 'github.com') {
      return `只支持 github.com 域名，收到的是：${host === '' ? '（无法解析）' : host}（${raw}）。`;
    }
    return `无法从地址解析出 owner/repo：${raw}。请使用 https://github.com/<owner>/<repo>。`;
  }
  return `无法识别仓库地址：${raw}。请使用 https://github.com/<owner>/<repo> 或 <owner>/<repo>。`;
}

/**
 * 解析 `git config --get-regexp '^url\.'` 的输出，只保留 insteadOf / pushInsteadOf 两类键。
 * 键名（变量部分）大小写不敏感、子段（subsection，即 url.<subsection>.<variable> 中间那段）大小写敏感。
 * @param {unknown} rawOutput git 命令的标准输出
 * @returns {Array<{ key: string, subsection: string, variable: string, value: string }>} 条目列表
 */
export function parseUrlEntries(rawOutput) {
  const entries = [];
  if (typeof rawOutput !== 'string' || rawOutput.length === 0) return entries;
  for (const line of rawOutput.split(/\r?\n/)) {
    const text = line.trim();
    if (text === '') continue;
    const spaceAt = text.search(/\s/);
    const key = spaceAt === -1 ? text : text.slice(0, spaceAt);
    const value = spaceAt === -1 ? '' : text.slice(spaceAt).trim();
    if (!/^url\./i.test(key)) continue;
    const lastDot = key.lastIndexOf('.');
    if (lastDot <= 'url.'.length - 1) continue;
    const variable = key.slice(lastDot + 1).toLowerCase();
    const subsection = key.slice('url.'.length, lastDot);
    if (variable !== VARIABLE_INSTEAD_OF && variable !== VARIABLE_PUSH_INSTEAD_OF) continue;
    entries.push({
      key,
      subsection,
      variable: variable === VARIABLE_INSTEAD_OF ? 'insteadOf' : 'pushInsteadOf',
      value,
    });
  }
  return entries;
}

/**
 * 判断条目是否为「https://github.com/ 拉取走代理」的 insteadOf 配置。
 * 形如 url."<前缀>https://github.com/".insteadOf = "https://github.com/"。
 * @param {{ subsection: string, variable: string, value: string }} entry 配置条目
 * @returns {boolean} 是否命中
 */
function isFetchProxyEntry(entry) {
  if (entry.variable !== 'insteadOf') return false;
  if (entry.value !== GITHUB_HTTPS_PREFIX) return false;
  return entry.subsection.endsWith(GITHUB_HTTPS_PREFIX) && entry.subsection !== GITHUB_HTTPS_PREFIX;
}

/**
 * 判断条目是否为「push 直连 GitHub」的 pushInsteadOf 配置。
 * 形如 url."https://github.com/".pushInsteadOf = "https://github.com/"。
 * @param {{ subsection: string, variable: string, value: string }} entry 配置条目
 * @returns {boolean} 是否命中
 */
function isPushDirectEntry(entry) {
  if (entry.variable !== 'pushInsteadOf') return false;
  if (entry.value !== GITHUB_HTTPS_PREFIX) return false;
  return entry.subsection === GITHUB_HTTPS_PREFIX;
}

/**
 * 汇总配置条目为状态对象（status 的人类可读输出与 --json 输出共用）。
 * entries 顺序即优先级：靠前者优先；调用方按「global → local」排列（与 git 实测一致：
 * 全局与仓库级同时存在「值相同、前缀不同」的 insteadOf 时，先读到的全局条目生效）。
 * @param {Array<{ key: string, subsection: string, variable: string, value: string }>} entries 配置条目
 * @returns {{ configured: boolean, fetchPrefix: string|null, pushDirect: boolean, entries: Array<object> }} 状态
 */
export function summarizeConfig(entries) {
  const list = Array.isArray(entries) ? entries : [];
  let fetchPrefix = null;
  let pushDirect = false;
  for (const entry of list) {
    if (fetchPrefix === null && isFetchProxyEntry(entry)) {
      fetchPrefix = entry.subsection.slice(0, -GITHUB_HTTPS_PREFIX.length);
    }
    if (!pushDirect && isPushDirectEntry(entry)) pushDirect = true;
  }
  return { configured: fetchPrefix !== null, fetchPrefix, pushDirect, entries: list };
}

/**
 * 解析命令行参数（纯函数，不触碰进程状态）。
 * @param {string[]} argv 脚本参数（不含 node 与脚本路径）
 * @returns {{ command: string, proxy: string, scope: string, dryRun: boolean, json: boolean,
 *            repo: string|null, dir: string|null, depth: string|null, branch: string|null,
 *            error: string|null }} 解析结果；error 非空表示用法错误
 */
export function parseArgs(argv) {
  const result = {
    command: 'help',
    proxy: DEFAULT_PROXY_PREFIX,
    scope: 'global',
    dryRun: false,
    json: false,
    repo: null,
    dir: null,
    depth: null,
    branch: null,
    error: null,
  };
  const list = Array.isArray(argv) ? argv.map((v) => String(v)) : [];
  if (list.length === 0) return result;

  const positionals = [];
  for (let i = 0; i < list.length; i += 1) {
    const arg = list[i];
    if (arg === '--help' || arg === '-h') {
      result.command = 'help';
      return result;
    }
    if (arg === '--dry-run') {
      result.dryRun = true;
      continue;
    }
    if (arg === '--json') {
      result.json = true;
      continue;
    }
    if (arg === '--proxy' || arg.startsWith('--proxy=')) {
      const read = readOptionValue(list, i, '--proxy');
      if (read.value === null) return withError(result, '--proxy 需要一个加速代理前缀，例如 https://gh-proxy.com/');
      result.proxy = read.value;
      i = read.next;
      continue;
    }
    if (arg === '--scope' || arg.startsWith('--scope=')) {
      const read = readOptionValue(list, i, '--scope');
      if (read.value === null) return withError(result, '--scope 需要一个值：global 或 local');
      result.scope = read.value;
      i = read.next;
      continue;
    }
    if (arg === '--dir' || arg.startsWith('--dir=')) {
      const read = readOptionValue(list, i, '--dir');
      if (read.value === null || read.value.trim() === '') return withError(result, '--dir 需要一个目标目录');
      if (read.value.startsWith('-')) return withError(result, `--dir 的值不能以 - 开头（会被 git 当作选项）：${read.value}`);
      result.dir = read.value;
      i = read.next;
      continue;
    }
    if (arg === '--depth' || arg.startsWith('--depth=')) {
      const read = readOptionValue(list, i, '--depth');
      if (read.value === null) return withError(result, '--depth 需要一个正整数，例如 --depth 1');
      result.depth = read.value;
      i = read.next;
      continue;
    }
    if (arg === '--branch' || arg.startsWith('--branch=')) {
      const read = readOptionValue(list, i, '--branch');
      if (read.value === null || read.value.trim() === '') return withError(result, '--branch 需要一个分支名');
      if (read.value.startsWith('-')) return withError(result, `--branch 的值不能以 - 开头（会被 git 当作选项）：${read.value}`);
      result.branch = read.value;
      i = read.next;
      continue;
    }
    if (arg.startsWith('-')) return withError(result, `未知参数：${arg}`);
    positionals.push(arg);
  }

  const [command, ...rest] = positionals;
  if (command === undefined) {
    result.command = 'help';
    return result;
  }
  if (!COMMANDS.has(command)) return withError(result, `未知命令：${command}（可用：setup / unset / status / clone）`);
  result.command = command;

  if (command === 'clone') {
    if (rest.length === 0) return withError(result, 'clone 缺少仓库地址：请提供 https://github.com/<owner>/<repo> 或 <owner>/<repo>');
    if (rest.length > 1) return withError(result, `clone 只接受一个仓库地址，多余的参数：${rest.slice(1).join(' ')}`);
    result.repo = rest[0];
  } else if (rest.length > 0) {
    return withError(result, `${command} 不接受多余的位置参数：${rest.join(' ')}`);
  }

  if (result.scope !== 'global' && result.scope !== 'local') {
    return withError(result, `--scope 只能是 global 或 local，收到：${result.scope}`);
  }
  if (result.depth !== null && !/^[1-9]\d{0,5}$/.test(result.depth)) {
    return withError(result, `--depth 需为正整数，收到：${result.depth}`);
  }
  const normalizedProxy = normalizeProxyPrefix(result.proxy);
  if (normalizedProxy === null) {
    return withError(result, `加速代理前缀不合法：${result.proxy}（需 https 地址，不带凭证 / query / hash，长度 1..${PROXY_MAX_LENGTH}；路径按 URL 规则归一化）`);
  }
  result.proxy = normalizedProxy;
  return result;
}

/**
 * 把用法错误写入结果对象（保留已解析出的字段）。
 * @param {object} result parseArgs 的结果对象
 * @param {string} message 中文错误说明
 * @returns {object} 带 error 的结果对象
 */
function withError(result, message) {
  result.error = message;
  return result;
}

/**
 * 读取 `--name value` 或 `--name=value` 形式的值。
 * @param {string[]} list 参数数组
 * @param {number} index 当前参数下标
 * @param {string} name 参数名（含 --）
 * @returns {{ value: string|null, next: number }} 值与下一个待处理下标
 */
function readOptionValue(list, index, name) {
  const arg = list[index];
  const eq = arg.indexOf('=');
  if (eq !== -1) {
    const value = arg.slice(eq + 1);
    return { value: value === '' ? null : value, next: index };
  }
  const next = list[index + 1];
  if (next === undefined || next.startsWith('-')) return { value: null, next: index };
  return { value: next, next: index + 1 };
}

/** 日志前缀。 */
function log(message) {
  console.log(`[starCheck][git-accelerate] ${message}`);
}

/** 错误前缀（输出到 stderr）。 */
function warn(message) {
  console.error(`[starCheck][git-accelerate] ${message}`);
}

/**
 * 组装 git config 参数（统一带上作用域开关）。
 * @param {string} scope global 或 local
 * @param {string[]} rest 其余参数
 * @returns {string[]} 传给 git 的完整参数数组
 */
function gitConfigArgs(scope, rest) {
  return ['config', scope === 'local' ? '--local' : '--global', ...rest];
}

/**
 * 执行 git 命令（捕获输出，不继承 stdio）。
 * @param {string[]} args git 参数
 * @returns {{ status: number, stdout: string, stderr: string, missing: boolean }} 执行结果
 */
function runGit(args) {
  const res = spawnSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  if (res.error) {
    const code = /** @type {{ code?: string }} */ (res.error).code;
    if (code === 'ENOENT') return { status: -1, stdout: '', stderr: '', missing: true };
    return { status: -1, stdout: '', stderr: String(res.error.message), missing: false };
  }
  return { status: res.status === null ? -1 : res.status, stdout: res.stdout ?? '', stderr: res.stderr ?? '', missing: false };
}

/**
 * 确认当前目录在 git 仓库内（--scope local 的前提）。
 * @returns {boolean} 是否在仓库内
 */
function isInsideGitRepo() {
  const res = runGit(['rev-parse', '--git-dir']);
  return !res.missing && res.status === 0;
}

/**
 * 读取某个作用域下的 url.* insteadOf / pushInsteadOf 条目。
 * @param {string} scope global 或 local
 * @returns {{ entries: Array<object>, error: string|null }} 条目与错误信息
 */
function readUrlEntries(scope) {
  const res = runGit(gitConfigArgs(scope, ['--get-regexp', '^url\\.']));
  if (res.missing) return { entries: [], error: '未找到 git 命令，请先安装 Git 并确保它在 PATH 中。' };
  // 退出码 1 = 没有任何匹配项（正常情况）
  if (res.status === 1 && res.stderr.trim() === '') return { entries: [], error: null };
  if (res.status !== 0) {
    return { entries: [], error: `读取 git 配置失败（退出码 ${res.status}）：${res.stderr.trim() || '未知错误'}` };
  }
  return { entries: parseUrlEntries(res.stdout), error: null };
}

/**
 * 打印将要执行 / 已执行的 git config 命令。
 * @param {string[]} args git 参数
 * @returns {string} 便于阅读的命令行
 */
function formatGitCommand(args) {
  return `git ${args.map((a) => (/[\s"']/.test(a) ? JSON.stringify(a) : a)).join(' ')}`;
}

/**
 * setup 子命令：写入两条 url 重写配置。
 * 写入前先清理本脚本此前写入的 fetch 代理条目（如换用 --proxy 时的旧前缀），并检测会与本次写入
 * 竞争的其它 insteadOf 规则（如用户自配的 url.ssh://git@github.com/.insteadOf = https://github.com/）；
 * 写入后用 `git ls-remote --get-url` 离线自检实际生效结果，不符则告警并以退出码 1 结束。
 * @param {object} options parseArgs 的结果
 * @returns {number} 退出码
 */
function runSetup(options) {
  const { proxy, scope, dryRun } = options;
  if (scope === 'local' && !isInsideGitRepo()) {
    warn('--scope local 只能在 git 仓库内执行（当前目录不在任何 git 仓库中）。');
    return EXIT_USAGE;
  }
  const scopeFlag = scope === 'local' ? '--local' : '--global';
  const scopeLabel = scope === 'local' ? '仓库级（local）' : '全局（global）';

  const { entries, error } = readUrlEntries(scope);
  if (error !== null) {
    warn(error);
    return EXIT_GIT_FAILED;
  }

  const fetchSubsection = `${proxy}${GITHUB_HTTPS_PREFIX}`;
  const fetchKey = `url.${fetchSubsection}.insteadOf`;
  const pushKey = `url.${GITHUB_HTTPS_PREFIX}.pushInsteadOf`;

  // 之前写入的 fetch 代理条目（同一作用域内、value 为 https://github.com/ 且 subsection 形如
  // `<其它前缀>https://github.com/`）：切换到新前缀前先删除，避免旧条目残留并继续参与匹配；
  // 只处理这类代理条目，不碰用户其它 url.* 配置。
  const staleFetchEntries = entries.filter((e) => isFetchProxyEntry(e) && e.subsection !== fetchSubsection);

  // 冲突检测：任何同样把 `https://github.com/` 改写到其它地址的 insteadOf 规则（如
  // `url.ssh://git@github.com/.insteadOf = https://github.com/`）都会与本次写入竞争，git 对同值
  // 多条规则的选择不确定，可能导致加速完全不生效 → 拒绝写入并提示先手动移除。
  const conflicts = entries.filter(
    (e) =>
      e.variable === 'insteadOf' &&
      e.value === GITHUB_HTTPS_PREFIX &&
      e.subsection !== fetchSubsection &&
      !staleFetchEntries.includes(e),
  );
  if (conflicts.length > 0) {
    warn('检测到与本次加速配置冲突的 git insteadOf 规则（同样把 https://github.com/ 重写到其它地址）：');
    for (const c of conflicts) console.error(`  ${c.key} = ${c.value}`);
    warn(`请先用 \`git config ${scopeFlag} --unset-all <上面的键>\` 移除这些规则（或手动调整）后重试；本次未写入任何配置。`);
    return EXIT_GIT_FAILED;
  }

  const plans = [
    ...staleFetchEntries.map((e) => gitConfigArgs(scope, ['--unset-all', e.key])),
    gitConfigArgs(scope, ['--replace-all', fetchKey, GITHUB_HTTPS_PREFIX]),
    gitConfigArgs(scope, ['--replace-all', pushKey, GITHUB_HTTPS_PREFIX]),
  ];

  if (dryRun) {
    log(`--dry-run：以下 ${plans.length} 条 git 命令不会执行（作用域 ${scope}）`);
    if (staleFetchEntries.length > 0) {
      log(`将先移除 ${staleFetchEntries.length} 条旧的代理配置：`);
      for (const e of staleFetchEntries) console.log(`  ${e.key} = ${e.value}`);
    }
    for (const args of plans) console.log(`  ${formatGitCommand(args)}`);
    return EXIT_OK;
  }

  for (const entry of staleFetchEntries) {
    const res = runGit(gitConfigArgs(scope, ['--unset-all', entry.key]));
    if (res.missing) {
      warn('未找到 git 命令，请先安装 Git 并确保它在 PATH 中。');
      return EXIT_GIT_FAILED;
    }
    // 退出码 5 = 键不存在（并发或重复执行时忽略）
    if (res.status !== 0 && res.status !== 5) {
      warn(`移除旧代理配置失败（退出码 ${res.status}）：${res.stderr.trim() || entry.key}`);
      return EXIT_GIT_FAILED;
    }
    log(`已移除旧代理配置：${entry.key} = ${entry.value}`);
  }

  for (const args of plans.slice(staleFetchEntries.length)) {
    const res = runGit(args);
    if (res.missing) {
      warn('未找到 git 命令，请先安装 Git 并确保它在 PATH 中。');
      return EXIT_GIT_FAILED;
    }
    if (res.status !== 0) {
      warn(`写入 git 配置失败（退出码 ${res.status}）：${res.stderr.trim() || formatGitCommand(args)}`);
      return EXIT_GIT_FAILED;
    }
  }

  log(`已写入${scopeLabel}git 配置：`);
  console.log(`  ${fetchKey} = ${GITHUB_HTTPS_PREFIX}`);
  console.log(`  ${pushKey} = ${GITHUB_HTTPS_PREFIX}`);
  log(`拉取（fetch / clone / pull）：${GITHUB_HTTPS_PREFIX} → ${proxy}${GITHUB_HTTPS_PREFIX}`);
  log(`推送（push）：保持直连 ${GITHUB_HTTPS_PREFIX}`);

  // 写后离线自检：git 实际会把 https://github.com/ASlien/starCheck.git 解析成什么
  const expected = `${proxy}${SELF_CHECK_URL}`;
  const check = runGit(['ls-remote', '--get-url', SELF_CHECK_URL]);
  if (check.missing) {
    warn('未找到 git 命令，请先安装 Git 并确保它在 PATH 中。');
    return EXIT_GIT_FAILED;
  }
  const actual = check.stdout.trim();
  if (check.status !== 0 || actual !== expected) {
    warn(`写入后自检未通过：${SELF_CHECK_URL} 实际解析为 ${actual === '' ? '（无输出）' : actual}，期望 ${expected}。`);
    warn(`可能被其它 url.* 配置覆盖（如仓库级 local 配置或其它 insteadOf 规则），请执行 \`git config --get-regexp "^url\\."\` 检查并清理后重试。`);
    return EXIT_GIT_FAILED;
  }
  log(`自检通过：${SELF_CHECK_URL} → ${expected}`);
  log('还原请执行：node scripts/git-accelerate.mjs unset' + (scope === 'local' ? ' --scope local' : ''));
  return EXIT_OK;
}

/**
 * unset 子命令：删除 starCheck 写入的两类配置。
 * @param {object} options parseArgs 的结果
 * @returns {number} 退出码
 */
function runUnset(options) {
  const { scope, dryRun } = options;
  if (scope === 'local' && !isInsideGitRepo()) {
    warn('--scope local 只能在 git 仓库内执行（当前目录不在任何 git 仓库中）。');
    return EXIT_USAGE;
  }
  const { entries, error } = readUrlEntries(scope);
  if (error !== null) {
    warn(error);
    return EXIT_GIT_FAILED;
  }
  const targets = entries.filter((e) => isFetchProxyEntry(e) || isPushDirectEntry(e));
  if (targets.length === 0) {
    log(`未发现 starCheck 写入的 ${scope === 'local' ? '仓库级' : '全局'} git 加速配置，无需还原。`);
    return EXIT_OK;
  }
  if (dryRun) {
    log(`--dry-run：以下 ${targets.length} 条配置不会被删除（作用域 ${scope}）`);
    for (const entry of targets) console.log(`  ${entry.key} = ${entry.value}`);
    return EXIT_OK;
  }
  let removed = 0;
  for (const entry of targets) {
    const res = runGit(gitConfigArgs(scope, ['--unset-all', entry.key]));
    if (res.missing) {
      warn('未找到 git 命令，请先安装 Git 并确保它在 PATH 中。');
      return EXIT_GIT_FAILED;
    }
    // 退出码 5 = 键不存在（并发或重复执行时忽略）
    if (res.status === 0) {
      removed += 1;
      console.log(`  已删除：${entry.key} = ${entry.value}`);
    } else if (res.status !== 5) {
      warn(`删除 git 配置失败（退出码 ${res.status}）：${res.stderr.trim() || entry.key}`);
      return EXIT_GIT_FAILED;
    }
  }
  log(`已还原 ${removed} 条${scope === 'local' ? '仓库级' : '全局'} git 配置，https://github.com/ 恢复直连。`);
  return EXIT_OK;
}

/**
 * status 子命令：展示当前配置。
 * @param {object} options parseArgs 的结果
 * @returns {number} 退出码
 */
function runStatus(options) {
  const globalRead = readUrlEntries('global');
  if (globalRead.error !== null) {
    warn(globalRead.error);
    return EXIT_GIT_FAILED;
  }
  const entries = [...globalRead.entries];
  if (isInsideGitRepo()) {
    const localRead = readUrlEntries('local');
    if (localRead.error !== null) {
      warn(localRead.error);
      return EXIT_GIT_FAILED;
    }
    entries.push(...localRead.entries);
  }
  const summary = summarizeConfig(entries);
  if (options.json) {
    console.log(JSON.stringify(summary, null, 2));
    return EXIT_OK;
  }
  log('当前 git 加速配置：');
  if (!summary.configured) {
    console.log(`  拉取（fetch / clone / pull）：未配置加速，直连 ${GITHUB_HTTPS_PREFIX}`);
  } else {
    console.log(`  拉取（fetch / clone / pull）：${GITHUB_HTTPS_PREFIX} → ${summary.fetchPrefix}${GITHUB_HTTPS_PREFIX}`);
  }
  console.log(`  推送（push）：${summary.pushDirect ? `直连 ${GITHUB_HTTPS_PREFIX}（pushInsteadOf 已生效）` : `未设置直连规则（可能被 insteadOf 一并改写，建议执行 setup）`}`);
  if (summary.entries.length === 0) {
    console.log('  相关 url.* 配置条目：无');
  } else {
    console.log(`  相关 url.* 配置条目（${summary.entries.length} 条）：`);
    for (const entry of summary.entries) console.log(`    ${entry.key} = ${entry.value}`);
  }
  return EXIT_OK;
}

/**
 * clone 子命令：一次性经代理克隆，不改动 git 配置。
 * @param {object} options parseArgs 的结果
 * @returns {number} 退出码
 */
function runClone(options) {
  const { repo, proxy, dir, depth, branch, dryRun } = options;
  const target = buildProxyCloneUrl(repo, proxy);
  if (target === null) {
    warn(describeCloneInputError(repo));
    return EXIT_USAGE;
  }
  const args = ['clone'];
  if (depth !== null) args.push('--depth', String(depth));
  if (branch !== null) args.push('--branch', branch);
  args.push(target);
  if (dir !== null) args.push(dir);

  if (dryRun) {
    log('--dry-run：以下 git 命令不会执行');
    console.log(`  ${formatGitCommand(args)}`);
    return EXIT_OK;
  }
  log(`经代理克隆：${target}`);
  const res = spawnSync('git', args, { stdio: 'inherit', windowsHide: true });
  if (res.error) {
    const code = /** @type {{ code?: string }} */ (res.error).code;
    warn(code === 'ENOENT' ? '未找到 git 命令，请先安装 Git 并确保它在 PATH 中。' : `执行 git clone 失败：${res.error.message}`);
    return EXIT_GIT_FAILED;
  }
  if (res.status !== 0) {
    warn(`git clone 失败（退出码 ${res.status === null ? '未知' : res.status}）。`);
    return res.status === null ? EXIT_GIT_FAILED : res.status;
  }
  return EXIT_OK;
}

/**
 * 打印帮助。
 * @returns {number} 退出码
 */
function runHelp() {
  console.log(HELP_TEXT);
  return EXIT_OK;
}

/**
 * CLI 入口：解析参数并分派子命令。
 * @param {string[]} argv 脚本参数（不含 node 与脚本路径）
 * @returns {number} 退出码
 */
export function main(argv) {
  const options = parseArgs(argv);
  if (options.error !== null) {
    warn(options.error);
    warn('使用 --help 查看用法。');
    return EXIT_USAGE;
  }
  switch (options.command) {
    case 'setup':
      return runSetup(options);
    case 'unset':
      return runUnset(options);
    case 'status':
      return runStatus(options);
    case 'clone':
      return runClone(options);
    case 'help':
    default:
      return runHelp();
  }
}

/**
 * 判断当前模块是否被直接执行（被 import 时不运行 CLI）。
 * 用 fileURLToPath 解析自身路径，避免 Windows 下盘符 / 大小写 / 中文路径比较失败。
 * @returns {boolean} 是否直接执行
 */
function isDirectExecution() {
  const entry = process.argv[1];
  if (typeof entry !== 'string' || entry === '') return false;
  try {
    const selfPath = path.resolve(fileURLToPath(import.meta.url));
    const entryPath = path.resolve(entry);
    if (process.platform === 'win32') return selfPath.toLowerCase() === entryPath.toLowerCase();
    return selfPath === entryPath;
  } catch {
    return false;
  }
}

if (isDirectExecution()) {
  process.exitCode = main(process.argv.slice(2));
}
