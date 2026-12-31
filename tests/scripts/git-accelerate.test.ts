// @vitest-environment node
/**
 * v1.1.5：git 拉取加速脚本（scripts/git-accelerate.mjs）测试。
 *
 * 覆盖两类：
 *  1) 纯函数（前缀归一化 / 克隆地址构造 / 参数解析 / 配置条目汇总）——零 IO、零网络；
 *  2) CLI 集成——子进程执行脚本，全部 git 操作都指向 os.tmpdir() 下的临时
 *     GIT_CONFIG_GLOBAL 文件（并置 GIT_CONFIG_NOSYSTEM=1），绝不读写用户真实全局 git 配置，
 *     也不发起任何真实网络请求（clone 只用 --dry-run 或非法地址分支）。
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCRIPT = path.join(ROOT, 'scripts', 'git-accelerate.mjs');

/** 代理前缀归一化结果类型（与脚本导出一致）。 */
type Prefix = string | null;

/** 配置条目。 */
interface UrlEntry {
  key: string;
  subsection: string;
  variable: string;
  value: string;
}

/** 配置状态汇总。 */
interface ConfigSummary {
  configured: boolean;
  fetchPrefix: Prefix;
  pushDirect: boolean;
  entries: UrlEntry[];
}

/** 脚本导出面（.mjs 无类型声明，这里显式收窄以便 typecheck 通过）。 */
interface AccelerateModule {
  DEFAULT_PROXY_PREFIX: string;
  GITHUB_HTTPS_PREFIX: string;
  PROXY_MAX_LENGTH: number;
  normalizeProxyPrefix: (raw: unknown) => Prefix;
  rewriteFetchUrl: (url: unknown, prefix: unknown) => Prefix;
  parseRepoSpec: (input: unknown) => { owner: string; repo: string; canonicalUrl: string } | null;
  buildProxyCloneUrl: (input: unknown, prefix: unknown) => Prefix;
  describeCloneInputError: (input: unknown) => string;
  parseUrlEntries: (raw: unknown) => UrlEntry[];
  summarizeConfig: (entries: UrlEntry[]) => ConfigSummary;
  parseArgs: (argv: string[]) => {
    command: string;
    proxy: string;
    scope: string;
    dryRun: boolean;
    json: boolean;
    repo: string | null;
    dir: string | null;
    depth: string | null;
    branch: string | null;
    error: string | null;
  };
  main: (argv: string[]) => number;
}

let mod: AccelerateModule;

beforeAll(async () => {
  const href = pathToFileURL(SCRIPT).href;
  // 动态 import：.mjs 无类型声明；vite-ignore 避免打包期静态分析
  const loaded = (await import(/* @vite-ignore */ href)) as unknown as AccelerateModule;
  mod = loaded;
});

/** 临时工作目录与临时全局 git 配置（每个用例独立，afterEach 清理）。 */
let tempDir = '';
let globalConfig = '';

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'starcheck-gitaccel-'));
  globalConfig = path.join(tempDir, 'gitconfig');
  fs.writeFileSync(globalConfig, '', 'utf8');
});

afterEach(() => {
  if (tempDir !== '') {
    fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 3 });
  }
  tempDir = '';
  globalConfig = '';
});

/** 构造子进程环境：全局配置指向临时文件，禁用系统配置与交互提示。 */
function isolatedEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    ...process.env,
    GIT_CONFIG_GLOBAL: globalConfig,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_TERMINAL_PROMPT: '0',
    ...extra,
  };
}

/** 在隔离环境里执行 git。 */
function git(args: string[], cwd: string = tempDir) {
  const res = spawnSync('git', args, { cwd, encoding: 'utf8', env: isolatedEnv(), windowsHide: true });
  return { status: res.status ?? -1, stdout: res.stdout ?? '', stderr: res.stderr ?? '' };
}

