import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Electron 壳层静态/纯函数校验（不依赖 electron 二进制）：
 *  - electron/security.cjs：app:// 协议路径解析（含目录穿越）、导航白名单、dev server URL 解析
 *  - electron/main.cjs / preload.cjs：安全基线要点、IPC 通道名一致性、无 loadFile 残留
 *  - dist/index.html（若已构建）：生产产物仅用相对路径，可被 app://starcheck/ 正确解析
 */

interface ResolveOk {
  status: 'ok';
  filePath: string;
}
interface ResolveErr {
  status: 'bad-request' | 'forbidden' | 'not-found';
}
type ResolveResult = ResolveOk | ResolveErr;

interface SecurityModule {
  APP_SCHEME: string;
  APP_HOST: string;
  APP_ORIGIN: string;
  APP_INDEX_URL: string;
  APP_PRIVILEGES: Record<string, boolean>;
  DEV_ORIGIN_HOSTS: string[];
  parseDevServerUrl(raw: unknown): URL | null;
  isWithinDir(root: string, target: string): boolean;
  resolveAppRequest(distRoot: string, rawUrl: string): ResolveResult;
  isAllowedNavigationUrl(target: string, opts?: { devServerUrl?: string | null }): boolean;
}

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ELECTRON_DIR = path.join(ROOT, 'electron');

const security = require(path.join(ELECTRON_DIR, 'security.cjs')) as SecurityModule;
const mainSrc = fs.readFileSync(path.join(ELECTRON_DIR, 'main.cjs'), 'utf8');
const preloadSrc = fs.readFileSync(path.join(ELECTRON_DIR, 'preload.cjs'), 'utf8');

const DIST = path.resolve(ROOT, 'dist');

const IPC_CHANNELS = [
  'starcheck:app-info',
  'starcheck:open-external',
  'starcheck:http',
  'starcheck:http-abort',
  'starcheck:secure-get',
  'starcheck:secure-set',
  'starcheck:secure-remove',
];

describe('electron/security.cjs · 协议常量', () => {
  it('app://starcheck 为唯一应用源，privileges 全开且 standard/secure', () => {
    expect(security.APP_SCHEME).toBe('app');
    expect(security.APP_HOST).toBe('starcheck');
    expect(security.APP_ORIGIN).toBe('app://starcheck');
    expect(security.APP_INDEX_URL).toBe('app://starcheck/index.html');
    expect(security.APP_PRIVILEGES).toMatchObject({
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    });
  });
});

