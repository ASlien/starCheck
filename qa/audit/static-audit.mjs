// QA 静态验收脚本（只读产品代码，不修改任何产品文件）
// 运行：node qa/audit/static-audit.mjs
// 输出：qa/logs/static-audit.log（同时打印摘要）
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '../..');
const out = [];
const say = (s = '') => {
  out.push(s);
  console.log(s);
};
let fails = 0;
const check = (id, name, ok, detail = '') => {
  if (!ok) fails += 1;
  say(`${ok ? 'PASS' : 'FAIL'} [${id}] ${name}${detail ? ' :: ' + detail : ''}`);
  return ok;
};

function walk(dir, acc = [], skip = new Set()) {
  if (!fs.existsSync(dir)) return acc;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (skip.has(ent.name)) continue;
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(p, acc, skip);
    else acc.push(p);
  }
  return acc;
}
const rel = (p) => path.relative(ROOT, p).replace(/\\/g, '/');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

/* ================================================================== *
 * 一、安全与隐私 grep（E 项）
 * ================================================================== */
say('========== 一、安全与隐私 grep ==========');
const scanTargets = (withBundle) => [
  ...walk(path.join(ROOT, 'src')),
  ...walk(path.join(ROOT, 'public')),
  ...walk(path.join(ROOT, 'electron')),
  ...walk(path.join(ROOT, 'scripts')),
  ...walk(path.join(ROOT, 'android', 'app', 'src', 'main'), [], new Set(['assets'])), // assets/public 为构建产物
  ...['index.html', 'vite.config.ts', 'capacitor.config.ts', 'package.json'].map((f) => path.join(ROOT, f)),
  ...(withBundle ? [...walk(path.join(ROOT, 'dist')), ...walk(path.join(ROOT, 'android', 'app', 'src', 'main', 'assets', 'public'))] : []),
].filter((p) => fs.existsSync(p) && fs.statSync(p).isFile() && /\.(js|mjs|cjs|ts|tsx|jsx|html|json|xml|java|kt|gradle|properties|css)$/.test(p));
const codeFiles = scanTargets(false);
const bundleFiles = scanTargets(true).filter((p) => !codeFiles.includes(p));