/** 在隔离环境里执行脚本。 */
function runCli(args: string[], cwd: string = tempDir) {
  const res = spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd,
    encoding: 'utf8',
    env: isolatedEnv(),
    windowsHide: true,
  });
  return { status: res.status ?? -1, stdout: res.stdout ?? '', stderr: res.stderr ?? '' };
}

/** 读取临时全局配置里的 url.* 行（无匹配时 git 退出码为 1）。 */
function urlLines(): string[] {
  const res = git(['config', '--global', '--get-regexp', '^url\\.']);
  if (res.status !== 0) return [];
  return res.stdout.split(/\r?\n/).map((s) => s.trim()).filter((s) => s !== '');
}

/** 在临时目录里新建一个带 https 远端 origin 的空仓库，返回其路径。 */
function makeRepoWithOrigin(remoteUrl = 'https://github.com/ASlien/starCheck.git'): string {
  const repoDir = path.join(tempDir, 'repo');
  fs.mkdirSync(repoDir, { recursive: true });
  git(['init', '-q', '.'], repoDir);
  git(['remote', 'add', 'origin', remoteUrl], repoDir);
  return repoDir;
}

const FETCH_KEY = 'url.https://gh-proxy.com/https://github.com/.insteadof https://github.com/';
const PUSH_KEY = 'url.https://github.com/.pushinsteadof https://github.com/';

describe('git-accelerate 常量', () => {
  it('默认前缀与 GitHub 前缀和 update-route 保持一致', () => {
    expect(mod.DEFAULT_PROXY_PREFIX).toBe('https://gh-proxy.com/');
    expect(mod.GITHUB_HTTPS_PREFIX).toBe('https://github.com/');
    expect(mod.PROXY_MAX_LENGTH).toBe(256);
    // 默认前缀自身必须合法且保持原样
    expect(mod.normalizeProxyPrefix(mod.DEFAULT_PROXY_PREFIX)).toBe(mod.DEFAULT_PROXY_PREFIX);
  });
});

describe('git-accelerate.normalizeProxyPrefix', () => {
  it('合法前缀：补尾斜杠、保留路径与端口、去首尾空白', () => {
    expect(mod.normalizeProxyPrefix('https://gh-proxy.com')).toBe('https://gh-proxy.com/');
    expect(mod.normalizeProxyPrefix('  https://gh-proxy.com/  ')).toBe('https://gh-proxy.com/');
    expect(mod.normalizeProxyPrefix('https://gh-proxy.org/')).toBe('https://gh-proxy.org/');
    expect(mod.normalizeProxyPrefix('https://proxy.example.com/gh')).toBe('https://proxy.example.com/gh/');
    expect(mod.normalizeProxyPrefix('https://proxy.example.com:8443/gh/')).toBe('https://proxy.example.com:8443/gh/');
    expect(mod.normalizeProxyPrefix('HTTPS://GH-PROXY.COM/')).toBe('https://gh-proxy.com/');
    // 含 .. 的输入由 URL 解析归一化（.. 段被消除），因此不会被当作路径穿越保留下来
    expect(mod.normalizeProxyPrefix('https://gh-proxy.com/a/../b/')).toBe('https://gh-proxy.com/b/');
  });

  it('拒绝非 https、凭证、query、hash、.. 段、空串与超长', () => {
    expect(mod.normalizeProxyPrefix('http://gh-proxy.com/')).toBeNull();
    expect(mod.normalizeProxyPrefix('ftp://gh-proxy.com/')).toBeNull();
    expect(mod.normalizeProxyPrefix('https://user:pass@gh-proxy.com/')).toBeNull();
    expect(mod.normalizeProxyPrefix('https://user@gh-proxy.com/')).toBeNull();
    expect(mod.normalizeProxyPrefix('https://gh-proxy.com/?a=1')).toBeNull();
    expect(mod.normalizeProxyPrefix('https://gh-proxy.com/#frag')).toBeNull();
    expect(mod.normalizeProxyPrefix('')).toBeNull();
    expect(mod.normalizeProxyPrefix('   ')).toBeNull();
    expect(mod.normalizeProxyPrefix('gh-proxy.com')).toBeNull();
    expect(mod.normalizeProxyPrefix('https:///path')).toBeNull();
    expect(mod.normalizeProxyPrefix(null)).toBeNull();
    expect(mod.normalizeProxyPrefix(undefined)).toBeNull();
    expect(mod.normalizeProxyPrefix(123)).toBeNull();
    const longTail = 'a'.repeat(mod.PROXY_MAX_LENGTH);
    expect(mod.normalizeProxyPrefix(`https://gh-proxy.com/${longTail}`)).toBeNull();
  });
});