describe('electron/security.cjs · resolveAppRequest（app://starcheck → dist 文件）', () => {
  it('根路径 / 与 /index.html → dist/index.html', () => {
    for (const url of ['app://starcheck/', 'app://starcheck/index.html', 'app://starcheck', 'app://starcheck/.']) {
      const r = security.resolveAppRequest(DIST, url);
      expect(r.status, url).toBe('ok');
      if (r.status === 'ok') expect(r.filePath, url).toBe(path.join(DIST, 'index.html'));
    }
  });

  it('静态资源映射到 dist 内，忽略 query / hash', () => {
    const r1 = security.resolveAppRequest(DIST, 'app://starcheck/assets/index-CHM0izCB.js');
    expect(r1).toEqual({ status: 'ok', filePath: path.join(DIST, 'assets', 'index-CHM0izCB.js') });
    const r2 = security.resolveAppRequest(DIST, 'app://starcheck/theme-init.js?v=1#x');
    expect(r2).toEqual({ status: 'ok', filePath: path.join(DIST, 'theme-init.js') });
  });

  it('百分号编码的正常路径（含中文/空格）可解析且在 dist 内', () => {
    const r = security.resolveAppRequest(DIST, 'app://starcheck/assets/%E5%9B%BE%E6%A0%87%20a.svg');
    expect(r.status).toBe('ok');
    if (r.status === 'ok') {
      expect(r.filePath).toBe(path.join(DIST, 'assets', '图标 a.svg'));
      expect(security.isWithinDir(DIST, r.filePath)).toBe(true);
    }
  });

  it('其它 host / 其它 scheme → not-found（404）', () => {
    for (const url of [
      'app://evil/index.html',
      'app://starcheck.evil.com/index.html',
      'https://api.github.com/user',
      'https://github.com/',
      'file:///C:/Windows/win.ini',
      'app://starcheck:8080/index.html',
    ]) {
      expect(security.resolveAppRequest(DIST, url).status, url).toBe('not-found');
    }
  });

  it('目录穿越：明文 ../ 与编码 %2e%2e / %2f / %5c 均不得逃出 dist', () => {
    const attacks = [
      'app://starcheck/../../secret.txt',
      'app://starcheck/%2e%2e/%2e%2e/secret.txt',
      'app://starcheck/..%2f..%2fsecret.txt',
      'app://starcheck/assets/%2e%2e/%2e%2e/%2e%2e/secret.txt',
      'app://starcheck/..%5c..%5csecret.txt',
      'app://starcheck/assets/..%5c..%5c..%5csecret.txt',
      'app://starcheck/....//....//secret.txt',
    ];
    for (const url of attacks) {
      const r = security.resolveAppRequest(DIST, url);
      if (r.status === 'ok') {
        // 任何被接受的路径都必须仍在 dist 内（编码后的反斜杠在 POSIX 下只是普通文件名，永不存在的文件 → 404）
        expect(security.isWithinDir(DIST, r.filePath), url).toBe(true);
      } else {
        expect(['forbidden', 'bad-request', 'not-found']).toContain(r.status);
      }
    }
    // 「解码后才显形」的穿越一律 403（Windows/Linux 都必须被拒）
    for (const url of [
      'app://starcheck/..%2f..%2fsecret.txt',
      'app://starcheck/%2e%2e%2fsecret.txt',
      'app://starcheck/..%5c..%5csecret.txt',
      'app://starcheck/%2e%2e%5csecret.txt',
      'app://starcheck/..\\..\\secret.txt',
      'app://starcheck/assets/..%2f..%2fsecret.txt',
    ]) {
      expect(security.resolveAppRequest(DIST, url).status, url).toBe('forbidden');
    }
    // 盘符段 → 403（防止 `app://starcheck/C:/Windows/win.ini` 落到 dist 外的同名怪异路径）
    expect(security.resolveAppRequest(DIST, 'app://starcheck/C:/Windows/win.ini').status).toBe('forbidden');

    // 完整段的 `%2e%2e/` 由 WHATWG URL 在解析阶段归一化（pathname 变为 /secret.txt），
    // 到达解析函数时已不含 `..` —— 因此永远不会逃出 dist（这里断言它落在 dist 内而非 403）
    const normalized = security.resolveAppRequest(DIST, 'app://starcheck/%2e%2e/%2e%2e/secret.txt');
    expect(normalized.status).toBe('ok');
    if (normalized.status === 'ok') {
      expect(normalized.filePath).toBe(path.join(DIST, 'secret.txt'));
      expect(security.isWithinDir(DIST, normalized.filePath)).toBe(true);
    }
    // 无论何种写法，绝不允许返回 dist 外的路径
    for (const url of [
      'app://starcheck/../../secret.txt',
      'app://starcheck/%2e%2e/%2e%2e/secret.txt',
      'app://starcheck/..%2f..%2fsecret.txt',
      'app://starcheck/....//....//secret.txt',
      'app://starcheck/%2f%2fserver%2fshare%2fx',
      'app://starcheck//etc/passwd',
    ]) {
      const r = security.resolveAppRequest(DIST, url);
      if (r.status === 'ok') expect(security.isWithinDir(DIST, r.filePath), url).toBe(true);
    }
  });

  it('NUL 字节 / 非法百分号编码 / 非 URL → bad-request（400）', () => {
    for (const url of ['app://starcheck/%00', 'app://starcheck/a%00b', 'app://starcheck/%E0%A4%A', '', 'not a url']) {
      expect(security.resolveAppRequest(DIST, url).status, url).toBe('bad-request');
    }
  });

  it('isWithinDir：同目录/子目录为 true，父目录与兄弟前缀目录为 false', () => {
    const root = path.resolve('/tmp/starcheck-dist');
    expect(security.isWithinDir(root, root)).toBe(true);
    expect(security.isWithinDir(root, path.join(root, 'assets', 'a.js'))).toBe(true);
    expect(security.isWithinDir(root, path.resolve(root, '..', 'other'))).toBe(false);
    expect(security.isWithinDir(root, `${root}-evil/a.js`)).toBe(false);
  });
});