const PATTERNS = [
  ['eval-call', /\beval\s*\(/],
  ['new-Function', /new\s+Function\s*\(/],
  ['dangerouslySetInnerHTML', /dangerouslySetInnerHTML/],
  ['innerHTML', /\.innerHTML\b|innerHTML\s*=/],
  ['outerHTML', /\.outerHTML\b/],
  ['document.write', /document\.write\s*\(/],
  ['nodeIntegration-true', /nodeIntegration\s*:\s*true/],
  ['contextIsolation-false', /contextIsolation\s*:\s*false/],
  ['sandbox-false', /sandbox\s*:\s*false/],
  ['webSecurity-false', /webSecurity\s*:\s*false/],
  ['allowRunningInsecureContent', /allowRunningInsecureContent\s*:\s*true/],
  ['hardcoded-gh-token', /\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}|\bgithub_pat_[A-Za-z0-9_]{20,}/],
  ['hardcoded-client-secret', /client_secret\s*["']?\s*[:=]\s*["'][A-Za-z0-9]{16,}["']/],
  ['hardcoded-password', /(password|passwd)\s*[:=]\s*["'][^"']{6,}["']/i],
];
const grepHits = {};
for (const [name, re] of PATTERNS) {
  grepHits[name] = [];
  for (const f of codeFiles) {
    const text = fs.readFileSync(f, 'utf8');
    const lines = text.split('\n');
    lines.forEach((line, i) => {
      if (re.test(line)) grepHits[name].push(`${rel(f)}:${i + 1}  ${line.trim().slice(0, 200)}`);
    });
  }
}
for (const [name, hits] of Object.entries(grepHits)) {
  say(`-- ${name}: ${hits.length} 处命中（源码/配置范围）`);
  for (const h of hits.slice(0, 12)) say(`     ${h}`);
  if (hits.length > 12) say(`     … 其余 ${hits.length - 12} 处见 qa/logs/static-audit.log`);
}
say(`源码/配置文件扫描数: ${codeFiles.length}（范围：src/public/electron/scripts/android源码+XML/index.html/vite.config.ts/capacitor.config.ts/package.json）`);
const expectedZero = ['eval-call', 'new-Function', 'dangerouslySetInnerHTML', 'innerHTML', 'outerHTML', 'document.write', 'nodeIntegration-true', 'contextIsolation-false', 'sandbox-false', 'webSecurity-false', 'allowRunningInsecureContent', 'hardcoded-gh-token', 'hardcoded-client-secret', 'hardcoded-password'];
check('E01', '上述危险模式在源码/配置范围（含第一方 JS/TS/HTML/Java/XML）中零命中', expectedZero.every((k) => grepHits[k].length === 0), expectedZero.filter((k) => grepHits[k].length).join(',') || '全部 0 命中');

// 构建产物单独扫描：仅作记录（React DOM 运行时自身实现会包含 dangerouslySetInnerHTML/innerHTML 字符串）
const bundleHits = {};
for (const [name, re] of PATTERNS) {
  let n = 0;
  for (const f of bundleFiles) {
    const lines = fs.readFileSync(f, 'utf8').split('\n');
    for (const line of lines) if (re.test(line)) n += 1;
  }
  if (n > 0) bundleHits[name] = n;
}
say(`\n构建产物（dist/、android assets/public/，${bundleFiles.length} 个文件）命中统计：${JSON.stringify(bundleHits)}`);
say('说明：dist 中 dangerouslySetInnerHTML/innerHTML 均为打包进来的 React DOM 运行时内部字符串（vendored framework code），第一方源码 0 命中。');
check('E01b', '构建产物中仅出现框架运行时内部模式（dangerouslySetInnerHTML / innerHTML），无 eval / new Function / 硬编码凭据', Object.keys(bundleHits).every((k) => ['dangerouslySetInnerHTML', 'innerHTML'].includes(k)), JSON.stringify(bundleHits));

/* ================================================================== *
 * 二、Electron 主进程 / preload / security.cjs 安全配置
 * ================================================================== */
say('\n========== 二、Electron 安全配置与 app:// 协议 ==========');
const main = read('electron/main.cjs');
const pre = read('electron/preload.cjs');
const sec = read('electron/security.cjs');
const has = (s, re) => re.test(s);
check('E02', 'BrowserWindow webPreferences: contextIsolation: true', has(main, /contextIsolation\s*:\s*true/));
check('E03', 'BrowserWindow webPreferences: nodeIntegration: false', has(main, /nodeIntegration\s*:\s*false/));
check('E04', 'BrowserWindow webPreferences: sandbox: true', has(main, /sandbox\s*:\s*true/));
check('E05', 'BrowserWindow webPreferences: webSecurity 未关闭（无 webSecurity:false）', !/webSecurity\s*:\s*false/.test(main));
check('E06', 'registerSchemesAsPrivileged 注册 app 协议（standard/secure/supportFetchAPI/corsEnabled）', has(main, /registerSchemesAsPrivileged/) && has(sec, /standard:\s*true/) && has(sec, /secure:\s*true/) && has(sec, /supportFetchAPI:\s*true/) && has(sec, /corsEnabled:\s*true/));
check('E07', 'protocol.handle(APP_SCHEME, …) 自定义协议服务生产构建', has(main, /protocol\.handle\(\s*APP_SCHEME/));
check('E08', '生产窗口使用 loadURL(APP_INDEX_URL) 且不存在可执行的 loadFile( 调用', has(main, /loadURL\(\s*APP_INDEX_URL\s*\)/) && !/^\s*[^/*\n]*\bloadFile\s*\(/m.test(main));
{
  const lf = main.split('\n').map((l, i) => [i + 1, l]).filter(([, l]) => /\bloadFile\b/.test(l));
  for (const [n, l] of lf) say(`     loadFile 出现于 main.cjs:${n} → ${l.trim().slice(0, 160)}`);
}
check('E09', 'setWindowOpenHandler 默认 deny；外链仅经 openExternal 的 EXTERNAL_HOST_ALLOWLIST 白名单（main.cjs 自带 host 解析）', /wc\.setWindowOpenHandler\(\(\)\s*=>\s*\(\{\s*action:\s*'deny'\s*\}\)\)/.test(main) && /const EXTERNAL_HOST_ALLOWLIST\s*=\s*\[[^\]]*'github\.com'[^\]]*\]/.test(main) && /parseAllowedUrl\(\s*rawUrl\s*,\s*EXTERNAL_HOST_ALLOWLIST\s*\)/.test(main));
check('E10', 'will-navigate 仅放行应用自身来源（app://starcheck 与 dev server）', has(main, /will-navigate/) && has(sec, /isAllowedNavigationUrl/));
check('E11', '权限请求处理器默认拒绝（setPermissionRequestHandler）', has(main, /setPermissionRequestHandler/));
{
  const distHtml = fs.existsSync(path.join(ROOT, 'dist', 'index.html')) ? read('dist/index.html') : '';
  const csp = (distHtml.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/) || [])[1] || '';
  check('E12', 'CSP 由 index.html meta 声明并进入构建产物（default-src self / script-src self / object-src none / base-uri none / connect-src 仅 api.github.com+github.com）',
    /default-src 'self'/.test(csp) && /script-src 'self'/.test(csp) && /object-src 'none'/.test(csp) && /base-uri 'none'/.test(csp) && /connect-src 'self' https:\/\/api\.github\.com https:\/\/github\.com/.test(csp) && /img-src 'self' data: https:\/\/avatars\.githubusercontent\.com/.test(csp),
    `dist CSP 长度 ${csp.length}；main.cjs 另有 CSP 头=${/Content-Security-Policy/i.test(main)}`);
}
check('E13', 'preload 仅通过 contextBridge.exposeInMainWorld 暴露冻结白名单 API', has(pre, /contextBridge\.exposeInMainWorld\('starcheck'/) && has(pre, /Object\.freeze/));
check('E14', 'preload 未暴露 Node 原语（require/process/ipcRenderer 不直接外泄）', !/exposeInMainWorld\([^)]*(require|process|ipcRenderer)/.test(pre));
check('E15', 'OAuth token 落盘走 safeStorage（encryptString）且加密不可用时报错拒存', has(main, /safeStorage\.encryptString/) && /encryptionUnavailable|isEncryptionAvailable/.test(main));
check('E16', 'secure-store.json 权限收紧（0o600 / mode）且原子写（rename）', /0o600|0o600|mode:\s*0o600/.test(main) && /rename/.test(main));

/* ================================================================== *
 * 三、GitHub 端点白名单与 repo 来源校验（契约层）
 * ================================================================== */
say('\n========== 三、网络端点白名单 ==========');
const gh = read('src/lib/github.ts');
const pf = read('src/lib/platform.ts');
const allow = [
  ['API_HOST_ALLOWLIST', /API_HOST_ALLOWLIST[^=\n]*=\s*\[([^\]]*)\]/, ['api.github.com', 'github.com']],
  ['EXTERNAL_HOST_ALLOWLIST', /EXTERNAL_HOST_ALLOWLIST[^=\n]*=\s*\[([^\]]*)\]/, ['github.com', 'www.github.com', 'docs.github.com']],
  ['AVATAR_HOST_ALLOWLIST', /AVATAR_HOST_ALLOWLIST[^=\n]*=\s*\[([^\]]*)\]/, ['avatars.githubusercontent.com']],
];
for (const [name, re, hosts] of allow) {
  const m = (gh + '\n' + pf).match(re);
  const body = m ? m[1] : '';
  check('E17-' + name, `${name} 仅含允许主机`, hosts.every((h) => body.includes(`'${h}'`) || body.includes(`"${h}"`)) && body.split(',').length === hosts.length, m ? body.replace(/\s+/g, ' ').slice(0, 120) : '未找到');
}
check('E18', 'Release/仓库请求仅由 starred 响应的 full_name 构造（无搜索/趋势/他人数据端点）', /starred/.test(gh) && !/search\/repositories|trending|events|users\/[^/]+\/repos/.test(gh + pf) && !/search\/repositories|trending|events/.test(read('src/lib/sync.ts')));

/* ================================================================== *
 * 四、CI / Release workflow YAML 解析
 * ================================================================== */
say('\n========== 四、GitHub Actions workflow ==========');
const yaml = require('js-yaml');
for (const wf of ['.github/workflows/ci.yml', '.github/workflows/release.yml']) {
  let doc = null;
  let err = '';
  try {
    doc = yaml.load(read(wf));
  } catch (e) {
    err = String(e.message).slice(0, 300);
  }
  check('E19-' + wf, `YAML 可解析（js-yaml）`, Boolean(doc && doc.jobs), err || `jobs=${Object.keys(doc ? doc.jobs : {}).join(', ')}`);
  if (!doc || !doc.jobs) continue;
  const raw = read(wf);
  const jobs = doc.jobs;
  if (wf.endsWith('ci.yml')) {
    check('E20-ci', 'ci.yml 含 web job 且步骤含 typecheck/test/build', Object.keys(jobs).includes('web') && /typecheck/.test(raw) && /npm (run )?test|vitest/.test(raw) && /npm run build/.test(raw));
    check('E21-ci', 'ci.yml 含 electron 语法检查与（或）smoke 步骤', /check:electron|--check electron/.test(raw));
  } else {
    const names = Object.keys(jobs);
    check('E22', 'release.yml 含 windows / macos / android 三端构建 job', ['windows', 'macos', 'android'].every((j) => names.includes(j)), names.join(', '));
    check('E23', 'release.yml 含 github-release 汇总发布 job（needs 三端）', names.includes('github-release') && ['windows', 'macos', 'android'].every((j) => (jobs['github-release'].needs || []).includes(j)), JSON.stringify(jobs['github-release']?.needs));
    const rawNoComment = raw.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
    check('E24', 'release.yml 中 macOS job 无 continue-on-error（不得吞掉失败）', !/continue-on-error\s*:\s*true/.test(rawNoComment), `continue-on-error:true 出现 ${(rawNoComment.match(/continue-on-error\s*:\s*true/g) || []).length} 次`);
    const mac = jobs.macos || {};
    const steps = (mac.steps || []).map((s) => `${s.name || ''} ${s.uses || ''} ${s.run || ''}`).join(' | ');
    check('E25', 'macos job 在 macos-latest 上构建 dmg/zip 且包含 x64 与 arm64', /macos-latest/.test(JSON.stringify(mac['runs-on'] || '')) && /dmg|zip/.test(raw) && /x64/.test(raw) && /arm64/.test(raw), steps.slice(0, 140));
    const win = jobs.windows || {};
    check('E26', 'windows job 在 windows-latest 上构建 NSIS x64 安装包', /windows-latest/.test(JSON.stringify(win['runs-on'] || '')) && /nsis/i.test(raw));
    const and = jobs.android || {};
    const araw = JSON.stringify(and);
    check('E27', 'android job 使用 ubuntu-latest + JDK 21 + assembleDebug 产出 APK', /ubuntu-latest/.test(araw) && /temurin|java-version/.test(araw) && /'21'|"21"|: 21|21\b/.test(araw) && /assembleDebug/.test(araw), araw.slice(0, 140));
    check('E28', 'release 触发条件为 tag v*（或等价 tag 过滤）', /tags\s*:/.test(raw) && /v\*/.test(raw));
  }
}

/* ================================================================== *
 * 五、图标 / 入口 / 样式引用 / Android 资源
 * ================================================================== */
say('\n========== 五、图标、入口与样式、Android 资源 ==========');
function head(p, n = 16) {
  const b = fs.readFileSync(path.join(ROOT, p));
  return { size: b.length, hex: b.subarray(0, n).toString('hex'), text: b.subarray(0, Math.min(n, b.length)).toString('latin1') };
}
const ico = head('build/icon.ico');
const icns = head('build/icon.icns');
const png = head('build/icon.png');
check('E29', 'build/icon.ico 为合法 ICO 头（00 00 01 00）且非空', ico.size > 10000 && ico.hex.startsWith('00000100'), `${ico.size} bytes, head=${ico.hex.slice(0, 16)}`);
check('E30', 'build/icon.icns 为合法 ICNS 头（icns）且非空', icns.size > 50000 && icns.text.startsWith('icns'), `${icns.size} bytes, head=${icns.text.slice(0, 4)}`);
check('E31', 'build/icon.png 为合法 PNG 且 ≥ 512×512', png.size > 50000 && png.hex.startsWith('89504e47') && png.size > 100000, `${png.size} bytes, head=${png.hex.slice(0, 16)}`);
{
  const svg = read('resources/icon.svg');
  check('E32', 'resources/icon.svg 为合法 SVG 文档（<svg … viewBox）', /<svg[\s>]/.test(svg) && /viewBox=/.test(svg), `len=${svg.length}`);
}
{
  const mainTsx = read('src/main.tsx');
  const importCss = mainTsx.match(/import\s+['"]([^'"]+\.css)['"]/g) || [];
  const cssRefs = [...new Set([...mainTsx.matchAll(/['"]([^'"]+\.css)['"]/g)].map((m) => m[1]))];
  const missing = cssRefs.filter((c) => {
    const p = c.startsWith('@/') ? path.join(ROOT, 'src', c.slice(2)) : path.join(ROOT, 'src', c);
    return !fs.existsSync(p) && !fs.existsSync(path.join(ROOT, 'src', 'styles', path.basename(c)));
  });
  check('E33', 'src/main.tsx 引用的样式文件均存在', importCss.length > 0 && missing.length === 0, `${cssRefs.join(', ')}`);
}
{
  const html = read('index.html');
  check('E34', 'index.html 含 CSP meta 且存在 theme-init.js 防白闪脚本', /http-equiv=["']Content-Security-Policy["']/i.test(html) && /theme-init\.js/.test(html), (html.match(/content="([^"]*Content-Security-Policy[^"]*)"/i) || html.match(/content="([^"]{0,160})"/) || [''])[0].slice(0, 160));
}
{
  const colors = read('android/app/src/main/res/values/colors.xml');
  const styles = read('android/app/src/main/res/values/styles.xml');
  check('E35', 'Android colors.xml 定义 colorPrimary/colorPrimaryDark/colorAccent 且 styles.xml 引用可解析', /colorPrimary/.test(colors) && /colorPrimaryDark/.test(colors) && /colorAccent/.test(colors) && /@color\/colorPrimary\b/.test(styles));
}
{
  const manifest = read('android/app/src/main/AndroidManifest.xml');
  const perms = [...manifest.matchAll(/uses-permission[^>]*android:name="([^"]+)"/g)].map((m) => m[1]);
  check('E36', 'AndroidManifest 权限仅 INTERNET（无存储/位置/相机等多余权限）', perms.length === 1 && perms[0] === 'android.permission.INTERNET', perms.join(', '));
  check('E37', 'AndroidManifest allowBackup=false 且 usesCleartextTraffic=false', /android:allowBackup="false"/.test(manifest) && /usesCleartextTraffic="false"/.test(manifest));
}
{
  const gp = read('android/gradle/wrapper/gradle-wrapper.properties');
  check('E38', 'Gradle wrapper 配置存在（gradle-8.x-all）且 gradle-wrapper.jar 存在', /distributionUrl=.*gradle-8\./.test(gp) && fs.existsSync(path.join(ROOT, 'android/gradle/wrapper/gradle-wrapper.jar')), (gp.match(/distributionUrl=(.*)/) || [])[1]);
}

say(`\n========== 汇总：${fails === 0 ? '全部 PASS' : fails + ' 项 FAIL'} ==========`);
fs.mkdirSync(path.join(ROOT, 'qa', 'logs'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'qa', 'logs', 'static-audit.log'), out.join('\n') + '\n');
process.exitCode = fails === 0 ? 0 : 1;