describe('git-accelerate.rewriteFetchUrl', () => {
  it('按 insteadOf 语义把 github 拉取地址前置代理前缀', () => {
    expect(mod.rewriteFetchUrl('https://github.com/ASlien/starCheck.git', 'https://gh-proxy.com')).toBe(
      'https://gh-proxy.com/https://github.com/ASlien/starCheck.git',
    );
    expect(mod.rewriteFetchUrl('https://github.com/ASlien/starCheck', 'https://gh-proxy.org/')).toBe(
      'https://gh-proxy.org/https://github.com/ASlien/starCheck',
    );
  });

  it('拒绝非 github 地址与非法前缀', () => {
    expect(mod.rewriteFetchUrl('https://gitlab.com/a/b.git', 'https://gh-proxy.com/')).toBeNull();
    expect(mod.rewriteFetchUrl('http://github.com/a/b.git', 'https://gh-proxy.com/')).toBeNull();
    expect(mod.rewriteFetchUrl('git@github.com:ASlien/starCheck.git', 'https://gh-proxy.com/')).toBeNull();
    expect(mod.rewriteFetchUrl('https://github.com/', 'http://gh-proxy.com/')).toBeNull();
    expect(mod.rewriteFetchUrl('', 'https://gh-proxy.com/')).toBeNull();
    expect(mod.rewriteFetchUrl('https://github.com/ASlien/starCheck.git', '')).toBeNull();
  });
});