describe('electron/security.cjs · 导航白名单与 dev server URL', () => {
  it('parseDevServerUrl：仅接受 http://localhost|127.0.0.1|[::1]', () => {
    expect(security.parseDevServerUrl('http://localhost:5173')?.origin).toBe('http://localhost:5173');
    expect(security.parseDevServerUrl('http://127.0.0.1:5173/')?.origin).toBe('http://127.0.0.1:5173');
    expect(security.parseDevServerUrl('http://[::1]:5173')?.hostname).toBe('[::1]');
    for (const bad of [
      '',
      null,
      undefined,
      123,
      'https://localhost:5173',
      'http://192.168.1.10:5173',
      'http://localhost.evil.com:5173',
      'http://user:pass@localhost:5173',
      'javascript:alert(1)',
      'file:///C:/x',
    ]) {
      expect(security.parseDevServerUrl(bad), String(bad)).toBeNull();
    }
  });

  it('isAllowedNavigationUrl：只放行 app://starcheck/… 与 dev server 同源', () => {
    expect(security.isAllowedNavigationUrl('app://starcheck/index.html')).toBe(true);
    expect(security.isAllowedNavigationUrl('app://starcheck/')).toBe(true);
    expect(security.isAllowedNavigationUrl('app://starcheck/assets/index-abc.js')).toBe(true);
    expect(security.isAllowedNavigationUrl('app://starcheck:8443/index.html')).toBe(false);
    expect(security.isAllowedNavigationUrl('app://evil/index.html')).toBe(false);
    expect(security.isAllowedNavigationUrl('https://github.com/ASlien/starCheck')).toBe(false);
    expect(security.isAllowedNavigationUrl('file:///C:/dist/index.html')).toBe(false);
    expect(security.isAllowedNavigationUrl('javascript:alert(1)')).toBe(false);
    expect(security.isAllowedNavigationUrl('')).toBe(false);

    const dev = { devServerUrl: 'http://localhost:5173/' };
    expect(security.isAllowedNavigationUrl('http://localhost:5173/index.html', dev)).toBe(true);
    expect(security.isAllowedNavigationUrl('http://localhost:5173/src/main.tsx', dev)).toBe(true);
    expect(security.isAllowedNavigationUrl('http://localhost:5174/index.html', dev)).toBe(false);
    expect(security.isAllowedNavigationUrl('https://localhost:5173/index.html', dev)).toBe(false);
    expect(security.isAllowedNavigationUrl('http://evil.example/index.html', dev)).toBe(false);
    // 非回环 devServerUrl 本身无效 → 任何 http 都拒绝
    expect(security.isAllowedNavigationUrl('http://192.168.1.10:5173/x', { devServerUrl: 'http://192.168.1.10:5173' })).toBe(false);
    // 未传 devServerUrl：除 app:// 外一律拒绝
    expect(security.isAllowedNavigationUrl('http://localhost:5173/index.html')).toBe(false);
  });
});

describe('electron/main.cjs · 生产加载走自定义协议（无 loadFile 残留）', () => {
  it('已移除 loadFile，改用 loadURL(app://starcheck/index.html)', () => {
    expect(mainSrc).not.toMatch(/mainWindow\.loadFile\s*\(/);
    expect(mainSrc).not.toMatch(/\.loadFile\s*\(/);
    expect(mainSrc).toMatch(/mainWindow\.loadURL\(\s*APP_INDEX_URL\s*\)/);
    expect(mainSrc).toMatch(/require\(['"]\.\/security\.cjs['"]\)/);
  });

  it('registerSchemesAsPrivileged 在 app ready 之前调用，protocol.handle 只接受 app://', () => {
    const idxRegister = mainSrc.indexOf('registerSchemesAsPrivileged');
    const idxReady = mainSrc.indexOf('app.whenReady()');
    expect(idxRegister).toBeGreaterThan(-1);
    expect(idxReady).toBeGreaterThan(-1);
    expect(idxRegister).toBeLessThan(idxReady);
    expect(mainSrc).toMatch(/protocol\.handle\(\s*APP_SCHEME\s*,/);
    expect(mainSrc).toMatch(/resolveAppRequest\(\s*DIST_ROOT\s*,\s*request\.url\s*\)/);
    expect(mainSrc).toMatch(/net\.fetch\(\s*pathToFileURL\(\s*resolved\.filePath\s*\)\.toString\(\)\s*\)/);
    // 403 / 404 响应存在
    expect(mainSrc).toMatch(/textResponse\(403,\s*'Forbidden'\)/);
    expect(mainSrc).toMatch(/textResponse\(404,\s*'Not Found'\)/);
    // 注册调用在 whenReady 内部（protocol.handle 只能在 ready 之后调用；
    // 函数定义本身写在文件前部，因此断言的是「调用点」而非 protocol.handle 的字面位置）
    const idxRegisterCall = mainSrc.indexOf('registerAppProtocol();');
    expect(idxRegisterCall).toBeGreaterThan(idxReady);
    // protocol.handle 只在 registerAppProtocol 函数体中出现一次
    expect(mainSrc.match(/protocol\.handle\(/g) ?? []).toHaveLength(1);
  });

  it('dev 分支仍用 VITE_DEV_SERVER_URL；will-navigate 使用统一白名单（允许 app:// 与 dev 同源）', () => {
    expect(mainSrc).toMatch(/parseDevServerUrl\(\s*process\.env\.VITE_DEV_SERVER_URL\s*\)/);
    expect(mainSrc).toMatch(/mainWindow\.loadURL\(\s*devUrl\s*\)/);
    expect(mainSrc).toMatch(/isAllowedNavigationUrl\(\s*target\s*,\s*\{\s*devServerUrl:/);
    expect(mainSrc).toMatch(/wc\.on\('will-navigate',\s*\(event,\s*url\)/);
    expect(mainSrc).toMatch(/event\.preventDefault\(\)/);
    // 不再把 file:// 当作可导航目标
    expect(mainSrc).not.toMatch(/u\.protocol\s*===\s*'file:'/);
  });

  it('安全基线：sandbox / contextIsolation / nodeIntegration / webSecurity / deny 新窗口 / 权限拒绝', () => {
    expect(mainSrc).toMatch(/contextIsolation:\s*true/);
    expect(mainSrc).toMatch(/nodeIntegration:\s*false/);
    expect(mainSrc).toMatch(/sandbox:\s*true/);
    expect(mainSrc).toMatch(/webSecurity:\s*true/);
    expect(mainSrc).not.toMatch(/nodeIntegration:\s*true/);
    expect(mainSrc).toMatch(/setWindowOpenHandler\(\(\)\s*=>\s*\(\{\s*action:\s*'deny'\s*\}\)\)/);
    expect(mainSrc).toMatch(/setPermissionRequestHandler\(\(_wc,\s*_permission,\s*callback\)\s*=>\s*callback\(false\)\)/);
    expect(mainSrc).toMatch(/requestSingleInstanceLock\(\)/);
    expect(mainSrc).toMatch(/preload:\s*path\.join\(__dirname,\s*'preload\.cjs'\)/);
  });

  it('IPC 通道 7 条名称与 preload 完全一致，且 preload 不暴露 ipcRenderer 本体', () => {
    for (const ch of IPC_CHANNELS) {
      expect(mainSrc, `main missing ${ch}`).toContain(`'${ch}'`);
      expect(preloadSrc, `preload missing ${ch}`).toContain(`'${ch}'`);
    }
    expect(preloadSrc.match(/exposeInMainWorld\s*\(/g) ?? []).toHaveLength(1);
    expect(preloadSrc).toMatch(/exposeInMainWorld\(\s*'starcheck'\s*,\s*bridge\s*\)/);
    expect(preloadSrc).toMatch(/isElectron:\s*true/);
    for (const fn of [
      'appInfo',
      'openExternal',
      'http',
      'httpAbort',
      'secureGet',
      'secureSet',
      'secureRemove',
    ]) {
      expect(preloadSrc, `preload missing ${fn}`).toMatch(new RegExp(`\\b${fn}\\s*\\(`));
    }
    // renderer 不得拿到裸 ipcRenderer
    expect(preloadSrc).not.toMatch(/exposeInMainWorld\([^)]*ipcRenderer/);
  });
});

describe('dist 产物（若已构建）可被 app://starcheck/ 正常解析', () => {
  const indexHtmlPath = path.join(DIST, 'index.html');
  const built = fs.existsSync(indexHtmlPath);

  it.runIf(built)('index.html 的脚本/样式/图标引用均为相对路径（不以 / 开头），同源 app:// 下可解析', () => {
    const html = fs.readFileSync(indexHtmlPath, 'utf8');
    const refs = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1] as string);
    expect(refs.length).toBeGreaterThan(0);
    for (const ref of refs) {
      expect(ref.startsWith('/'), `absolute path breaks app:// hosting: ${ref}`).toBe(false);
      expect(/^(?:https?:)?\/\//.test(ref), `external ref in shell html: ${ref}`).toBe(false);
    }
    // 逐个映射到 dist 内且文件真实存在
    for (const ref of refs) {
      const resolved = security.resolveAppRequest(DIST, `app://starcheck/${ref.replace(/^\.\//, '')}`);
      expect(resolved.status, ref).toBe('ok');
      if (resolved.status === 'ok') expect(fs.existsSync(resolved.filePath), `missing dist file for ${ref}`).toBe(true);
    }
  });

  it.runIf(built)('index.html 带 CSP（default-src self）且无内联脚本被 script-src self 拦截', () => {
    const html = fs.readFileSync(indexHtmlPath, 'utf8');
    expect(html).toMatch(/http-equiv="Content-Security-Policy"/i);
    expect(html).toMatch(/default-src 'self'/);
    expect(html).toMatch(/script-src 'self'/);
    // 允许头像外链（Electron 与 web 共用）
    expect(html).toMatch(/img-src[^;]*https:\/\/avatars\.githubusercontent\.com/);
    // 只有外链模块脚本，无内联 <script> 代码块（theme-init.js 是 public 下的外链文件）
    const inlineScripts = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].filter(
      (m) => (m[1] ?? '').trim() !== '',
    );
    expect(inlineScripts).toHaveLength(0);
  });

  it.runIf(built)('assets 目录存在且包含入口 js/css（与 index.html 引用一致）', () => {
    const html = fs.readFileSync(indexHtmlPath, 'utf8');
    const assets = [...html.matchAll(/\.\/(assets\/[A-Za-z0-9._-]+\.(?:js|css))/g)].map((m) => m[1] as string);
    expect(assets.length).toBeGreaterThanOrEqual(2);
    for (const a of assets) expect(fs.existsSync(path.join(DIST, a)), a).toBe(true);
  });
});