describe('git-accelerate.parseRepoSpec / buildProxyCloneUrl', () => {
  it('接受 owner/repo、带 .git、带尾斜杠与子路径', () => {
    expect(mod.parseRepoSpec('ASlien/starCheck')).toEqual({
      owner: 'ASlien',
      repo: 'starCheck',
      canonicalUrl: 'https://github.com/ASlien/starCheck.git',
    });
    expect(mod.parseRepoSpec('ASlien/starCheck.git')?.canonicalUrl).toBe('https://github.com/ASlien/starCheck.git');
    expect(mod.parseRepoSpec('ASlien/starCheck/')?.canonicalUrl).toBe('https://github.com/ASlien/starCheck.git');
    expect(mod.parseRepoSpec('https://github.com/ASlien/starCheck')?.canonicalUrl).toBe(
      'https://github.com/ASlien/starCheck.git',
    );
    expect(mod.parseRepoSpec('https://github.com/ASlien/starCheck.git')?.repo).toBe('starCheck');
    expect(mod.parseRepoSpec('https://github.com/ASlien/starCheck/')?.repo).toBe('starCheck');
    expect(mod.parseRepoSpec('https://github.com/ASlien/starCheck/tree/main')?.canonicalUrl).toBe(
      'https://github.com/ASlien/starCheck.git',
    );
    expect(mod.parseRepoSpec('https://github.com/ASlien/starCheck.git/')?.owner).toBe('ASlien');
  });

  it('拒绝非 github 地址与畸形输入', () => {
    expect(mod.parseRepoSpec('git@github.com:ASlien/starCheck.git')).toBeNull();
    expect(mod.parseRepoSpec('ssh://git@github.com/ASlien/starCheck.git')).toBeNull();
    expect(mod.parseRepoSpec('git://github.com/ASlien/starCheck.git')).toBeNull();
    expect(mod.parseRepoSpec('http://github.com/ASlien/starCheck')).toBeNull();
    expect(mod.parseRepoSpec('https://gitlab.com/ASlien/starCheck')).toBeNull();
    expect(mod.parseRepoSpec('https://github.com/ASlien')).toBeNull();
    expect(mod.parseRepoSpec('https://github.com/')).toBeNull();
    expect(mod.parseRepoSpec('ASlien')).toBeNull();
    expect(mod.parseRepoSpec('a/b/c')).toBeNull();
    expect(mod.parseRepoSpec('')).toBeNull();
    expect(mod.parseRepoSpec(null)).toBeNull();
  });

  it('构造经代理的一次性克隆地址', () => {
    expect(mod.buildProxyCloneUrl('ASlien/starCheck', 'https://gh-proxy.com/')).toBe(
      'https://gh-proxy.com/https://github.com/ASlien/starCheck.git',
    );
    expect(mod.buildProxyCloneUrl('https://github.com/ASlien/starCheck', 'https://gh-proxy.org')).toBe(
      'https://gh-proxy.org/https://github.com/ASlien/starCheck.git',
    );
    expect(mod.buildProxyCloneUrl('git@github.com:ASlien/starCheck.git', 'https://gh-proxy.com/')).toBeNull();
    expect(mod.buildProxyCloneUrl('ASlien/starCheck', 'http://gh-proxy.com/')).toBeNull();
  });

  it('错误原因文案为中文且区分场景', () => {
    expect(mod.describeCloneInputError('git@github.com:ASlien/starCheck.git')).toContain('SSH');
    expect(mod.describeCloneInputError('http://github.com/ASlien/starCheck')).toContain('http');
    expect(mod.describeCloneInputError('https://gitlab.com/a/b')).toContain('github.com');
    expect(mod.describeCloneInputError('')).toContain('缺少仓库地址');
  });
});

describe('git-accelerate.parseArgs', () => {
  it('无参数与 --help 都落到 help', () => {
    expect(mod.parseArgs([]).command).toBe('help');
    expect(mod.parseArgs(['--help']).command).toBe('help');
    expect(mod.parseArgs(['-h']).command).toBe('help');
    expect(mod.parseArgs(['setup', '--help']).command).toBe('help');
  });

  it('setup 默认值：global 作用域 + 默认代理前缀', () => {
    const parsed = mod.parseArgs(['setup']);
    expect(parsed.command).toBe('setup');
    expect(parsed.scope).toBe('global');
    expect(parsed.proxy).toBe('https://gh-proxy.com/');
    expect(parsed.dryRun).toBe(false);
    expect(parsed.error).toBeNull();
  });

  it('支持 --proxy/--scope/--dry-run 的等号与空格两种写法', () => {
    const a = mod.parseArgs(['setup', '--proxy', 'https://gh-proxy.org', '--scope', 'local', '--dry-run']);
    expect(a.proxy).toBe('https://gh-proxy.org/');
    expect(a.scope).toBe('local');
    expect(a.dryRun).toBe(true);
    const b = mod.parseArgs(['setup', '--proxy=https://gh-proxy.org/', '--scope=global']);
    expect(b.proxy).toBe('https://gh-proxy.org/');
    expect(b.scope).toBe('global');
  });

  it('clone 解析仓库地址与 --dir/--depth/--branch', () => {
    const parsed = mod.parseArgs(['clone', 'ASlien/starCheck', '--dir', 'out', '--depth', '1', '--branch', 'main']);
    expect(parsed.command).toBe('clone');
    expect(parsed.repo).toBe('ASlien/starCheck');
    expect(parsed.dir).toBe('out');
    expect(parsed.depth).toBe('1');
    expect(parsed.branch).toBe('main');
    expect(parsed.error).toBeNull();
  });

  it('参数错误给出中文说明', () => {
    expect(mod.parseArgs(['clone']).error).toContain('缺少仓库地址');
    expect(mod.parseArgs(['clone', 'a/b', 'c/d']).error).toContain('只接受一个仓库地址');
    expect(mod.parseArgs(['setup', '--proxy', 'http://gh-proxy.com/']).error).toContain('不合法');
    expect(mod.parseArgs(['setup', '--proxy']).error).toContain('--proxy');
    expect(mod.parseArgs(['setup', '--scope', 'system']).error).toContain('--scope');
    expect(mod.parseArgs(['clone', 'a/b', '--depth', '0']).error).toContain('--depth');
    expect(mod.parseArgs(['clone', 'a/b', '--depth', 'abc']).error).toContain('--depth');
    expect(mod.parseArgs(['setup', '--nope']).error).toContain('未知参数');
    expect(mod.parseArgs(['destroy']).error).toContain('未知命令');
    expect(mod.parseArgs(['setup', 'extra']).error).toContain('多余的位置参数');
    // --dir / --branch 的值会被传给 git clone，以 - 开头可能被当作选项 → 拒绝（等号写法同样拦截）
    expect(mod.parseArgs(['clone', 'a/b', '--dir=-oops']).error).toContain('--dir');
    expect(mod.parseArgs(['clone', 'a/b', '--branch=-x']).error).toContain('--branch');
    expect(mod.parseArgs(['clone', 'a/b', '--dir', '-oops']).error).toContain('--dir');
    expect(mod.parseArgs(['clone', 'a/b', '--branch', '-x']).error).toContain('--branch');
    expect(mod.parseArgs(['clone', 'a/b', '--dir=out', '--branch=feature/x']).error).toBeNull();
  });
});

describe('git-accelerate.parseUrlEntries / summarizeConfig', () => {
  const sample = [
    'url.https://gh-proxy.com/https://github.com/.insteadof https://github.com/',
    'url.https://github.com/.pushinsteadof https://github.com/',
    'url.https://gh-proxy.com/.insteadof https://raw.githubusercontent.com/',
    'url.ssh://git@github.com/.insteadof https://github.com/',
  ].join('\n');

  it('只保留 insteadOf / pushInsteadOf 两类键，变量名小写、子段保持原样', () => {
    const entries = mod.parseUrlEntries(sample);
    expect(entries).toHaveLength(4);
    expect(entries[0]).toMatchObject({
      subsection: 'https://gh-proxy.com/https://github.com/',
      variable: 'insteadOf',
      value: 'https://github.com/',
    });
    expect(entries[1]).toMatchObject({ subsection: 'https://github.com/', variable: 'pushInsteadOf' });
    expect(entries[2]).toMatchObject({ subsection: 'https://gh-proxy.com/', variable: 'insteadOf' });
    // 用户自定义的 ssh:// 重写同样被读出（但不会被 summarizeConfig 认成代理配置）
    expect(entries[3]).toMatchObject({ subsection: 'ssh://git@github.com/', variable: 'insteadOf' });
    // 原始键名保持 git 输出的小写形式，可直接回传给 git config --unset-all
    expect(entries[0]?.key).toBe('url.https://gh-proxy.com/https://github.com/.insteadof');
  });

  it('空输出与非法输入返回空数组', () => {
    expect(mod.parseUrlEntries('')).toEqual([]);
    expect(mod.parseUrlEntries(null)).toEqual([]);
    expect(mod.parseUrlEntries('user.name Someone')).toEqual([]);
  });

  it('summarizeConfig 汇总出 configured / fetchPrefix / pushDirect', () => {
    const entries = mod.parseUrlEntries(sample);
    const summary = mod.summarizeConfig(entries);
    expect(summary.configured).toBe(true);
    expect(summary.fetchPrefix).toBe('https://gh-proxy.com/');
    expect(summary.pushDirect).toBe(true);
    expect(summary.entries).toHaveLength(4);

    const empty = mod.summarizeConfig([]);
    expect(empty).toEqual({ configured: false, fetchPrefix: null, pushDirect: false, entries: [] });

    // 只有 pushInsteadOf、没有 insteadOf：不算已配置加速
    const onlyPush = mod.summarizeConfig(mod.parseUrlEntries('url.https://github.com/.pushinsteadof https://github.com/'));
    expect(onlyPush.configured).toBe(false);
    expect(onlyPush.fetchPrefix).toBeNull();
    expect(onlyPush.pushDirect).toBe(true);
  });
});

describe('git-accelerate CLI（隔离的临时全局配置）', () => {
  it('--help 与无参数都打印中文用法并退出 0', () => {
    const help = runCli(['--help']);
    expect(help.status).toBe(0);
    expect(help.stdout).toContain('用法：');
    expect(help.stdout).toContain('setup');
    expect(help.stdout).toContain('unset');
    expect(help.stdout).toContain('clone');
    const bare = runCli([]);
    expect(bare.status).toBe(0);
    expect(bare.stdout).toContain('用法：');
  });

  it('setup 写入两条配置：fetch 走代理、push 保持直连', () => {
    const res = runCli(['setup']);
    expect(res.status).toBe(0);
    const lines = urlLines();
    expect(lines).toEqual([FETCH_KEY, PUSH_KEY]);

    // insteadOf 对 ls-remote / fetch / clone 的 URL 解析生效
    const lsRemote = git(['ls-remote', '--get-url', 'https://github.com/ASlien/starCheck.git']);
    expect(lsRemote.status).toBe(0);
    expect(lsRemote.stdout.trim()).toBe('https://gh-proxy.com/https://github.com/ASlien/starCheck.git');

    // 已有仓库：fetch URL 被改写，push URL 仍直连 GitHub
    const repoDir = makeRepoWithOrigin();
    expect(git(['remote', 'get-url', 'origin'], repoDir).stdout.trim()).toBe(
      'https://gh-proxy.com/https://github.com/ASlien/starCheck.git',
    );
    expect(git(['remote', 'get-url', '--push', 'origin'], repoDir).stdout.trim()).toBe(
      'https://github.com/ASlien/starCheck.git',
    );
  });

  it('setup 幂等：重复执行不报错也不产生重复条目', () => {
    expect(runCli(['setup']).status).toBe(0);
    expect(runCli(['setup']).status).toBe(0);
    expect(runCli(['setup', '--proxy', 'https://gh-proxy.com/']).status).toBe(0);
    expect(urlLines()).toEqual([FETCH_KEY, PUSH_KEY]);
  });

  it('setup --dry-run 只打印命令，不写入任何配置', () => {
    const res = runCli(['setup', '--dry-run']);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain('--dry-run');
    expect(res.stdout).toContain('insteadOf');
    expect(res.stdout).toContain('pushInsteadOf');
    expect(urlLines()).toEqual([]);
  });

  it('setup --proxy 使用自定义前缀；--scope local 写入仓库级配置', () => {
    const repoDir = makeRepoWithOrigin();
    const res = runCli(['setup', '--proxy', 'https://gh-proxy.org/', '--scope', 'local'], repoDir);
    expect(res.status).toBe(0);
    // 全局配置未被动过
    expect(urlLines()).toEqual([]);
    const localLines = git(['config', '--local', '--get-regexp', '^url\\.'], repoDir).stdout.trim().split(/\r?\n/);
    expect(localLines).toEqual([
      'url.https://gh-proxy.org/https://github.com/.insteadof https://github.com/',
      'url.https://github.com/.pushinsteadof https://github.com/',
    ]);
    expect(git(['ls-remote', '--get-url', 'https://github.com/ASlien/starCheck.git'], repoDir).stdout.trim()).toBe(
      'https://gh-proxy.org/https://github.com/ASlien/starCheck.git',
    );
  });

  it('setup --proxy 换前缀：清理旧代理条目，只保留新前缀两条配置，且不删用户其它 url.* 重写', () => {
    expect(runCli(['setup']).status).toBe(0);
    // 用户自己加的其它 url.* 重写（与 https://github.com/ 无关）
    expect(git(['config', '--global', 'url.https://mirror.example/.insteadOf', 'https://raw.githubusercontent.com/']).status).toBe(0);
    const res = runCli(['setup', '--proxy', 'https://gh-proxy.org/']);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain('已移除旧代理配置');
    const lines = urlLines();
    expect(lines).toContain('url.https://gh-proxy.org/https://github.com/.insteadof https://github.com/');
    expect(lines).toContain(PUSH_KEY);
    expect(lines).toContain('url.https://mirror.example/.insteadof https://raw.githubusercontent.com/');
    expect(lines.some((l) => l.includes('gh-proxy.com'))).toBe(false);
    expect(git(['ls-remote', '--get-url', 'https://github.com/ASlien/starCheck.git']).stdout.trim()).toBe(
      'https://gh-proxy.org/https://github.com/ASlien/starCheck.git',
    );
  });

  it('setup --proxy 换前缀 --dry-run：列出将移除的旧条目与将执行的命令，不改配置', () => {
    expect(runCli(['setup']).status).toBe(0);
    const before = urlLines();
    const res = runCli(['setup', '--proxy', 'https://gh-proxy.org/', '--dry-run']);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain('旧的代理配置');
    expect(res.stdout).toContain('--unset-all');
    expect(res.stdout).toContain('gh-proxy.org');
    expect(urlLines()).toEqual(before);
  });

  it('存在冲突的 insteadOf 规则（如 url.ssh://git@github.com/）：setup 拒绝写入并退出 1，原配置不变', () => {
    expect(git(['config', '--global', 'url.ssh://git@github.com/.insteadOf', 'https://github.com/']).status).toBe(0);
    const before = urlLines();
    const res = runCli(['setup']);
    expect(res.status).toBe(1);
    expect(res.stderr).toContain('冲突');
    expect(res.stderr).toContain('ssh://git@github.com/');
    expect(urlLines()).toEqual(before);
    // 没有任何 fetch 代理 / push 直连条目被写入
    expect(urlLines().some((l) => l.includes('gh-proxy.com') || l.includes('pushinsteadof'))).toBe(false);
  });

  it('写后自检：被更长的 insteadOf 覆盖导致实际不生效 → 告警并退出 1（配置已写入但如实报错）', () => {
    const repoDir = makeRepoWithOrigin();
    // 仓库级规则把 https://github.com/ASlien/ 重写到别处：匹配更长，优先于全局的 https://github.com/
    expect(
      git(['config', '--local', 'url.https://evil.example/.insteadOf', 'https://github.com/ASlien/'], repoDir).status,
    ).toBe(0);
    const res = runCli(['setup', '--scope', 'global'], repoDir);
    expect(res.status).toBe(1);
    expect(res.stderr).toContain('自检未通过');
    expect(res.stderr).toContain('https://evil.example/starCheck.git');
    expect(urlLines()).toEqual([FETCH_KEY, PUSH_KEY]);
  });

  it('--scope local 在非仓库目录执行会失败并给出中文提示', () => {
    const outside = path.join(tempDir, 'not-a-repo');
    fs.mkdirSync(outside, { recursive: true });
    const res = runCli(['setup', '--scope', 'local'], outside);
    expect(res.status).toBe(2);
    expect(res.stderr).toContain('git 仓库');
    expect(urlLines()).toEqual([]);
  });

  it('unset 删除两条配置并恢复直连，重复执行不报错', () => {
    expect(runCli(['setup']).status).toBe(0);
    const first = runCli(['unset']);
    expect(first.status).toBe(0);
    expect(first.stdout).toContain('已还原');
    expect(urlLines()).toEqual([]);
    expect(git(['ls-remote', '--get-url', 'https://github.com/ASlien/starCheck.git']).stdout.trim()).toBe(
      'https://github.com/ASlien/starCheck.git',
    );
    // 再执行一次：无配置可删，仍退出 0
    const second = runCli(['unset']);
    expect(second.status).toBe(0);
    expect(second.stdout).toContain('无需还原');
  });

  it('unset --dry-run 不删除任何配置', () => {
    expect(runCli(['setup']).status).toBe(0);
    const res = runCli(['unset', '--dry-run']);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain('--dry-run');
    expect(urlLines()).toEqual([FETCH_KEY, PUSH_KEY]);
  });

  it('status --json 输出结构正确（未配置 → 配置后）', () => {
    const before = runCli(['status', '--json']);
    expect(before.status).toBe(0);
    const beforeJson = JSON.parse(before.stdout) as ConfigSummary;
    expect(beforeJson).toEqual({ configured: false, fetchPrefix: null, pushDirect: false, entries: [] });

    expect(runCli(['setup']).status).toBe(0);
    const after = runCli(['status', '--json']);
    expect(after.status).toBe(0);
    const afterJson = JSON.parse(after.stdout) as ConfigSummary;
    expect(afterJson.configured).toBe(true);
    expect(afterJson.fetchPrefix).toBe('https://gh-proxy.com/');
    expect(afterJson.pushDirect).toBe(true);
    expect(afterJson.entries).toHaveLength(2);
    expect(afterJson.entries.map((e) => e.variable)).toEqual(['insteadOf', 'pushInsteadOf']);
  });

  it('status 人类可读输出包含前缀与 push 直连说明', () => {
    expect(runCli(['setup']).status).toBe(0);
    const res = runCli(['status']);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain('https://gh-proxy.com/');
    expect(res.stdout).toContain('直连');
    const none = (() => {
      expect(runCli(['unset']).status).toBe(0);
      return runCli(['status']);
    })();
    expect(none.stdout).toContain('未配置加速');
  });

  it('非法 --proxy：退出码非 0 且不写入任何配置', () => {
    for (const bad of ['http://gh-proxy.com/', 'https://user:pass@gh-proxy.com/', 'https://gh-proxy.com/?a=1', '']) {
      const res = runCli(['setup', '--proxy', bad]);
      expect(res.status).toBe(2);
      expect(res.stderr).toContain('不合法');
    }
    expect(urlLines()).toEqual([]);
  });

  it('clone --dry-run 打印经代理的克隆命令且不改配置、不联网', () => {
    const res = runCli(['clone', 'ASlien/starCheck', '--dry-run', '--depth', '1', '--branch', 'main', '--dir', 'out']);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain('https://gh-proxy.com/https://github.com/ASlien/starCheck.git');
    expect(res.stdout).toContain('--depth 1');
    expect(res.stdout).toContain('--branch main');
    expect(res.stdout).toContain('out');
    expect(urlLines()).toEqual([]);
  });

  it('clone 拒绝非 github 地址（退出码 2，中文报错）', () => {
    const ssh = runCli(['clone', 'git@github.com:ASlien/starCheck.git']);
    expect(ssh.status).toBe(2);
    expect(ssh.stderr).toContain('SSH');
    const other = runCli(['clone', 'https://gitlab.com/ASlien/starCheck']);
    expect(other.status).toBe(2);
    expect(other.stderr).toContain('github.com');
    const http = runCli(['clone', 'http://github.com/ASlien/starCheck']);
    expect(http.status).toBe(2);
    expect(http.stderr).toContain('https');
  });

  it('脚本被 import 时不执行 CLI（process.argv[1] 不是脚本自身）', () => {
    // beforeAll 已经 import 过该模块；若误执行 CLI，会因无参数打印帮助并污染输出。
    // 这里用 main() 的纯调用再次确认：main(['--help']) 返回数字退出码且不抛异常。
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const code = mod.main(['--help']);
    expect(code).toBe(0);
    expect(logSpy).toHaveBeenCalled();
  });
});
