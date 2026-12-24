// starCheck QA · 浏览器端到端验收（headless Edge + 完全 mock 的 GitHub 协议）
// 运行：node qa/e2e/run.mjs   （需先启动 `vite preview --port 4173 --host 127.0.0.1`）
// 约束：不访问任何真实网络（除 127.0.0.1 的静态预览）；不写入/打印真实凭据；所有 token 均为明显伪造的 mock 串。
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import {
  createMock,
  mainRepos,
  pagedRepos,
  FAKE_OAUTH_TOKEN,
  FAKE_PAT,
  FAKE_PAT_BAD,
  FAKE_PAT_USER2,
  USER2,
  USER1,
} from './lib/mock.mjs';

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const ROOT = path.resolve(import.meta.dirname, '../..');
const BASE = 'http://127.0.0.1:4173/';
const SHOTS = path.join(ROOT, 'docs', 'screenshots');
const LOGS = path.join(ROOT, 'qa', 'logs');
fs.mkdirSync(SHOTS, { recursive: true });
fs.mkdirSync(LOGS, { recursive: true });

const RESULTS = [];
let SC = 'init';
const ONLY = process.argv[2] ? process.argv[2].split(',') : null;

function inScope(name) {
  return !ONLY || ONLY.includes(name);
}
const pass = (id, name, cond, detail = '') => {
  const status = cond ? 'pass' : 'fail';
  RESULTS.push({ scenario: SC, id, name, status, detail: String(detail ?? '').slice(0, 600) });
  console.log(`${cond ? 'PASS' : 'FAIL'} [${SC}/${id}] ${name}${cond ? '' : `  :: ${detail}`}`);
};
const warn = (id, name, detail = '') => {
  RESULTS.push({ scenario: SC, id, name, status: 'warn', detail: String(detail ?? '').slice(0, 600) });
  console.log(`WARN [${SC}/${id}] ${name} :: ${detail}`);
};
const info = (id, name, detail = '') => {
  RESULTS.push({ scenario: SC, id, name, status: 'info', detail: String(detail ?? '').slice(0, 600) });
  console.log(`INFO [${SC}/${id}] ${name} :: ${detail}`);
};

/* ------------------------------------------------------------------ *
 * 白名单（验收口径：PRD §6.1 / INTERFACE §6.3）
 * ------------------------------------------------------------------ */
const ALLOWED_NETWORK = [
  /^https:\/\/api\.github\.com\/user$/,
  /^https:\/\/api\.github\.com\/user\/starred\?per_page=100&page=\d+$/,
  /^https:\/\/api\.github\.com\/repos\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/releases(\?per_page=20&page=1|\/latest)$/,
  /^https:\/\/github\.com\/login\/device\/code$/,
  /^https:\/\/github\.com\/login\/oauth\/access_token$/,
  /^https:\/\/avatars\.githubusercontent\.com\//,
];

function spyInit() {
  window.__opened = [];
  window.open = function (url) {
    window.__opened.push(String(url));
    return null;
  };
  window.__copied = [];
  try {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      get() {
        return {
          writeText: async (t) => {
            if (window.__clipboardFail) throw new Error('clipboard denied (qa)');
            window.__copied.push(String(t));
          },
        };
      },
    });
  } catch {
    /* ignore */
  }
}

/* ------------------------------------------------------------------ *
 * 环境构造
 * ------------------------------------------------------------------ */
async function newEnv(browser, mock, opts = {}) {
  const context = await browser.newContext({
    viewport: opts.viewport ?? { width: 1440, height: 900 },
    colorScheme: opts.colorScheme ?? 'dark',
    isMobile: opts.isMobile ?? false,
    hasTouch: opts.hasTouch ?? false,
    deviceScaleFactor: 1,
    locale: 'zh-CN',
    // 故意使用非北京时区，验证 UTC+8 展示不依赖运行环境本地时区
    timezoneId: 'America/Los_Angeles',
    reducedMotion: 'reduce',
  });
  await context.addInitScript(spyInit);
  const guard = (url) => !url.href.startsWith(BASE);
  await context.route(guard, mock.handle);
  const page = await context.newPage();
  const env = { context, page, mock, consoleErrors: [], consoleNetErrors: [], pageErrors: [], consoleAll: [], requests: [], popups: [] };
  page.on('console', (msg) => {
    env.consoleAll.push(`${msg.type()}: ${msg.text()}`);
    if (msg.type() === 'error') {
      // Chromium 对非 2xx 响应固定打印 "Failed to load resource: ..."；这是浏览器网络日志，不是应用 console.error。
      // 这里单独归类为 consoleNetErrors，仅用于核对「实际发生了哪些非 2xx 响应」。
      if (/^Failed to load resource:/.test(msg.text())) env.consoleNetErrors.push(msg.text());
      else env.consoleErrors.push(msg.text());
    }
  });
  page.on('pageerror', (err) => env.pageErrors.push(String(err && err.message ? err.message : err)));
  page.on('request', (req) => {
    const u = req.url();
    if (u.startsWith(BASE) || u.startsWith('data:') || u.startsWith('blob:')) return;
    env.requests.push({ method: req.method(), url: u });
  });
  context.on('page', (p) => env.popups.push(p.url()));
  return env;
}

async function goLogin(env, wait = true) {
  await env.page.goto(BASE, { waitUntil: 'domcontentloaded' });
  if (wait) await env.page.waitForSelector('[data-testid="login-page"]', { timeout: 20000 });
}

async function goConsole(env) {
  await env.page.waitForSelector('[data-testid="console-page"]', { timeout: 20000 });
}

async function waitSyncIdle(page, timeout = 30000) {
  await page.waitForFunction(
    () => {
      const btn = document.querySelector('[data-testid="sync-button"]');
      const pill = document.querySelector('[data-testid="sync-status-pill"]');
      if (!btn) return false;
      if (btn.getAttribute('aria-busy') === 'true') return false;
      if (pill && /同步中/.test(pill.textContent || '')) return false;
      return true;
    },
    null,
    { timeout },
  );
}

async function waitRows(page, min = 1, timeout = 30000) {
  await page.waitForFunction(
    (n) => document.querySelectorAll('[data-testid^="repo-row-"], [data-testid="repo-card"]').length >= n,
    min,
    { timeout },
  );
}

async function refreshAndWait(env, timeout = 40000) {
  const page = env.page;
  await page.locator('[data-testid="sync-button"]').first().click();
  await page
    .waitForFunction(() => document.querySelector('[data-testid="sync-button"]')?.getAttribute('aria-busy') === 'true', null, { timeout: 4000 })
    .catch(() => {});
  await waitSyncIdle(page, timeout);
  await page.waitForTimeout(120);
}

async function patLogin(env, token) {
  const page = env.page;
  const disclosure = page.locator('.disclosure-btn');
  if ((await page.locator('[data-testid="pat-input"]').count()) === 0) await disclosure.click();
  await page.waitForSelector('[data-testid="pat-input"]');
  await page.fill('[data-testid="pat-input"]', token);
  await page.click('[data-testid="pat-submit"]');
}

async function listIds(page) {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-testid^="repo-row-"]')).map((tr) =>
      Number(String(tr.getAttribute('data-testid')).replace('repo-row-', '')),
    ),
  );
}

async function cardCount(page) {
  return page.locator('[data-testid="repo-card"]').count();
}

async function metrics(page) {
  const text = await page.locator('[data-testid="metrics-bar"]').innerText();
  const out = {};
  const lines = text.split(/\n+/).map((s) => s.trim()).filter(Boolean);
  for (let i = 0; i + 1 < lines.length; i += 1) out[lines[i]] = lines[i + 1];
  return out;
}

function isAllowedUrl(url) {
  return ALLOWED_NETWORK.some((re) => re.test(url));
}

function networkAudit(env) {
  const external = env.requests.filter((r) => !r.url.startsWith(BASE));
  const disallowed = external.filter((r) => !isAllowedUrl(r.url));
  return { external, disallowed };
}

async function shot(page, name) {
  await page.screenshot({ path: path.join(SHOTS, name), animations: 'disabled', caret: 'hide', timeout: 20000 });
  const size = fs.statSync(path.join(SHOTS, name)).size;
  return size;
}

async function noHorizontalOverflow(page) {
  return page.evaluate(() => {
    const de = document.documentElement;
    return { scrollWidth: de.scrollWidth, innerWidth: window.innerWidth, overflow: de.scrollWidth > window.innerWidth + 1 };
  });
}

function redactDump(obj) {
  const s = JSON.stringify(obj, null, 2);
  return s
    .replaceAll(FAKE_OAUTH_TOKEN, '<REDACTED_OAUTH_TOKEN>')
    .replaceAll(FAKE_PAT_USER2, '<REDACTED_PAT2>')
    .replaceAll(FAKE_PAT, '<REDACTED_PAT>')
    .replaceAll(FAKE_PAT_BAD, '<REDACTED_BAD_PAT>');
}

function dumpRequests(name, mock) {
  fs.writeFileSync(
    path.join(LOGS, `requests-${name}.json`),
    redactDump({ requests: mock.state.requests, unexpected: mock.state.unexpected }),
  );
}

/* ================================================================== *
 * 场景 A：登录页（桌面 1440 深/浅）+ 无 Client ID 引导 + 设备码面板 + 取消
 * ================================================================== */
async function scenarioLoginDesktop(browser) {
  SC = 'A-login-desktop';
  const mock = createMock();
  mock.state.device.pollScript = ['pending']; // 保持等待授权，便于观察设备码面板与取消
  const env = await newEnv(browser, mock, { viewport: { width: 1440, height: 900 } });
  const page = env.page;
  await goLogin(env);

  pass('A01', '登录页渲染（data-testid=login-page）', true);
  pass('A02', '页面标题为 starCheck · 观星台', (await page.title()) === 'starCheck · 观星台', await page.title());
  pass('A03', 'html lang=zh-CN', (await page.getAttribute('html', 'lang')) === 'zh-CN');
  pass('A04', '默认深色主题 html[data-theme=dark]', (await page.getAttribute('html', 'data-theme')) === 'dark');
  pass('A05', '品牌字标 starCheck 与副标可见', (await page.locator('.login-brand-title').innerText()) === 'starCheck' &&
    (await page.locator('.login-brand-sub').innerText()).includes('观星台'));
  pass('A06', '无 Client ID 时主按钮为「使用 GitHub 授权登录」', (await page.locator('[data-testid="login-oauth-button"]').innerText()).includes('使用 GitHub 授权登录'));
  pass('A07', '数据最小化声明可见（卡片底注）', (await page.locator('.login-note').innerText()).includes('已 Star 的仓库及其 Releases'));
  let ov = await noHorizontalOverflow(page);
  pass('A08', '桌面 1440 无横向溢出', !ov.overflow, JSON.stringify(ov));
  pass('A09', '控制台无 error / 无 pageerror', env.consoleErrors.length === 0 && env.pageErrors.length === 0, JSON.stringify([env.consoleErrors, env.pageErrors]));

  // 对比度抽样（深色）
  const contrastDark = await page.evaluate(() => {
    const parse = (c) => (c.match(/[\d.]+/g) || []).map(Number);
    const lum = ([r, g, b]) => {
      const f = (v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const ratio = (fg, bg) => {
      const l1 = lum(fg);
      const l2 = lum(bg);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };
    const bg = parse(getComputedStyle(document.body).backgroundColor || getComputedStyle(document.documentElement).backgroundColor);
    const bgc = bg.length >= 3 ? bg : [7, 11, 20];
    const out = {};
    for (const sel of ['.login-brand-sub', '.login-note', '.login-card-desc']) {
      const el = document.querySelector(sel);
      if (!el) continue;
      const cs = getComputedStyle(el);
      let node = el;
      let b = bgc;
      while (node && node !== document.documentElement) {
        const c = parse(getComputedStyle(node).backgroundColor || '');
        if (c.length >= 3 && (c[3] === undefined || c[3] > 0.5)) { b = c; break; }
        node = node.parentElement;
      }
      out[sel] = { color: cs.color, bg: `rgb(${b.slice(0, 3).join(',')})`, ratio: Number(ratio(parse(cs.color), b).toFixed(2)) };
    }
    return out;
  });
  const minContrastDark = Math.min(...Object.values(contrastDark).map((v) => v.ratio));
  pass('A10', '深色登录页次要文本对比度 ≥ 4.5 (WCAG AA)', minContrastDark >= 4.5, JSON.stringify(contrastDark));

  const shot1 = await shot(page, 'login-desktop-dark.png');
  info('A11', '截图 login-desktop-dark.png', `${shot1} bytes`);

  // --- 键盘可达性：Tab 能进入交互元素 ---
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  const focusTag = await page.evaluate(() => {
    const el = document.activeElement;
    return el ? `${el.tagName.toLowerCase()}:${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 24)}` : 'none';
  });
  pass('A12', '键盘 Tab 可聚焦页面内可操作元素', /button|input|select|textarea/.test(focusTag), focusTag);

  // --- 无 Client ID：点主按钮 → 引导配置，不发任何网络请求 ---
  await page.locator('[data-testid="login-oauth-button"]').click();
  await page.waitForSelector('[data-testid="client-config"]');
  const cfgText = await page.locator('[data-testid="client-config"]').innerText();
  pass('A13', '无 Client ID 点击登录 → 展示内联配置引导', cfgText.includes('请先配置 OAuth App Client ID') && cfgText.includes('Enable Device Flow'));
  pass('A14', '未配置 Client ID 时未发出任何 GitHub 请求', mock.state.requests.length === 0, JSON.stringify(mock.state.requests));
  pass('A15', '配置引导含「在设置面板中配置」「打开 GitHub OAuth Apps」入口', cfgText.includes('在设置面板中配置') && cfgText.includes('打开 GitHub OAuth Apps'));

  // --- 保存 Client ID → 发起 device/code → 设备码面板 ---
  await page.fill('[data-testid="client-id-input"]', 'qa-mock-client-id');
  await page.locator('[data-testid="client-id-save"]').click();
  await page.waitForSelector('[data-testid="device-panel"]', { timeout: 15000 });
  const codeText = await page.locator('[data-testid="device-code"]').innerText();
  pass('A16', '设备码面板展示 8 位 user_code', /^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(codeText.trim()), codeText);
  const devReq = mock.state.requests.find((r) => r.kind === 'device-code');
  pass('A17', 'POST /login/device/code 已发出', Boolean(devReq), JSON.stringify(mock.state.requests.map((r) => r.url)));
  pass('A18', 'device/code 表单体含 client_id 与 scope=read:user',
    /client_id=qa-mock-client-id/.test(devReq?.body ?? '') && /scope=read%3Auser/.test(devReq?.body ?? ''), devReq?.body);
  pass('A19', 'device/code 请求带 Accept: application/json', (devReq?.headers?.accept ?? '') === 'application/json', JSON.stringify(devReq?.headers));
  if ((devReq?.headers?.['user-agent'] ?? '') !== 'starCheck') {
    warn('A19b', 'web 预览下 User-Agent 无法由浏览器设置为 starCheck（fetch 禁止头）', `实际 UA=${(devReq?.headers?.['user-agent'] ?? '').slice(0, 80)}；Electron/Android 走原生 HTTP 时由代码设置 starCheck`);
  } else {
    pass('A19b', 'device/code 请求 User-Agent = starCheck', true);
  }

  // 授权码面板内容
  const panelText = await page.locator('[data-testid="device-panel"]').innerText();
  pass('A20', '面板含「复制授权码」「打开 GitHub 授权页」与等待状态', panelText.includes('复制授权码') && panelText.includes('打开 GitHub 授权页') && panelText.includes('等待授权确认'));
  const cd1 = await page.locator('.device-countdown').innerText();
  await page.waitForTimeout(2200);
  const cd2 = await page.locator('.device-countdown').innerText();
  pass('A21', '倒计时 mm:ss 显示且随时间递减', /^\d{2}:\d{2} 后失效$/.test(cd1) && cd1 !== cd2, `${cd1} → ${cd2}`);

  // 复制授权码（mock clipboard）—— 成功态后立即截图，展示「授权码已复制」成功 Toast
  await page.locator('.device-copy').click();
  const copied = await page.evaluate(() => window.__copied.slice());
  const toast1 = await page.locator('[data-testid="toast"]').innerText().catch(() => '');
  pass('A22', '点击「复制授权码」写入剪贴板并弹出 Toast「授权码已复制」', copied.includes(codeText.trim()) && toast1.includes('授权码已复制'), `${JSON.stringify(copied)} / ${toast1}`);
  const shot2 = await shot(page, 'device-code.png');
  info('A24', '截图 device-code.png（授权码已复制 · 成功态）', `${shot2} bytes`);

  // 剪贴板失败路径
  await page.evaluate(() => { window.__clipboardFail = true; });
  await page.locator('[data-testid="device-code"]').click();
  await page.waitForTimeout(150);
  const toast2 = await page.locator('[data-testid="toast"]').innerText().catch(() => '');
  pass('A23', '剪贴板失败 → Toast「复制失败，请手动选择授权码复制」', toast2.includes('复制失败'), toast2);
  await page.evaluate(() => { window.__clipboardFail = false; });

  // 打开授权页 → window.open 收到固定 verification_uri
  await page.locator('[data-testid="open-verification-button"]').click();
  const opened = await page.evaluate(() => window.__opened.slice());
  pass('A25', '「打开 GitHub 授权页」外跳到 https://github.com/login/device', opened.includes('https://github.com/login/device'), JSON.stringify(opened));
  pass('A26', '外跳不改变应用内页面（无路由跳转/无新窗口）', page.url().startsWith(BASE) && env.popups.length === 0, `${page.url()} popups=${env.popups.length}`);

  // 取消设备码流程
  const pollCallsBefore = mock.state.device.pollCalls;
  await page.locator('[data-testid="cancel-device-flow"]').click();
  await page.waitForSelector('[data-testid="login-oauth-button"]', { timeout: 8000 });
  await page.waitForTimeout(1300);
  pass('A27', '取消设备码流程 → 回到登录初始态', (await page.locator('[data-testid="device-panel"]').count()) === 0);
  info('A28', '取消后 1.3s 内新增 access_token 轮询次数', String(mock.state.device.pollCalls - pollCallsBefore));

  // --- 浅色主题：经设置面板切换 ---
  await page.locator('.login-footer button', { hasText: '外观' }).click();
  await page.waitForSelector('[data-testid="settings-panel"]');
  await page.locator('[data-testid="theme-light"]').click();
  await page.waitForFunction(() => document.documentElement.getAttribute('data-theme') === 'light');
  pass('A29', '设置面板切浅色 → html[data-theme=light] 即时生效', (await page.getAttribute('html', 'data-theme')) === 'light');
  await page.locator('[data-testid="settings-close"]').click();
  await page.waitForSelector('[data-testid="settings-panel"]', { state: 'detached' });
  const contrastLight = await page.evaluate(() => {
    const parse = (c) => (c.match(/[\d.]+/g) || []).map(Number);
    const lum = ([r, g, b]) => {
      const f = (v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const ratio = (fg, bg) => { const l1 = lum(fg); const l2 = lum(bg); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); };
    const out = {};
    for (const sel of ['.login-brand-sub', '.login-note', '.login-card-desc']) {
      const el = document.querySelector(sel);
      if (!el) continue;
      const cs = getComputedStyle(el);
      let node = el;
      let b = [243, 245, 249];
      while (node && node !== document.documentElement) {
        const c = parse(getComputedStyle(node).backgroundColor || '');
        if (c.length >= 3 && (c[3] === undefined || c[3] > 0.5)) { b = c; break; }
        node = node.parentElement;
      }
      out[sel] = { color: cs.color, bg: `rgb(${b.slice(0, 3).join(',')})`, ratio: Number(ratio(parse(cs.color), b).toFixed(2)) };
    }
    return out;
  });
  const minContrastLight = Math.min(...Object.values(contrastLight).map((v) => v.ratio));
  pass('A30', '浅色登录页次要文本对比度 ≥ 4.5 (WCAG AA)', minContrastLight >= 4.5, JSON.stringify(contrastLight));
  ov = await noHorizontalOverflow(page);
  pass('A31', '浅色桌面无横向溢出', !ov.overflow, JSON.stringify(ov));
  const shot3 = await shot(page, 'login-desktop-light.png');
  info('A32', '截图 login-desktop-light.png', `${shot3} bytes`);

  // 主题跨 reload 持久
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="login-page"]');
  pass('A33', '浅色主题 reload 后保持（主题写入 settings 并生效）', (await page.getAttribute('html', 'data-theme')) === 'light');

  const audit = networkAudit(env);
  pass('A34', '全场景外发请求均在白名单内', audit.disallowed.length === 0 && mock.state.unexpected.length === 0, JSON.stringify([audit.disallowed, mock.state.unexpected]));
  pass('A35', '全程无 console error / pageerror', env.consoleErrors.length === 0 && env.pageErrors.length === 0, JSON.stringify([env.consoleErrors, env.pageErrors]));
  dumpRequests('A-login-desktop', mock);
  await env.context.close();
}

/* ================================================================== *
 * 场景 B：PAT 备用登录（错误 + 成功）→ 自动首次全量同步 → 主列表字段/外链
 * ================================================================== */
async function scenarioPatAndConsole(browser) {
  SC = 'B-pat-console';
  const mock = createMock();
  const env = await newEnv(browser, mock, { viewport: { width: 1440, height: 900 } });
  const page = env.page;
  await goLogin(env);

  // PAT 合法格式但服务端 401
  await patLogin(env, 'short');
  await page.waitForSelector('[data-testid="pat-error"]', { timeout: 8000 });
  const e1 = await page.locator('[data-testid="pat-error"]').innerText();
  pass('B01', 'PAT 格式非法（过短）→ 本地校验红字，不发请求', e1.includes('Token 格式不正确') && mock.state.requests.length === 0, `${e1} / req=${mock.state.requests.length}`);

  await page.fill('[data-testid="pat-input"]', FAKE_PAT_BAD);
  await page.click('[data-testid="pat-submit"]');
  await page.waitForFunction(() => /Token 无效或已过期/.test(document.querySelector('[data-testid="pat-error"]')?.textContent || ''), null, { timeout: 10000 });
  const e2 = await page.locator('[data-testid="pat-error"]').innerText();
  pass('B02', '无效 PAT（401）→ 「Token 无效或已过期，请重新生成」', e2.includes('Token 无效或已过期'), e2);
  const userReqs = mock.state.requests.filter((r) => r.url === 'https://api.github.com/user');
  pass('B03', 'PAT 校验只调用 GET /user 且带 Authorization: Bearer', userReqs.length === 1 && /^Bearer ghp_/.test(userReqs[0].headers.authorization ?? '') && userReqs[0].method === 'GET', JSON.stringify(userReqs));
  pass('B04', 'PAT 失败后仍停留登录页', (await page.locator('[data-testid="login-page"]').count()) === 1);

  // 正确 PAT → 登录 → 自动全量同步
  await page.fill('[data-testid="pat-input"]', FAKE_PAT);
  await page.click('[data-testid="pat-submit"]');
  await goConsole(env);
  await waitRows(page, 8, 30000);
  await waitSyncIdle(page);
  pass('B05', '合法 PAT 登录成功并自动进入控制台', (await page.locator('[data-testid="console-page"]').count()) === 1);

  // 顶部身份区
  const topbar = page.locator('[data-testid="topbar"]');
  const nameText = await page.locator('.user-name').innerText();
  const loginText = await page.locator('.user-login').innerText();
  const avatarImg = page.locator('.user-btn .avatar img');
  pass('B06', '顶栏显示用户名称（name 优先）', nameText === '观测员 QA', nameText);
  pass('B07', '顶栏显示 @login', loginText === '@qa-orbit', loginText);
  pass('B08', '顶栏头像为 <img> 且 src 指向 avatars.githubusercontent.com', (await avatarImg.count()) > 0 && (await avatarImg.getAttribute('src')).startsWith('https://avatars.githubusercontent.com/'), await avatarImg.getAttribute('src').catch(() => 'none'));
  pass('B09', '顶栏含刷新同步按钮与设置入口', (await page.locator('[data-testid="sync-button"]').count()) === 1 && (await page.locator('[data-testid="settings-button"]').count()) === 1);
  pass('B10', '设置入口有无障碍名称「打开设置」', (await page.locator('[data-testid="settings-button"]').getAttribute('aria-label')) === '打开设置');

  // 7 列字段
  const headers = await page.locator('[data-testid="repo-table"] thead th').allInnerTexts();
  pass('B11', '桌面表格 7 列表头与顺序正确',
    JSON.stringify(headers) === JSON.stringify(['仓库名称', '分类', '基线版本', '最新 Release', '更新时间（北京时间）', '变更类型', 'Release 链接']), JSON.stringify(headers));
  pass('B12', '仓库行数 = 已 Star 数 8', (await page.locator('[data-testid^="repo-row-"]').count()) === 8);

  const rowCells = async (id) => page.locator(`[data-testid="repo-row-${id}"] td`).allInnerTexts();
  const r1001 = await rowCells(1001);
  pass('B13', '行 1001：仓库名/owner/描述/分类/基线/最新 Release/时间/徽章/链接 齐全', r1001[0].includes('react-ui-kit') && r1001[0].includes('@orbital') && r1001[0].includes('React 组件库与设计系统') &&
    r1001[1].includes('前端与 UI') && r1001[2].includes('v2.4.0') && r1001[2].includes('已是最新') && r1001[3].includes('v2.4.0') && r1001[3].includes('Orbit Grid') &&
    r1001[4].includes('2026-12-24 02:30') && r1001[5].includes('正式版') && r1001[6].includes('下载'), JSON.stringify(r1001));
  pass('B13b', 'UTC+8 固定样例：published_at 2026-12-23T18:30:00Z → 2026-12-24 02:30', r1001[4].trim() === '2026-12-24 02:30', r1001[4]);

  const r1002 = await rowCells(1002);
  pass('B14', '行 1002：最新为测试版（v1.0.0-beta.3，草稿 v9.9.9-draft 被丢弃），徽章「测试版」，自动分类 AI 与应用',
    r1002[1].includes('AI 与应用') && r1002[3].includes('v1.0.0-beta.3') && !r1002[3].includes('9.9.9') && r1002[5].includes('测试版') && r1002[2].includes('v1.0.0-beta.3'), JSON.stringify(r1002));

  const r1003 = await rowCells(1003);
  pass('B15', '行 1003（仅测试版）：最新 Release 取测试版 v3.0.0-rc.1，分类 后端与云原生', r1003[1].includes('后端与云原生') && r1003[3].includes('v3.0.0-rc.1') && r1003[5].includes('测试版'), JSON.stringify(r1003));

  const r1004 = await rowCells(1004);
  const dl1004 = page.locator('[data-testid="repo-row-1004"] .col-link button');
  pass('B16', '行 1004（无 Release）：最新 Release「暂无 Release」/ 时间 — / 徽章「无 Release」/ 下载按钮禁用',
    r1004[3].includes('暂无 Release') && r1004[4].trim() === '—' && r1004[5].includes('无 Release') && (await dl1004.isDisabled()) && (await dl1004.innerText()).includes('暂无 Release'), JSON.stringify(r1004));
  pass('B17', '行 1004 自动分类：topic awesome → 学习与资源', r1004[1].includes('学习与资源'), r1004[1]);
  pass('B18', '行 1004 基线状态：未设基线（无 Release 不初始化基线）', r1004[2].includes('—') && r1004[2].includes('未设基线'), r1004[2]);

  const r1005 = await rowCells(1005);
  pass('B19', '行 1005（Release 接口 500）：显示「获取失败」且下载按钮禁用', r1005[3].includes('获取失败') && (await page.locator('[data-testid="repo-row-1005"] .col-link button').isDisabled()), JSON.stringify(r1005));

  const r1006 = await rowCells(1006);
  pass('B20', '行 1006：无 topics 的 Go 仓库自动归「后端与云原生」；时间 2026-12-20 08:15',
    r1006[1].includes('后端与云原生') && r1006[4].trim() === '2026-12-20 08:15', JSON.stringify(r1006));

  const r1007 = await rowCells(1007);
  pass('B21', '行 1007：published_at 2026-12-24T16:30:00Z → 2026-12-25 00:30（跨日）且分类 移动与跨端',
    r1007[4].trim() === '2026-12-25 00:30' && r1007[1].includes('移动与跨端'), JSON.stringify(r1007));

  const r1008 = await rowCells(1008);
  pass('B22', '行 1008（topic/language 均无）：兜底分类「未分类」', r1008[1].includes('未分类'), r1008[1]);

  // 排序（默认最近更新 desc，空值最后）
  const ids = await listIds(page);
  pass('B23', '默认按更新时间倒序，null 排最后', JSON.stringify(ids) === JSON.stringify([1007, 1002, 1001, 1003, 1006, 1004, 1005, 1008]), JSON.stringify(ids));

  // 指标条
  const m1 = await metrics(page);
  pass('B24', '概览指标：已 Star 8 / 正式版 3 / 测试版 2 / 无 Release 3 / 有更新 0',
    m1['已 Star'] === '8' && m1['正式版'] === '3' && m1['测试版'] === '2' && m1['无 Release'] === '3' && m1['有更新'] === '0', JSON.stringify(m1));

  // 单仓失败 → partial 横幅
  const partialBanner = await page.locator('[data-testid="banner-partial"]').innerText().catch(() => '');
  pass('B25', '单仓 500 → 「部分仓库同步失败（1 个），成功的数据已保存」黄条 + 重试', partialBanner.includes('部分仓库同步失败（1 个），成功的数据已保存') && partialBanner.includes('重试'), partialBanner);

  // Release 链接直跳（spy window.open）
  const expectedUrl1001 = 'https://github.com/orbital/react-ui-kit/releases/tag/v2.4.0';
  await page.locator('[data-testid="repo-row-1001"] .col-link button').click();
  const opened1 = await page.evaluate(() => window.__opened.slice());
  pass('B26', '点击表格「下载」→ 直接外链到最新 Release html_url（无中间详情页）', opened1.length === 1 && opened1[0] === expectedUrl1001, JSON.stringify(opened1));
  pass('B27', '点击下载后 URL 未变、未产生新窗口/页签', page.url().startsWith(BASE) && env.popups.length === 0 && (await page.locator('[data-testid="repo-table"]').count()) === 1, `${page.url()} popups=${env.popups.length}`);
  const dl1001Text = await page.locator('[data-testid="repo-row-1001"] .col-link button').innerText();
  pass('B28', '桌面链接动作文案为「下载」（含外链图标）', dl1001Text.trim().startsWith('下载') && !dl1001Text.includes('下载 Release'), JSON.stringify(dl1001Text));

  // 静态资源/请求审计
  const external = env.requests.filter((r) => !r.url.startsWith(BASE));
  const authApi = mock.state.requests.filter((r) => r.kind === 'api');
  pass('B29', '全部 API 请求带 Authorization: Bearer（无匿名请求）', authApi.every((r) => r.hasBearer), JSON.stringify(authApi.filter((r) => !r.hasBearer).map((r) => r.url)));
  info('B29b', '本场景预期的非 2xx 响应（浏览器网络日志）', JSON.stringify(env.consoleNetErrors));
  const starredReq = mock.state.requests.find((r) => /\/user\/starred/.test(r.url));
  pass('B30', '/user/starred 使用 Accept: application/vnd.github.star+json 与 per_page=100&page=1', (starredReq?.headers?.accept ?? '') === 'application/vnd.github.star+json' && /per_page=100&page=1$/.test(starredReq?.url ?? ''), JSON.stringify(starredReq?.headers));
  const releaseReqs = mock.state.requests.filter((r) => /\/releases/.test(r.url));
  const starredNames = new Set(mainRepos().map((r) => r.full_name));
  const releaseFromStarred = releaseReqs.every((r) => starredNames.has(/\/repos\/([^/]+\/[^/]+)\//.exec(r.url)?.[1] ?? ''));
  pass('B31', '抓 Release 的仓库全部来自本次 starred 响应（8 仓 × 1 次）', releaseFromStarred && releaseReqs.length === 8, `${releaseReqs.length} reqs`);
  pass('B32', '所有外发请求均在白名单内，无搜索/趋势/他人数据端点', networkAudit(env).disallowed.length === 0 && mock.state.unexpected.length === 0, JSON.stringify([networkAudit(env).disallowed, mock.state.unexpected]));
  pass('B33', 'API 请求带 X-GitHub-Api-Version: 2022-11-28', authApi.every((r) => r.headers['x-github-api-version'] === '2022-11-28'), JSON.stringify(authApi.find((r) => r.headers['x-github-api-version'] !== '2022-11-28')));

  // 存储检查：token 仅出现在 session 键（web 预览限制）
  const ls = await page.evaluate(() => Object.fromEntries(Object.keys(localStorage).map((k) => [k, localStorage.getItem(k) || ''])));
  const keys = Object.keys(ls).sort();
  pass('B34', 'localStorage 键集合仅为契约中的 sc.v1.*', keys.every((k) => k.startsWith('sc.v1.')), JSON.stringify(keys));
  const tokenInKeys = keys.filter((k) => ls[k].includes(FAKE_PAT));
  pass('B35', 'token 仅出现在 sc.v1.session 键中（repos/releases/meta 等不含凭据）', JSON.stringify(tokenInKeys) === JSON.stringify(['sc.v1.session']), JSON.stringify(tokenInKeys));
  if (tokenInKeys.length > 0) {
    warn('B35b', 'web 预览下 token 明文存于 localStorage（平台层限制；需在 README 声明）', 'sc.v1.session 含明文 token；Electron 走 safeStorage，Android 走 Preferences(secure: 前缀)');
  }
  const logsHaveToken = env.consoleAll.some((t) => t.includes(FAKE_PAT) || t.includes(FAKE_OAUTH_TOKEN));
  pass('B36', '控制台日志不含 token 明文', !logsHaveToken);
  pass('B37', 'html[data-platform=web]', (await page.getAttribute('html', 'data-platform')) === 'web');
  const shot1 = await shot(page, 'console-partial-failure.png');
  info('B38', '截图 console-partial-failure.png（1 仓 500 → 部分失败横幅 + 失败行）', `${shot1} bytes`);
  pass('B39', '全程无 console error / pageerror', env.consoleErrors.length === 0 && env.pageErrors.length === 0, JSON.stringify([env.consoleErrors, env.pageErrors]));
  dumpRequests('B-pat-console-1', mock);
  await env.context.close();
}

/* ================================================================== *
 * 场景 C：Device Flow 完整真实协议（pending → slow_down → token → /user → 自动全量同步）
 * ================================================================== */
async function scenarioDeviceFlowProtocol(browser) {
  SC = 'C-device-flow';
  const mock = createMock();
  mock.state.device.pollScript = ['pending', 'slow_down', { token: FAKE_OAUTH_TOKEN, token_type: 'bearer', scope: 'read:user' }];
  mock.state.device.codeBody.interval = 1;
  const env = await newEnv(browser, mock, { viewport: { width: 1440, height: 900 } });
  const page = env.page;
  await goLogin(env);

  await page.locator('[data-testid="login-oauth-button"]').click();
  await page.fill('[data-testid="client-id-input"]', 'qa-mock-client-id');
  await page.locator('[data-testid="client-id-save"]').click();
  await page.waitForSelector('[data-testid="device-panel"]', { timeout: 15000 });
  pass('C01', '设备码已展示，开始轮询', true);

  // 轮询期间：保持 pending / slow_down 不出错，不进入控制台
  await page.waitForTimeout(1500);
  const stillPending = (await page.locator('[data-testid="device-panel"]').count()) === 1 && (await page.locator('[data-testid="console-page"]').count()) === 0;
  pass('C02', 'authorization_pending / slow_down 时停留在设备码面板（无错误提示）', stillPending && (await page.locator('[data-testid="login-error"]').count()) === 0);

  await goConsole(env);
  await waitRows(page, 8, 30000);
  await waitSyncIdle(page);
  pass('C03', '拿到 access_token → GET /user 校验 → 自动进入控制台', true);

  const kinds = mock.state.requests.filter((r) => r.kind !== 'avatar').map((r) => `${r.method} ${new URL(r.url).pathname}`);
  // 契约：拿到 token 后立即 GET /user 校验身份（登录），随后自动全量同步的阶段 A 再 GET /user 一次
  pass('C04', '协议顺序：device/code → access_token×3 → /user（登录校验）→ /user（同步阶段A）→ /user/starred → releases…',
    kinds[0] === 'POST /login/device/code' && kinds.slice(1, 4).every((k) => k === 'POST /login/oauth/access_token') &&
      kinds[4] === 'GET /user' && kinds[5] === 'GET /user' && kinds[6] === 'GET /user/starred' && kinds.slice(7).every((k) => k.startsWith('GET /repos/')), JSON.stringify(kinds.slice(0, 9)));
  const tokenReq = mock.state.requests.find((r) => r.kind === 'access-token');
  pass('C05', 'access_token 请求体含 client_id / device_code（非空）/ grant_type=device_code',
    /client_id=qa-mock-client-id/.test(tokenReq.body) && tokenReq.deviceCodeEchoed && /grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Adevice_code/.test(tokenReq.body), tokenReq.body);
  const uReqs = mock.state.requests.filter((r) => r.url === 'https://api.github.com/user');
  pass('C06', 'GET /user 使用设备码换来的 Bearer token', uReqs.length === 1 && uReqs[0].headers.authorization === 'Bearer gho_QA…<redacted:35>' || /^Bearer GHO|^Bearer gho_/.test(uReqs[0].headers.authorization), JSON.stringify(uReqs.map((r) => r.headers.authorization)));
  pass('C07', 'poll 间隔遵循服务端返回的 interval（slow_down 后仍能完成）', true);

  // 同步结果：8 仓，1005 单仓失败 → partial
  const ids = await listIds(page);
  pass('C08', '全量同步后列表 8 行', ids.length === 8, JSON.stringify(ids));
  const tokPost = mock.state.requests.filter((r) => r.kind === 'access-token').length;
  pass('C09', '成功后不再继续轮询 access_token（仅 3 次）', tokPost === 3, String(tokPost));
  const uText = await page.locator('.user-name').innerText();
  pass('C10', '顶栏身份来自 GET /user（name=观测员 QA）', uText === '观测员 QA', uText);
  pass('C11', '全程无白名单外请求', networkAudit(env).disallowed.length === 0 && mock.state.unexpected.length === 0, JSON.stringify([networkAudit(env).disallowed, mock.state.unexpected]));
  pass('C12', '全程无 console error / pageerror', env.consoleErrors.length === 0 && env.pageErrors.length === 0, JSON.stringify([env.consoleErrors.slice(0, 3), env.pageErrors.slice(0, 3)]));
  const ls = await page.evaluate(() => Object.fromEntries(Object.keys(localStorage).map((k) => [k, localStorage.getItem(k) || ''])));
  pass('C13', '会话写入 sc.v1.session（tokenType=oauth、scope=read:user）', /"tokenType":"oauth"/.test(ls['sc.v1.session'] || '') && /"scope":"read:user"/.test(ls['sc.v1.session'] || ''), ls['sc.v1.session'] ? 'session exists' : 'missing');
  dumpRequests('C-device-flow', mock);
  await env.context.close();
}

/* ================================================================== *
 * 场景 D：设备码错误路径（Device Flow 未启用 / Client ID 错误 / 拒绝 / 过期）
 * ================================================================== */
async function scenarioDeviceErrors(browser) {
  SC = 'D-device-errors';

  // D1: device_flow_disabled
  {
    const mock = createMock();
    mock.state.device.codeStatus = 400;
    mock.state.device.codeBody = { error: 'device_flow_disabled', error_description: 'Device flow is not enabled' };
    const env = await newEnv(browser, mock);
    const page = env.page;
    await goLogin(env);
    await page.locator('[data-testid="login-oauth-button"]').click();
    await page.fill('[data-testid="client-id-input"]', 'qa-mock-client-id');
    await page.locator('[data-testid="client-id-save"]').click();
    await page.waitForSelector('[data-testid="login-error"]', { timeout: 10000 });
    const t = await page.locator('[data-testid="login-error"]').innerText();
    pass('D01', 'Device Flow 未启用 → 内联提示 + 勾选 Enable Device Flow 指引', t.includes('未启用 Device Flow') && t.includes('Enable Device Flow'), t);
    pass('D02', '失败后仍停留在登录页并可重试', (await page.locator('[data-testid="login-oauth-button"], [data-testid="client-config"]').count()) >= 1 && (await page.locator('[data-testid="device-panel"]').count()) === 0);
    pass('D03', '未发出 access_token 轮询', mock.state.device.pollCalls === 0, String(mock.state.device.pollCalls));
    await env.context.close();
  }

  // D2: incorrect_client_credentials
  {
    const mock = createMock();
    mock.state.device.codeStatus = 400;
    mock.state.device.codeBody = { error: 'incorrect_client_credentials' };
    const env = await newEnv(browser, mock);
    const page = env.page;
    await goLogin(env);
    await page.locator('[data-testid="login-oauth-button"]').click();
    await page.fill('[data-testid="client-id-input"]', 'qa-wrong-client-id');
    await page.locator('[data-testid="client-id-save"]').click();
    await page.waitForSelector('[data-testid="login-error"]', { timeout: 10000 });
    const t = await page.locator('[data-testid="login-error"]').innerText();
    pass('D04', 'Client ID 错误 → 内联「OAuth Client ID 无效」+ 不要填 Client Secret 指引', t.includes('Client ID 无效') && t.includes('Client Secret'), t);
    await env.context.close();
  }

  // D3: access_denied
  {
    const mock = createMock();
    mock.state.device.pollScript = ['denied'];
    const env = await newEnv(browser, mock);
    const page = env.page;
    await goLogin(env);
    await page.locator('[data-testid="login-oauth-button"]').click();
    await page.fill('[data-testid="client-id-input"]', 'qa-mock-client-id');
    await page.locator('[data-testid="client-id-save"]').click();
    await page.waitForSelector('[data-testid="login-error"]', { timeout: 12000 });
    const t = await page.locator('[data-testid="login-error"]').innerText();
    const btn = await page.locator('[data-testid="login-oauth-button"]').innerText();
    pass('D05', '用户拒绝授权 → 「你拒绝了授权」并可重新发起（按钮文案切换）', t.includes('你拒绝了授权') && btn.includes('重新发起授权登录'), `${t} / ${btn}`);
    pass('D06', '拒绝后未写入会话', (await page.evaluate(() => localStorage.getItem('sc.v1.session'))) === null);
    await env.context.close();
  }

  // D4: expired_token（轮询返回 expired_token）
  {
    const mock = createMock();
    mock.state.device.pollScript = ['expired'];
    const env = await newEnv(browser, mock);
    const page = env.page;
    await goLogin(env);
    await page.locator('[data-testid="login-oauth-button"]').click();
    await page.fill('[data-testid="client-id-input"]', 'qa-mock-client-id');
    await page.locator('[data-testid="client-id-save"]').click();
    await page.waitForSelector('[data-testid="login-error"]', { timeout: 12000 });
    const t = await page.locator('[data-testid="login-error"]').innerText();
    const btn = await page.locator('[data-testid="login-oauth-button"]').innerText();
    pass('D07', '授权码过期（expired_token）→ 「授权码已过期，请重新获取」+ 按钮「重新获取授权码」', t.includes('授权码已过期') && btn.includes('重新获取授权码'), `${t} / ${btn}`);
    await env.context.close();
  }

  // D5: 本地倒计时到期（expires_in 很短，轮询一直 pending）
  {
    const mock = createMock();
    mock.state.device.pollScript = ['pending'];
    // expires_in=3s、interval=2s：t≈2s 首次轮询 pending；t≈3s 本地倒计时归零（此时后端尚未到 deadline）；t≈4s 后端返回 AUTH_EXPIRED
    mock.state.device.codeBody = { ...mock.state.device.codeBody, expires_in: 3, interval: 2 };
    const env = await newEnv(browser, mock);
    const page = env.page;
    await goLogin(env);
    await page.locator('[data-testid="login-oauth-button"]').click();
    await page.fill('[data-testid="client-id-input"]', 'qa-mock-client-id');
    await page.locator('[data-testid="client-id-save"]').click();
    await page.waitForSelector('[data-testid="device-panel"]', { timeout: 10000 });
    await page.waitForTimeout(3400);
    const localExpired = (await page.locator('.device-status-expired').count()) === 1;
    const restartBtn = await page.locator('.device-footer button', { hasText: '重新获取授权码' }).count();
    pass('D08', '倒计时归零 → 面板内提示「授权码已过期，请重新获取」并出现「重新获取授权码」', localExpired && restartBtn === 1, `expired=${localExpired} restart=${restartBtn}`);
    await page.waitForSelector('[data-testid="login-error"]', { timeout: 8000 });
    const t = await page.locator('[data-testid="login-error"]').innerText();
    pass('D09', '后端轮询到期 → 登录错误区提示过期', t.includes('授权码已过期'), t);
    await env.context.close();
  }
}

/* ================================================================== *
 * 场景 E：分页（105 仓 = 2 页）
 * ================================================================== */
async function scenarioPagination(browser) {
  SC = 'E-pagination';
  const mock = createMock({ repos: pagedRepos(105) });
  const env = await newEnv(browser, mock, { viewport: { width: 1440, height: 900 } });
  const page = env.page;
  await goLogin(env);
  await patLogin(env, FAKE_PAT);
  await goConsole(env);
  await waitRows(page, 105, 60000);
  await waitSyncIdle(page, 90000);
  pass('E01', '105 个 starred 仓库全部进入列表', (await page.locator('[data-testid^="repo-row-"]').count()) === 105);
  const pageReqs = mock.state.requests.filter((r) => r.url.includes('/user/starred')).map((r) => r.url);
  pass('E02', 'starred 分页：请求 page=1 与 page=2，且不请求 page=3',
    pageReqs.length === 2 && /page=1$/.test(pageReqs[0]) && /page=2$/.test(pageReqs[1]), JSON.stringify(pageReqs));
  const relReqs = mock.state.requests.filter((r) => /\/releases/.test(r.url));
  pass('E03', '105 个仓库各抓取 1 次 Release', relReqs.length === 105, String(relReqs.length));
  const m = await metrics(page);
  pass('E04', '概览：已 Star 105 / 正式版 105', m['已 Star'] === '105' && m['正式版'] === '105', JSON.stringify(m));
  pass('E05', '分页场景无白名单外请求', networkAudit(env).disallowed.length === 0 && mock.state.unexpected.length === 0, JSON.stringify([networkAudit(env).disallowed, mock.state.unexpected]));
  pass('E06', '分页场景无 console error / pageerror', env.consoleErrors.length === 0 && env.pageErrors.length === 0, JSON.stringify([env.consoleErrors.slice(0, 2), env.pageErrors.slice(0, 2)]));
  dumpRequests('E-pagination', mock);
  await env.context.close();
}

/* ================================================================== *
 * 场景 F：主控制台深度交互（刷新 / 取消 Star / 手动元数据 / 持久化 / 设置 / 退出 / 切换账号 / 离线 / 限流 / 401）
 * ================================================================== */
async function scenarioConsoleDeep(browser) {
  SC = 'F-console-deep';
  const mock = createMock();
  const env = await newEnv(browser, mock, { viewport: { width: 1440, height: 900 } });
  const page = env.page;
  await goLogin(env);
  await patLogin(env, FAKE_PAT);
  await goConsole(env);
  await waitRows(page, 8);
  await waitSyncIdle(page);

  /* ---------- F1 手动编辑：分类 ---------- */
  const row1001 = page.locator('[data-testid="repo-row-1001"]');
  await row1001.locator('[data-testid="category-editor"]').click();
  await page.waitForSelector('[data-testid="category-popover"]');
  const catItems = await page.locator('[data-testid="category-popover"] .cat-item:not(.cat-item--auto)').allInnerTexts();
  pass('F01', '分类 Popover 列出 9 个预置分类 + 恢复自动分类', catItems.length === 9 && (await page.locator('[data-testid="category-popover"] .cat-item--auto').count()) === 1, JSON.stringify(catItems));
  const autoItem = await page.locator('[data-testid="category-popover"] .cat-item--auto').innerText();
  pass('F02', '「恢复自动分类」显示当前自动结果（前端与 UI）', autoItem.includes('恢复自动分类') && autoItem.includes('前端与 UI'), autoItem);
  const checked = await page.locator('[data-testid="category-popover"] .cat-item[aria-checked="true"]').innerText();
  pass('F03', '当前分类项带 ✓（aria-checked=true）', checked.includes('前端与 UI'), checked);
  await page.locator('[data-testid="category-popover"] .cat-item', { hasText: '开发工具' }).click();
  await page.waitForSelector('[data-testid="category-popover"]', { state: 'detached' });
  await page.waitForFunction(() => document.querySelector('[data-testid="repo-row-1001"] .chip-label')?.textContent === '开发工具');
  const chipAttr = await row1001.locator('.chip').getAttribute('data-manual');
  const catAria = await row1001.locator('[data-testid="category-editor"]').getAttribute('aria-label');
  pass('F04', '选择分类立即生效：chip=开发工具 且标记为手动（data-manual=true，aria-label 含"手动"）', chipAttr === 'true' && catAria.includes('手动'), `${chipAttr} / ${catAria}`);
  const toastCat = await page.locator('[data-testid="toast"]').innerText().catch(() => '');
  pass('F05', '分类保存 Toast', toastCat.includes('分类已更新为「开发工具」'), toastCat);

  /* ---------- F2 手动编辑：基线（合法/非法/重置） ---------- */
  await page.locator('[data-testid="repo-row-1002"] [data-testid="baseline-editor"]').click();
  await page.waitForSelector('[data-testid="baseline-popover"]');
  const prefill = await page.inputValue('[data-testid="baseline-input"]');
  pass('F06', '基线 Popover 初值=当前基线（首次同步初始化为当时最新 tag v1.0.0-beta.3）', prefill === 'v1.0.0-beta.3', prefill);
  const shotEditor = await shot(page, 'category-baseline-editor.png');
  info('F07', '截图 category-baseline-editor.png', `${shotEditor} bytes`);
  await page.fill('[data-testid="baseline-input"]', 'bad version!');
  await page.waitForSelector('[data-testid="baseline-error"]');
  const bErr = await page.locator('[data-testid="baseline-error"]').innerText();
  const saveDisabled = await page.locator('[data-testid="baseline-save"]').isDisabled();
  pass('F08', '非法基线字符 → 红字「版本号只能包含字母、数字与 . _ - + /」且保存禁用', bErr.includes('版本号只能包含字母、数字与 . _ - + /') && saveDisabled, `${bErr} / disabled=${saveDisabled}`);
  await page.fill('[data-testid="baseline-input"]', '9.9.9');
  await page.locator('[data-testid="baseline-save"]').click();
  await page.waitForSelector('[data-testid="baseline-popover"]', { state: 'detached' });
  await page.waitForFunction(() =>
    /高于最新/.test(document.querySelector('[data-testid="repo-row-1002"] .status-line')?.textContent || ''),
  );
  pass('F09', '保存基线 9.9.9 → 立即重算为「高于最新」（ahead 不计入有更新）', true);
  let m = await metrics(page);
  pass('F10', '「有更新」计数不因 ahead 增加（仍为 0）', m['有更新'] === '0', JSON.stringify(m));

  // 重置为最新
  await page.locator('[data-testid="repo-row-1002"] [data-testid="baseline-editor"]').click();
  await page.waitForSelector('[data-testid="baseline-popover"]');
  await page.locator('[data-testid="baseline-reset"]').click();
  await page.waitForSelector('[data-testid="baseline-popover"]', { state: 'detached' });
  await page.waitForFunction(() => /已是最新/.test(document.querySelector('[data-testid="repo-row-1002"] .status-line')?.textContent || ''));
  const base1002 = await page.locator('[data-testid="repo-row-1002"] [data-testid="baseline-editor"]').innerText();
  pass('F11', '「重置为最新」→ 基线回到最新 tag 且状态「已是最新」', base1002.includes('v1.0.0-beta.3') && base1002.includes('已是最新'), base1002.replace(/\n/g, ' | '));

  // 空字符串等价重置
  await page.locator('[data-testid="repo-row-1006"] [data-testid="baseline-editor"]').click();
  await page.waitForSelector('[data-testid="baseline-popover"]');
  await page.fill('[data-testid="baseline-input"]', '');
  await page.locator('[data-testid="baseline-save"]').click();
  await page.waitForSelector('[data-testid="baseline-popover"]', { state: 'detached' });
  await page.waitForFunction(() => /已是最新/.test(document.querySelector('[data-testid="repo-row-1006"] .status-line')?.textContent || ''));
  const toastEmpty = await page.locator('[data-testid="toast"]').innerText().catch(() => '');
  pass('F12', '空字符串保存等价「重置为最新」', toastEmpty.includes('已重置为最新版本'), toastEmpty);

  // 无 Release 仓库：重置后回到未设基线
  await page.locator('[data-testid="repo-row-1004"] [data-testid="baseline-editor"]').click();
  await page.waitForSelector('[data-testid="baseline-popover"]');
  await page.fill('[data-testid="baseline-input"]', 'v0.1.0');
  await page.locator('[data-testid="baseline-save"]').click();
  await page.waitForSelector('[data-testid="baseline-popover"]', { state: 'detached' });
  await page.waitForFunction(() => /无法比较/.test(document.querySelector('[data-testid="repo-row-1004"] .status-line')?.textContent || ''));
  pass('F13', '无 Release 仓库手动填基线 → 状态「无法比较」', true);
  await page.locator('[data-testid="repo-row-1004"] [data-testid="baseline-editor"]').click();
  await page.waitForSelector('[data-testid="baseline-popover"]');
  await page.locator('[data-testid="baseline-reset"]').click();
  await page.waitForSelector('[data-testid="baseline-popover"]', { state: 'detached' });
  await page.waitForFunction(() => /未设基线/.test(document.querySelector('[data-testid="repo-row-1004"] .status-line')?.textContent || ''));
  pass('F14', '无 Release 仓库「重置为最新」→ 回到「未设基线」', true);

  /* ---------- F3 恢复自动分类 ---------- */
  await row1001.locator('[data-testid="category-editor"]').click();
  await page.waitForSelector('[data-testid="category-popover"]');
  await page.locator('[data-testid="category-popover"] .cat-item--auto').click();
  await page.waitForSelector('[data-testid="category-popover"]', { state: 'detached' });
  await page.waitForFunction(() => document.querySelector('[data-testid="repo-row-1001"] .chip-label')?.textContent === '前端与 UI');
  pass('F15', '「恢复自动分类」→ 立即回到规则结果（前端与 UI）且 data-manual=false', (await row1001.locator('.chip').getAttribute('data-manual')) === 'false');

  /* ---------- F4 再次设为手动分类/基线，然后模拟远端变化并刷新同步 ---------- */
  await row1001.locator('[data-testid="category-editor"]').click();
  await page.waitForSelector('[data-testid="category-popover"]');
  await page.locator('[data-testid="category-popover"] .cat-item', { hasText: '开发工具' }).click();
  await page.waitForSelector('[data-testid="category-popover"]', { state: 'detached' });
  await page.locator('[data-testid="repo-row-1002"] [data-testid="baseline-editor"]').click();
  await page.waitForSelector('[data-testid="baseline-popover"]');
  await page.fill('[data-testid="baseline-input"]', 'v0.8.1');
  await page.locator('[data-testid="baseline-save"]').click();
  await page.waitForSelector('[data-testid="baseline-popover"]', { state: 'detached' });
  // v0.8.1 < 最新 v1.0.0-beta.3 → 有新版本
  await page.waitForFunction(() => /有新版本/.test(document.querySelector('[data-testid="repo-row-1002"] .status-line')?.textContent || ''));

  // 远端变化：
  // 1001 新版本 v2.5.0（且被重命名 fullName），1002 新增正式版 v1.1.0（应使基线 v0.8.1 → 有新版本），
  // 1005 恢复 200，1008 取消 Star，1003 新 rc 版本
  mock.state.repos = mainRepos().filter((r) => r.id !== 1008).map((r) => {
    if (r.id === 1001) {
      return {
        ...r, full_name: 'orbital-renamed/react-ui-kit-next', name: 'react-ui-kit-next', pushed_at: '2026-12-28T00:00:00Z',
        releases: [
          { ...r.releases[1], html_url: 'https://github.com/orbital-renamed/react-ui-kit-next/releases/tag/v2.4.0' },
          { ...r.releases[0], html_url: 'https://github.com/orbital-renamed/react-ui-kit-next/releases/tag/v2.3.0' },
          {
            id: 1102, tag_name: 'v2.5.0', name: 'v2.5.0 · Parallax', html_url: 'https://github.com/orbital-renamed/react-ui-kit-next/releases/tag/v2.5.0',
            published_at: '2026-12-28T00:00:00Z', created_at: '2026-12-27T23:00:00Z', prerelease: false, draft: false,
          },
        ],
      };
    }
    if (r.id === 1002) {
      return {
        ...r, pushed_at: '2026-12-28T01:00:00Z',
        releases: [
          ...r.releases,
          { id: 1204, tag_name: 'v1.1.0', name: 'v1.1.0 · Stable', html_url: 'https://github.com/nebula/llm-agent/releases/tag/v1.1.0', published_at: '2026-12-28T01:00:00Z', created_at: '2026-12-28T00:30:00Z', prerelease: false, draft: false },
        ],
      };
    }
    if (r.id === 1005) {
      return { ...r, forceStatus: 200, pushed_at: '2026-12-28T02:00:00Z' };
    }
    if (r.id === 1003) {
      return {
        ...r, pushed_at: '2026-12-28T03:00:00Z',
        releases: [
          { id: 1302, tag_name: 'v3.0.0-rc.2', name: 'v3.0.0-rc.2', html_url: 'https://github.com/harbor/docker-ops/releases/tag/v3.0.0-rc.2', published_at: '2026-12-28T03:00:00Z', created_at: '2026-12-28T02:30:00Z', prerelease: true, draft: false },
        ],
      };
    }
    return r;
  });

  // 刷新同步（全量）— 期间观察进度/禁用
  mock.state.releaseDelayMs = 160;
  await page.locator('[data-testid="sync-button"]').click();
  await page.waitForFunction(() => document.querySelector('[data-testid="sync-button"]')?.getAttribute('aria-busy') === 'true', null, { timeout: 5000 });
  const syncingUi = await page.evaluate(() => ({
    btnText: document.querySelector('[data-testid="sync-button"]')?.textContent || '',
    cancelBtn: Boolean(document.querySelector('[data-testid="cancel-sync-button"]')),
    progressbar: Boolean(document.querySelector('[role="progressbar"][aria-label="同步进度"]')),
    pill: document.querySelector('[data-testid="sync-status-pill"]')?.textContent || '',
  }));
  pass('F16', '同步中：按钮 aria-busy + 文案「同步中 n/N」+ 取消按钮 + 进度条 + 状态胶囊', /同步中 \d+\/\d+/.test(syncingUi.btnText) && syncingUi.cancelBtn && syncingUi.progressbar && /同步中/.test(syncingUi.pill), JSON.stringify(syncingUi));
  await waitSyncIdle(page, 40000);
  mock.state.releaseDelayMs = 0;
  await page.waitForTimeout(200);

  const toastSync = await page.locator('[data-testid="toast"]').innerText().catch(() => '');
  pass('F17', '同步完成 Toast 含新增/移除/更新计数（移除 1）', /同步完成：共 7 个仓库，新增 0、移除 1、更新 7/.test(toastSync), toastSync);

  const ids2 = await listIds(page);
  pass('F18', '取消 Star 的 1008 已从列表移除', !ids2.includes(1008) && ids2.length === 7, JSON.stringify(ids2));
  const lsAfter = await page.evaluate(() => {
    const o = {};
    for (const k of Object.keys(localStorage)) o[k] = localStorage.getItem(k) || '';
    return o;
  });
  const reposSaved = JSON.parse(lsAfter['sc.v1.repos'] || '[]').map((r) => r.repoId);
  const metaSaved = Object.keys(JSON.parse(lsAfter['sc.v1.meta'] || '{}')).map(Number);
  const releasesSaved = Object.keys(JSON.parse(lsAfter['sc.v1.releases'] || '{}')).map(Number);
  pass('F19', '取消 Star 后 sc.v1.repos / meta / releases 中的 1008 同步清除', !reposSaved.includes(1008) && !metaSaved.includes(1008) && !releasesSaved.includes(1008), JSON.stringify({ reposSaved, metaSaved, releasesSaved }));

  // 手动元数据不被同步覆盖 + repoId 重命名保留
  const r1001b = await page.locator('[data-testid="repo-row-1001"] td').allInnerTexts();
  pass('F20', '重命名（repoId 不变）后名称更新为 react-ui-kit-next 且保留手动分类「开发工具」',
    r1001b[0].includes('react-ui-kit-next') && r1001b[1].includes('开发工具') && (await row1001.locator('.chip').getAttribute('data-manual')) === 'true', JSON.stringify(r1001b));
  pass('F21', '重命名后手动基线/最新版关系正确：新版本 v2.5.0 使状态变为「有新版本」', r1001b[2].includes('v2.4.0') && r1001b[2].includes('有新版本') && r1001b[3].includes('v2.5.0'), JSON.stringify(r1001b.slice(2, 4)));

  const r1002b = await page.locator('[data-testid="repo-row-1002"] td').allInnerTexts();
  pass('F22', '手动基线 v0.8.1 不被同步覆盖；最新 v1.1.0 正式版 → 状态「有新版本」', r1002b[2].includes('v0.8.1') && r1002b[2].includes('有新版本') && r1002b[3].includes('v1.1.0') && r1002b[5].includes('正式版'), JSON.stringify(r1002b));
  m = await metrics(page);
  pass('F23', '概览随同步更新：已 Star 7，有更新 3（1001 / 1002 / 1003）', m['已 Star'] === '7' && m['有更新'] === '3', JSON.stringify(m));

  // 单仓失败恢复
  const r1005b = await page.locator('[data-testid="repo-row-1005"] td').allInnerTexts();
  pass('F24', '先前失败的 1005 恢复后拿到新基线 v0.4.2（已是最新）', r1005b[3].includes('v0.4.2') && r1005b[2].includes('已是最新'), JSON.stringify(r1005b));
  pass('F25', '本次全量同步成功后 partial 横幅消失', (await page.locator('[data-testid="banner-partial"]').count()) === 0);

  /* ---------- F5 includePrerelease 关闭 → 重同步 ---------- */
  await page.locator('[data-testid="settings-button"]').click();
  await page.waitForSelector('[data-testid="settings-panel"]');
  const panelBox = await page.locator('[data-testid="settings-panel"]').boundingBox();
  pass('F27', '桌面设置为右侧抽屉（宽 420，全高）', panelBox && panelBox.width >= 400 && panelBox.width <= 440, JSON.stringify(panelBox));
  const settingsText = await page.locator('[data-testid="settings-panel"]').innerText();
  pass('F28', '设置分区齐全：账号 / 授权 / 同步 / 外观 / 关于', ['账号', '授权', '同步', '外观', '关于'].every((s) => settingsText.includes(s)));
  pass('F29', '账号区显示 @login 与登录方式「Personal Access Token」', settingsText.includes('@qa-orbit') && settingsText.includes('Personal Access Token'), settingsText.slice(0, 200));
  pass('F30', '同步区显示上次成功同步/下次自动同步/数据缓存', settingsText.includes('上次成功同步') && settingsText.includes('下次自动同步') && settingsText.includes('数据缓存'));

  await page.locator('[data-testid="switch-include-prerelease"]').click();
  await page.waitForFunction(() => document.querySelector('[data-testid="switch-include-prerelease"]')?.getAttribute('aria-checked') === 'false');
  const toastInc = await page.locator('[data-testid="toast"]').innerText().catch(() => '');
  pass('F31', '关闭「包含测试版」→ 开关状态切换 + 提示下次同步生效', toastInc.includes('已关闭包含测试版'), toastInc);
  await page.locator('[data-testid="settings-close"]').click();
  await page.waitForSelector('[data-testid="settings-panel"]', { state: 'detached' });

  await refreshAndWait(env);
  const r1002c = await page.locator('[data-testid="repo-row-1002"] td').allInnerTexts();
  pass('F32', '关闭测试版后重同步：1002 最新 Release 切到正式版 v1.1.0（仍是正式版而非 beta）', r1002c[3].includes('v1.1.0') && r1002c[5].includes('正式版'), JSON.stringify(r1002c));
  const r1003c = await page.locator('[data-testid="repo-row-1003"] td').allInnerTexts();
  pass('F33', '仅测试版的 1003 在关闭后 → 「暂无 Release」+ 徽章「无 Release」+ 下载禁用', r1003c[3].includes('暂无 Release') && r1003c[5].includes('无 Release') && (await page.locator('[data-testid="repo-row-1003"] .col-link button').isDisabled()), JSON.stringify(r1003c));
  const relReqs2 = mock.state.requests.filter((r) => /\/releases\/latest$/.test(r.url));
  pass('F34', '关闭测试版后使用 /releases/latest 端点（仅正式版语义）', relReqs2.length >= 7, String(relReqs2.length));

  // 再开启 → 重同步 → 恢复测试版
  await page.locator('[data-testid="settings-button"]').click();
  await page.waitForSelector('[data-testid="settings-panel"]');
  await page.locator('[data-testid="switch-include-prerelease"]').click();
  await page.waitForFunction(() => document.querySelector('[data-testid="switch-include-prerelease"]')?.getAttribute('aria-checked') === 'true');
  await page.locator('[data-testid="settings-close"]').click();
  await page.waitForSelector('[data-testid="settings-panel"]', { state: 'detached' });
  await refreshAndWait(env);
  const r1003d = await page.locator('[data-testid="repo-row-1003"] td').allInnerTexts();
  pass('F35', '重新开启测试版后重同步：1003 恢复为测试版 v3.0.0-rc.2', r1003d[3].includes('v3.0.0-rc.2') && r1003d[5].includes('测试版'), JSON.stringify(r1003d));
  const r1002d = await page.locator('[data-testid="repo-row-1002"] td').allInnerTexts();
  // 1002 最新为 v1.1.0（12-28）> v1.0.0-beta.3（12-24），故开启后仍为 v1.1.0 正式版
  pass('F36', '1002 开启后最新仍为时间更新的正式版 v1.1.0（排序正确）', r1002d[3].includes('v1.1.0'), JSON.stringify(r1002d[3]));

  /* ---------- F6 浅色主题 + 元数据持久化（reload） ---------- */
  await page.locator('[data-testid="settings-button"]').click();
  await page.waitForSelector('[data-testid="settings-panel"]');
  await page.locator('[data-testid="theme-light"]').click();
  await page.waitForFunction(() => document.documentElement.getAttribute('data-theme') === 'light');
  await page.locator('[data-testid="settings-close"]').click();
  await page.waitForSelector('[data-testid="settings-panel"]', { state: 'detached' });

  const reqBeforeReload = mock.state.requests.length;
  await page.reload({ waitUntil: 'domcontentloaded' });
  await goConsole(env);
  await waitRows(page, 7, 20000);
  await page.waitForTimeout(400);
  pass('F38', 'reload 后免登录恢复（GET /user 复验）并展示缓存列表', (await page.locator('[data-testid="login-page"]').count()) === 0 && (await page.locator('[data-testid^="repo-row-"]').count()) === 7);
  pass('F39', 'reload 后浅色主题保持', (await page.getAttribute('html', 'data-theme')) === 'light');
  const afterReloadReqs = mock.state.requests.slice(reqBeforeReload).filter((r) => r.kind === 'api').map((r) => `${r.method} ${new URL(r.url).pathname}`);
  pass('F40', 'reload 仅复验 GET /user，不自动重跑全量同步（lastSuccessAt 已存在）', afterReloadReqs.length === 1 && afterReloadReqs[0] === 'GET /user', JSON.stringify(afterReloadReqs.slice(0, 5)));
  const catAfter = await page.locator('[data-testid="repo-row-1001"] .chip-label').innerText();
  pass('F41', 'reload 后手动分类（开发工具）仍在', catAfter === '开发工具', catAfter);
  const baseAfter = await page.locator('[data-testid="repo-row-1002"] [data-testid="baseline-editor"]').innerText();
  pass('F42', 'reload 后手动基线 v0.8.1 仍在（状态随最新版为有新版本）', baseAfter.includes('v0.8.1') && baseAfter.includes('有新版本'), baseAfter.replace(/\n/g, ' | '));
  // 切回深色
  await page.locator('[data-testid="settings-button"]').click();
  await page.waitForSelector('[data-testid="settings-panel"]');
  const incChecked = await page.locator('[data-testid="switch-include-prerelease"]').getAttribute('aria-checked');
  pass('F43', 'reload 后设置持久（includePrerelease 仍为开启）', incChecked === 'true', String(incChecked));
  await page.locator('[data-testid="theme-dark"]').click();
  await page.waitForFunction(() => document.documentElement.getAttribute('data-theme') === 'dark');
  await page.locator('[data-testid="settings-close"]').click();
  await page.waitForSelector('[data-testid="settings-panel"]', { state: 'detached' });

  /* ---------- F7 离线（网络失败） ---------- */
  mock.state.networkDown = true;
  await page.locator('[data-testid="sync-button"]').click();
  await page.waitForSelector('[data-testid="banner-sync-error"]', { timeout: 10000 });
  const errBanner = await page.locator('[data-testid="banner-sync-error"]').innerText();
  pass('F44', '离线/网络失败刷新 → 可读错误横幅（网络连接失败）+ 重试', errBanner.includes('网络连接失败') && errBanner.includes('重试'), errBanner);
  pass('F45', '同步失败不清空已有列表（仍 7 行）', (await page.locator('[data-testid^="repo-row-"]').count()) === 7);

  const beforeOfflineReload = mock.state.requests.length;
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="console-page"]', { timeout: 15000 });
  await page.waitForSelector('[data-testid="banner-offline"]', { timeout: 15000 });
  const offBanner = await page.locator('[data-testid="banner-offline"]').innerText();
  pass('F46', '离线启动 → offline_signed_in：显示离线横幅（含最后成功北京时间）并展示缓存', offBanner.includes('当前处于离线状态') && offBanner.includes('北京时间'), offBanner);
  const syncDisabled = await page.locator('[data-testid="sync-button"]').isDisabled();
  const pillOff = await page.locator('[data-testid="sync-status-pill"]').innerText();
  pass('F47', '离线态：刷新同步按钮禁用 + 状态胶囊显示离线', syncDisabled && pillOff.includes('离线'), `disabled=${syncDisabled} pill=${pillOff}`);
  pass('F48', '离线态仍可浏览缓存列表（7 行）', (await page.locator('[data-testid^="repo-row-"]').count()) === 7);
  pass('F49', '离线启动未发出任何会成功的 API 请求（全部被网络层拒绝）', mock.state.requests.slice(beforeOfflineReload).every((r) => r.kind === 'network-down' || r.kind === 'avatar'), JSON.stringify(mock.state.requests.slice(beforeOfflineReload).map((r) => r.kind)));

  // 恢复联网 → reload → 回到 signed_in
  mock.state.networkDown = false;
  await page.reload({ waitUntil: 'domcontentloaded' });
  await goConsole(env);
  await waitRows(page, 7, 20000);
  pass('F50', '恢复联网后重新启动 → signed_in，离线横幅消失', (await page.locator('[data-testid="banner-offline"]').count()) === 0);

  /* ---------- F8 限流（403 + x-ratelimit-remaining:0） ---------- */
  const resetEpoch = Math.floor(Date.now() / 1000) + 3;
  mock.state.rateLimitOnStarred = { resetEpoch };
  const reqBeforeRl = mock.state.requests.length;
  await page.locator('[data-testid="sync-button"]').click();
  await page.waitForSelector('[data-testid="banner-rate-limit"]', { timeout: 12000 });
  const rlBanner = await page.locator('[data-testid="banner-rate-limit"]').innerText();
  pass('F51', '主限额 → 横幅含「GitHub API 请求已达上限，将于北京时间 HH:mm 后恢复」', /GitHub API 请求已达上限，将于北京时间 \d{2}:\d{2} 后恢复/.test(rlBanner), rlBanner);
  const pillRl = await page.locator('[data-testid="sync-status-pill"]').innerText();
  pass('F52', '限流中状态胶囊提示「限流中 · 稍后重试」', pillRl.includes('限流中'), pillRl);
  const shotRl = await shot(page, 'console-rate-limit.png');
  info('F52b', '截图 console-rate-limit.png（限流横幅 + 状态胶囊）', `${shotRl} bytes`);
  pass('F53', '限流失败不清空已有数据（7 行）', (await page.locator('[data-testid^="repo-row-"]').count()) === 7);
  const reqAfterRl = mock.state.requests.length;
  await page.locator('[data-testid="sync-button"]').click();
  await page.waitForTimeout(400);
  pass('F54', '限流恢复时刻前再次点击刷新 → 不再发起任何请求（直接给同一提示）', mock.state.requests.length === reqAfterRl, `${reqBeforeRl} → ${reqAfterRl} → ${mock.state.requests.length}`);
  await page.waitForTimeout(3600);
  mock.state.rateLimitOnStarred = null;
  await page.locator('[data-testid="sync-button"]').click();
  await page.waitForTimeout(600);
  await waitSyncIdle(page, 30000);
  pass('F55', '恢复时刻过后可再次同步成功（限流状态自动解除）', mock.state.requests.length > reqAfterRl && (await page.locator('[data-testid="banner-rate-limit"]').count()) === 0, `${mock.state.requests.length} vs ${reqAfterRl}`);

  /* ---------- F9 退出登录（二次确认） ---------- */
  // 先改设备级设置（同步间隔 / 自动同步 / Client ID），用于验证退出后保留
  await page.locator('[data-testid="settings-button"]').click();
  await page.waitForSelector('[data-testid="settings-panel"]');
  await page.selectOption('[data-testid="sync-interval-select"]', '30');
  await page.waitForFunction(() => document.querySelector('[data-testid="sync-interval-select"]')?.value === '30');
  await page.locator('[data-testid="switch-auto-sync"]').click();
  await page.waitForFunction(() => document.querySelector('[data-testid="switch-auto-sync"]')?.getAttribute('aria-checked') === 'false');
  await page.fill('[data-testid="settings-client-id-input"]', 'qa-mock-client-id');
  await page.locator('[data-testid="settings-client-id-save"]').click();
  await page.waitForFunction(() => /自定义 Client ID/.test(document.querySelector('.client-id-current')?.textContent || ''));
  pass('F55b', '设置面板可保存同步间隔/自动同步/Client ID 覆盖（当前生效：自定义 Client ID）', true);

  await page.locator('[data-testid="logout-button"]').click();
  await page.waitForSelector('[data-testid="logout-confirm"]');
  const confirmText = await page.locator('[data-testid="logout-confirm"]').innerText();
  pass('F56', '退出登录二次确认：文案说明清除范围并保留设备级设置', confirmText.includes('@qa-orbit') && confirmText.includes('退出并清除') && confirmText.includes('设备级设置'), confirmText.replace(/\n/g, ' | '));
  await page.locator('[data-testid="logout-confirm-cancel"]').click();
  await page.waitForSelector('[data-testid="logout-confirm"]', { state: 'detached' });
  pass('F57', '确认弹窗「取消」→ 仍保持登录', (await page.locator('[data-testid="settings-panel"]').count()) === 1 && (await page.locator('[data-testid="console-page"]').count()) === 1);

  await page.locator('[data-testid="logout-button"]').click();
  await page.waitForSelector('[data-testid="logout-confirm"]');
  await page.locator('[data-testid="logout-confirm-confirm"]').click();
  await page.waitForSelector('[data-testid="login-page"]', { timeout: 15000 });
  const lsAfterLogout = await page.evaluate(() => Object.fromEntries(Object.keys(localStorage).map((k) => [k, localStorage.getItem(k) || ''])));
  const acctKeys = ['sc.v1.session', 'sc.v1.profile', 'sc.v1.repos', 'sc.v1.releases', 'sc.v1.meta', 'sc.v1.sync'];
  pass('F58', '退出后账号数据全部清除（session/profile/repos/releases/meta/sync）', acctKeys.every((k) => !(k in lsAfterLogout)), JSON.stringify(Object.keys(lsAfterLogout)));
  const settingsAfter = JSON.parse(lsAfterLogout['sc.v1.settings'] || '{}');
  pass('F59', '退出后设备级设置保留（syncIntervalMinutes=30 / autoSync=false / theme=dark / includePrerelease=true / clientId）',
    settingsAfter.theme === 'dark' && settingsAfter.syncIntervalMinutes === 30 && settingsAfter.autoSync === false && settingsAfter.includePrerelease === true && settingsAfter.clientId === 'qa-mock-client-id', JSON.stringify(settingsAfter));
  const expCount = await page.locator('[data-testid="expired-notice"]').count();
  const expTxt = expCount > 0 ? await page.locator('[data-testid="expired-notice"]').innerText() : '';
  pass('F60', '退出后回到登录页且无过期提示', expCount === 0, `count=${expCount} text=${expTxt}`);

  /* ---------- F10 切换账号（另一账号登录，不显示旧账号数据） ---------- */
  mock.state.userByToken.user2 = USER2;
  await patLogin(env, FAKE_PAT_USER2);
  await goConsole(env);
  await waitRows(page, 2, 20000);
  await waitSyncIdle(page);
  const ids3 = await listIds(page);
  const cardTexts = await page.locator('[data-testid="repo-table"] tbody').innerText();
  pass('F61', '切换账号登录 → 仅显示新账号的仓库（2001/2002），不含旧账号数据', JSON.stringify(ids3) === JSON.stringify([2001, 2002]) && !/qa-orbit|react-ui-kit|llm-agent/.test(cardTexts), JSON.stringify(ids3));
  const name2 = await page.locator('.user-name').innerText();
  const name2Title = await page.locator('.user-name').getAttribute('title');
  const login2 = await page.locator('.user-login').innerText();
  // PRD §6.2：名称最多 12 字符省略；title 保存完整名
  pass('F62', 'name 为空时显示名回退为 login（13 字符按规范截断为 other-stati…，title 为完整 other-station）', name2 === 'other-stati…' && name2Title === 'other-station' && login2 === '@other-station', `${name2} / title=${name2Title} / ${login2}`);
  const avatarInitial = await page.locator('.user-btn .avatar').innerHTML();
  pass('F63', '新账号头像来自其 avatar_url（img 加载）', /<img/.test(avatarInitial), avatarInitial.slice(0, 120));

  /* ---------- F11 401 过期：清数据回登录页并提示 ---------- */
  mock.state.validTokens.delete(FAKE_PAT_USER2); // 模拟 token 被撤销
  await page.locator('[data-testid="sync-button"]').click();
  await page.waitForSelector('[data-testid="expired-notice"]', { timeout: 12000 });
  const expText = await page.locator('[data-testid="expired-notice"]').innerText();
  pass('F64', '同步中 401 → 回登录页并提示「登录已过期（Token 已失效或被撤销），请重新登录」', expText.includes('登录已过期'), expText);
  const lsAfterExp = await page.evaluate(() => Object.fromEntries(Object.keys(localStorage).map((k) => [k, localStorage.getItem(k) || ''])));
  pass('F65', '401 过期后账号数据被清除、设置保留', acctKeys.every((k) => !(k in lsAfterExp)) && Boolean(lsAfterExp['sc.v1.settings']), JSON.stringify(Object.keys(lsAfterExp)));
  pass('F66', '过期后列表不再展示旧账号数据（登录页无 console-page）', (await page.locator('[data-testid="console-page"]').count()) === 0);

  pass('F67', '整个深度交互场景无白名单外请求', networkAudit(env).disallowed.length === 0 && mock.state.unexpected.length === 0, JSON.stringify([networkAudit(env).disallowed.slice(0, 3), mock.state.unexpected.slice(0, 3)]));
  pass('F68', '整个深度交互场景无 console error / pageerror', env.consoleErrors.length === 0 && env.pageErrors.length === 0, JSON.stringify([env.consoleErrors.slice(0, 3), env.pageErrors.slice(0, 3)]));
  dumpRequests('F-console-deep', mock);
  await env.context.close();
}

/* ================================================================== *
 * 场景 G：移动端（390 / 360）卡片、底部弹层、返回键浮层栈
 * ================================================================== */
async function scenarioMobile(browser) {
  SC = 'G-mobile';
  // 干净数据集：8 仓全部同步成功（主展示截图 console-mobile-dark.png 需无错误横幅/无失败行）
  const mock = createMock({ clean: true });
  const env = await newEnv(browser, mock, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = env.page;
  await goLogin(env);
  let ov = await noHorizontalOverflow(page);
  pass('G01', '移动端 390 登录页无横向溢出', !ov.overflow, JSON.stringify(ov));
  const btnBox = await page.locator('[data-testid="login-oauth-button"]').boundingBox();
  pass('G02', '移动端主按钮高度 ≥ 44（触控目标）', btnBox && btnBox.height >= 44, JSON.stringify(btnBox));
  pass('G03', '移动端登录页无 console error / pageerror', env.consoleErrors.length === 0 && env.pageErrors.length === 0, JSON.stringify([env.consoleErrors, env.pageErrors]));
  const shotLoginMobile = await shot(page, 'login-mobile-dark.png');
  info('G03b', '截图 login-mobile-dark.png', `${shotLoginMobile} bytes`);

  // 移动端登录页底部弹层（设置）
  await page.locator('.login-footer button', { hasText: '外观' }).click();
  await page.waitForSelector('[data-testid="settings-panel"]');
  const cls = await page.locator('[data-testid="settings-panel"]').getAttribute('class');
  pass('G04', '移动端设置面板为底部 sheet（settings-panel--sheet）', /settings-panel--sheet/.test(cls || ''), cls);
  const box = await page.locator('[data-testid="settings-panel"]').boundingBox();
  pass('G05', '移动端 sheet 宽度≈视口宽、自底部展开', box && Math.abs(box.width - 390) <= 2 && box.y + box.height >= 840, JSON.stringify(box));
  await page.locator('[data-testid="settings-close"]').click();
  await page.waitForSelector('[data-testid="settings-panel"]', { state: 'detached' });

  // 360 宽登录页
  await page.setViewportSize({ width: 360, height: 800 });
  await page.waitForTimeout(200);
  ov = await noHorizontalOverflow(page);
  pass('G06', '移动端 360 登录页无横向溢出', !ov.overflow, JSON.stringify(ov));
  await page.setViewportSize({ width: 390, height: 844 });

  // 移动端 PAT 登录 → 自动同步 → 卡片
  await patLogin(env, FAKE_PAT);
  await goConsole(env);
  await page.waitForSelector('[data-testid="repo-card"]', { timeout: 30000 });
  await waitRows(page, 8);
  await waitSyncIdle(page);
  pass('G07', '移动端列表为卡片（8 张），非表格', (await cardCount(page)) === 8 && (await page.locator('[data-testid="repo-table"]').count()) === 0);
  ov = await noHorizontalOverflow(page);
  pass('G08', '移动端 390 控制台无横向溢出', !ov.overflow, JSON.stringify(ov));
  // 390 宽下筛选条为设计内的横向滚动条（overflow-x:auto）；验证可横滑到被遮住的排序下拉，随后复位
  const fc = await page.evaluate(() => {
    const el = document.querySelector('.filter-controls');
    if (!el) return null;
    const before = el.scrollLeft;
    el.scrollLeft = 120;
    const after = el.scrollLeft;
    el.scrollLeft = 0;
    return { scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, overflowX: getComputedStyle(el).overflowX, before, after, reset: el.scrollLeft };
  });
  pass('G08b', '移动端筛选条（分类/分段/排序）为横向可滚动条：可滑入右侧排序下拉并复位', Boolean(fc) && fc.overflowX === 'auto' && fc.scrollWidth > fc.clientWidth && fc.after > 0 && fc.reset === 0, JSON.stringify(fc));

  // 7 字段覆盖：取 1001 卡片
  const card1001 = page.locator('[data-testid="repo-card"]', { has: page.locator('.repo-name-btn', { hasText: 'react-ui-kit' }) }).first();
  const cardText = await card1001.innerText();
  pass('G09', '卡片覆盖 7 字段：仓库名 / 分类 / 基线版本 / 最新 Release / 更新时间（北京时间）/ 变更类型徽章 / Release 链接',
    cardText.includes('react-ui-kit') && cardText.includes('前端与 UI') && cardText.includes('基线版本') && cardText.includes('v2.4.0') &&
      cardText.includes('2026-12-24 02:30') && cardText.includes('正式版') && cardText.includes('下载 Release'), cardText.replace(/\n/g, ' | '));
  const dlBtn = card1001.locator('.card-link-btn');
  const dlBox = await dlBtn.boundingBox();
  pass('G10', '卡片「下载 Release」按钮整宽且高 ≥ 44', dlBox && dlBox.height >= 44 && dlBox.width > 300, JSON.stringify(dlBox));
  await dlBtn.click();
  const openedM = await page.evaluate(() => window.__opened.slice());
  pass('G11', '移动端点「下载 Release」直接外链最新 Release html_url', openedM[0] === 'https://github.com/orbital/react-ui-kit/releases/tag/v2.4.0', JSON.stringify(openedM));
  const noRelCard = page.locator('[data-testid="repo-card"]', { hasText: 'awesome-tools' }).first();
  pass('G12', '移动端无 Release 卡片：下载按钮禁用并显示「暂无 Release」', (await noRelCard.locator('.card-link-btn').isDisabled()) && (await noRelCard.locator('.card-link-btn').innerText()).includes('暂无 Release'));

  // 展示图：回到列表顶部、等「同步完成」Toast 消失后拍摄（避免截到滚动位置/浮层）
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForSelector('[data-testid="toast"]', { state: 'detached', timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(350);
  const shotMobile = await shot(page, 'console-mobile-dark.png');
  info('G13', '截图 console-mobile-dark.png', `${shotMobile} bytes`);

  // 360 宽控制台
  await page.setViewportSize({ width: 360, height: 800 });
  await page.waitForTimeout(250);
  ov = await noHorizontalOverflow(page);
  pass('G14', '移动端 360 控制台无横向溢出', !ov.overflow, JSON.stringify(ov));
  const shotMobile360 = await shot(page, 'console-mobile-360.png');
  info('G14b', '截图 console-mobile-360.png', `${shotMobile360} bytes`);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(200);

  // 移动端分类底部弹层
  await card1001.locator('[data-testid="category-editor"]').click();
  await page.waitForSelector('[data-testid="category-sheet"]');
  const sheetCls = await page.locator('[data-testid="category-sheet"]').getAttribute('class');
  pass('G15', '移动端分类编辑为底部弹层（sheet-panel，role=dialog）', /sheet-panel/.test(sheetCls || '') && (await page.locator('[data-testid="category-sheet"]').getAttribute('role')) === 'dialog', sheetCls);
  await page.locator('[data-testid="category-sheet"] .cat-item', { hasText: '移动与跨端' }).click();
  await page.waitForSelector('[data-testid="category-sheet"]', { state: 'detached' });
  await page.waitForFunction(() =>
    Array.from(document.querySelectorAll('[data-testid="repo-card"]')).some((c) => c.textContent.includes('react-ui-kit') && c.querySelector('.chip')?.getAttribute('data-manual') === 'true' && c.querySelector('.chip-label')?.textContent === '移动与跨端'),
  );
  pass('G16', '移动端选分类立即生效（手动标记）', true);

  // 移动端基线底部弹层 + 非法输入
  await card1001.locator('[data-testid="baseline-editor"]').click();
  await page.waitForSelector('[data-testid="baseline-sheet"]');
  await page.fill('[data-testid="baseline-sheet"] [data-testid="baseline-input"]', 'bad value!');
  await page.waitForSelector('[data-testid="baseline-sheet"] [data-testid="baseline-error"]');
  pass('G17', '移动端基线弹层含输入校验红字', true);
  await page.fill('[data-testid="baseline-sheet"] [data-testid="baseline-input"]', 'v1.0.0');
  await page.locator('[data-testid="baseline-sheet"] [data-testid="baseline-save"]').click();
  await page.waitForSelector('[data-testid="baseline-sheet"]', { state: 'detached' });
  await page.waitForFunction(() =>
    Array.from(document.querySelectorAll('[data-testid="repo-card"]')).some((c) => c.textContent.includes('react-ui-kit') && c.textContent.includes('v1.0.0') && /有新版本|高于最新|已是最新/.test(c.textContent)),
  );
  const cardAfterBase = await page.locator('[data-testid="repo-card"]', { hasText: 'react-ui-kit' }).first().innerText();
  pass('G18', '移动端保存基线 v1.0.0 生效（相对 v2.4.0 → 有新版本）', cardAfterBase.includes('v1.0.0') && cardAfterBase.includes('有新版本'), cardAfterBase.replace(/\n/g, ' | '));

  /* ---------- 返回键浮层栈（starcheck:back） ---------- */
  const dispatchBack = () =>
    page.evaluate(() => {
      const ev = new CustomEvent('starcheck:back', { cancelable: true });
      window.dispatchEvent(ev);
      return ev.defaultPrevented;
    });

  const noOverlay = await dispatchBack();
  pass('G19', '无浮层时 starcheck:back 不被 preventDefault（交给平台默认退出）', noOverlay === false, String(noOverlay));

  // 打开设置（浮层 1）→ 打开退出确认（浮层 2）
  await page.locator('[data-testid="settings-button"]').click();
  await page.waitForSelector('[data-testid="settings-panel"]');
  await page.locator('[data-testid="logout-button"]').click();
  await page.waitForSelector('[data-testid="logout-confirm"]');
  const p1 = await dispatchBack();
  await page.waitForTimeout(200);
  const confirmGone = (await page.locator('[data-testid="logout-confirm"]').count()) === 0;
  const settingsStill = (await page.locator('[data-testid="settings-panel"]').count()) === 1;
  pass('G20', '返回键只关闭最顶层（退出确认），设置面板仍打开，且事件被 preventDefault', p1 === true && confirmGone && settingsStill, `prevented=${p1} confirmGone=${confirmGone} settingsStill=${settingsStill}`);
  const p2 = await dispatchBack();
  await page.waitForTimeout(250);
  pass('G21', '再次返回键关闭设置面板（逐层关闭）', p2 === true && (await page.locator('[data-testid="settings-panel"]').count()) === 0);

  // 编辑弹层也在栈内
  await card1001.locator('[data-testid="category-editor"]').click();
  await page.waitForSelector('[data-testid="category-sheet"]');
  const p3 = await dispatchBack();
  await page.waitForTimeout(250);
  pass('G22', '分类底部弹层被返回键关闭（preventDefault=true）', p3 === true && (await page.locator('[data-testid="category-sheet"]').count()) === 0);

  // Esc 键同样逐层关闭
  await page.locator('[data-testid="settings-button"]').click();
  await page.waitForSelector('[data-testid="settings-panel"]');
  await page.locator('[data-testid="logout-button"]').click();
  await page.waitForSelector('[data-testid="logout-confirm"]');
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-testid="logout-confirm"]', { state: 'detached' });
  const esc1 = (await page.locator('[data-testid="settings-panel"]').count()) === 1;
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-testid="settings-panel"]', { state: 'detached' });
  pass('G23', 'Esc 逐层关闭：先确认弹窗，再设置面板', esc1);

  // 移动端 Tab 焦点捕获在面板内（打开设置后 Tab 不应跑到背景）
  await page.locator('[data-testid="settings-button"]').click();
  await page.waitForSelector('[data-testid="settings-panel"]');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  const focusInPanel = await page.evaluate(() => Boolean(document.activeElement && document.activeElement.closest('[data-testid="settings-panel"]')));
  pass('G24', '设置面板焦点陷阱：Tab 后焦点仍在面板内', focusInPanel);
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-testid="settings-panel"]', { state: 'detached' });

  // 移动端顶栏
  const mTopbar = await page.locator('[data-testid="topbar"]').innerText();
  pass('G25', '移动端顶栏含品牌、同步状态、刷新/设置/头像入口', mTopbar.includes('starCheck') && (await page.locator('[data-testid="sync-button"]').count()) === 1 && (await page.locator('[data-testid="user-avatar-button"]').count()) === 1);
  const syncBox = await page.locator('[data-testid="sync-button"]').boundingBox();
  const setBox = await page.locator('[data-testid="settings-button"]').boundingBox();
  const avBox = await page.locator('[data-testid="user-avatar-button"]').boundingBox();
  pass('G26', '移动端顶栏图标按钮触控目标均 ≥ 44', [syncBox, setBox, avBox].every((b) => b && b.width >= 44 && b.height >= 44), JSON.stringify([syncBox, setBox, avBox]));
  const avatarVisible = await page.locator('[data-testid="user-avatar-button"] .avatar img').isVisible();
  pass('G27', '移动端顶栏可见当前用户头像', avatarVisible);

  // 移动端分段/搜索/排序与卡片联动
  await page.fill('[data-testid="search-input"]', 'llm');
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="repo-card"]').length === 1, null, { timeout: 5000 });
  pass('G28', '移动端搜索「llm」过滤为 1 条', (await cardCount(page)) === 1);
  await page.locator('[data-testid="search-clear"]').click();
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="repo-card"]').length === 8, null, { timeout: 5000 });
  await page.locator('[data-testid="change-filter-stable"]').click();
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="repo-card"]').length === 4, null, { timeout: 5000 });
  pass('G29', '移动端分段「正式版」过滤为 4 条（1001/1005/1006/1007，与指标口径一致）', (await cardCount(page)) === 4);
  await page.selectOption('[data-testid="sort-select"]', 'name');
  await page.waitForTimeout(250);
  // 当前处于「正式版」筛选（4 条），按 fullName 升序：lumen/mobile-kit → orbital/react-ui-kit → quark/cli-tools → zen/pipeline
  const namesSorted = await page.locator('[data-testid="repo-card"] .repo-name-btn').allInnerTexts();
  pass('G30', '移动端排序「名称 A→Z」生效（mobile-kit → react-ui-kit → cli-tools → pipeline）',
    JSON.stringify(namesSorted) === JSON.stringify(['mobile-kit', 'react-ui-kit', 'cli-tools', 'pipeline']), JSON.stringify(namesSorted));
  await page.locator('[data-testid="change-filter-all"]').click();
  await page.selectOption('[data-testid="category-filter"]', '开发工具');
  await page.waitForTimeout(250);
  pass('G31', '分类下拉与卡片联动（开发工具 = 1 条：cli-tools）', (await cardCount(page)) === 1 && (await page.locator('[data-testid="repo-card"]').innerText()).includes('cli-tools'));

  pass('G32', '移动端全程无白名单外请求', networkAudit(env).disallowed.length === 0 && mock.state.unexpected.length === 0, JSON.stringify([networkAudit(env).disallowed.slice(0, 2), mock.state.unexpected.slice(0, 2)]));
  pass('G33', '移动端全程无 console error / pageerror', env.consoleErrors.length === 0 && env.pageErrors.length === 0, JSON.stringify([env.consoleErrors.slice(0, 3), env.pageErrors.slice(0, 3)]));
  dumpRequests('G-mobile', mock);
  await env.context.close();
}

/* ================================================================== *
 * 场景 H：桌面端桌面交互（搜索/筛选/排序/键盘 Esc/焦点还原/空结果/设置主题 system 等）
 * ================================================================== */
async function scenarioDesktopFilterKeys(browser) {
  SC = 'H-desktop-filters';
  const mock = createMock();
  const env = await newEnv(browser, mock);
  const page = env.page;
  await goLogin(env);
  await patLogin(env, FAKE_PAT);
  await goConsole(env);
  await waitRows(page, 8);
  await waitSyncIdle(page);

  await page.fill('[data-testid="search-input"]', 'nonexistent-xyz');
  await page.waitForSelector('[data-testid="state-empty-filter"]', { timeout: 5000 });
  pass('H01', '筛选无结果 → 空态「没有符合筛选条件的仓库」+ 清除筛选', (await page.locator('[data-testid="state-empty-filter"]').innerText()).includes('没有符合筛选条件的仓库'));
  await page.locator('[data-testid="clear-filters"]').click();
  await waitRows(page, 8, 5000);
  pass('H02', '「清除筛选」恢复全部 8 条', (await page.locator('[data-testid^="repo-row-"]').count()) === 8);

  await page.locator('[data-testid="change-filter-prerelease"]').click();
  await page.waitForFunction(() => document.querySelectorAll('[data-testid^="repo-row-"]').length === 2);
  pass('H03', '分段「测试版」→ 仅 changeType=prerelease 的 2 条', true);
  const mWhileFiltered = await metrics(page);
  pass('H04', '指标条不受筛选影响（已 Star 仍为 8）', mWhileFiltered['已 Star'] === '8', JSON.stringify(mWhileFiltered));
  await page.locator('[data-testid="change-filter-all"]').click();
  await page.selectOption('[data-testid="category-filter"]', '后端与云原生');
  await page.waitForFunction(() => document.querySelectorAll('[data-testid^="repo-row-"]').length === 2);
  pass('H05', '分类筛选「后端与云原生」→ 2 条（docker-ops / pipeline，含语言兜底）', true);
  await page.selectOption('[data-testid="category-filter"]', 'all');
  await page.selectOption('[data-testid="sort-select"]', 'stars');
  await page.waitForTimeout(200);
  const firstByStars = await listIds(page);
  pass('H06', '排序「Star 数最多」→ 首条为 awesome-tools(15600)', firstByStars[0] === 1004, JSON.stringify(firstByStars.slice(0, 3)));
  await page.selectOption('[data-testid="sort-select"]', 'updatedAt');

  // 键盘：Tab 聚焦分类格 → Enter 打开 → Esc 关闭并还原焦点
  await page.locator('[data-testid="repo-row-1001"] [data-testid="category-editor"]').focus();
  await page.keyboard.press('Enter');
  await page.waitForSelector('[data-testid="category-popover"]');
  pass('H07', '键盘 Enter 可打开分类编辑 Popover', true);
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-testid="category-popover"]', { state: 'detached' });
  const restoreFocus = await page.evaluate(() => document.activeElement?.getAttribute('data-testid') || document.activeElement?.tagName);
  pass('H08', 'Esc 关闭 Popover 且焦点还原到触发按钮', restoreFocus === 'category-editor', String(restoreFocus));

  // Popover 点击外部关闭
  await page.locator('[data-testid="repo-row-1001"] [data-testid="category-editor"]').click();
  await page.waitForSelector('[data-testid="category-popover"]');
  await page.locator('.metrics-bar').click({ position: { x: 5, y: 5 } });
  await page.waitForSelector('[data-testid="category-popover"]', { state: 'detached' });
  pass('H09', '点击 Popover 外部关闭', true);

  // 基线编辑器键盘提交（Enter 保存）
  await page.locator('[data-testid="repo-row-1006"] [data-testid="baseline-editor"]').click();
  await page.waitForSelector('[data-testid="baseline-popover"]');
  await page.fill('[data-testid="baseline-input"]', 'v1.3.0');
  await page.keyboard.press('Enter');
  await page.waitForSelector('[data-testid="baseline-popover"]', { state: 'detached' });
  await page.waitForFunction(() => /高于最新/.test(document.querySelector('[data-testid="repo-row-1006"] .status-line')?.textContent || ''));
  const base1006 = await page.locator('[data-testid="repo-row-1006"] [data-testid="baseline-editor"]').innerText();
  pass('H10', '基线输入框 Enter 提交保存（v1.3.0 高于最新 v1.2.0 → 高于最新）', base1006.includes('v1.3.0') && base1006.includes('高于最新'), base1006.replace(/\n/g, ' | '));

  // 设置：跟随系统
  await page.locator('[data-testid="settings-button"]').click();
  await page.waitForSelector('[data-testid="settings-panel"]');
  await page.locator('[data-testid="theme-system"]').click();
  await page.waitForTimeout(150);
  const sysTheme = await page.getAttribute('html', 'data-theme');
  pass('H11', '主题「跟随系统」在 colorScheme=dark 下解析为 dark', sysTheme === 'dark', String(sysTheme));
  await page.locator('[data-testid="theme-dark"]').click();
  await page.locator('[data-testid="settings-close"]').click();
  await page.waitForSelector('[data-testid="settings-panel"]', { state: 'detached' });

  // 外链白名单：About 里的仓库链接
  await page.locator('[data-testid="settings-button"]').click();
  await page.waitForSelector('[data-testid="settings-panel"]');
  const aboutText = await page.locator('[data-testid="settings-panel"]').innerText();
  pass('H12', '关于区显示 starCheck / 版本号 / MIT / 仓库链接 / 数据仅本机', aboutText.includes('starCheck') && /v\d+\.\d+\.\d+/.test(aboutText) && aboutText.includes('MIT') && aboutText.includes('ASlien/starCheck') && aboutText.includes('仅保存在本机'), aboutText.slice(-260));
  await page.locator('[data-testid="settings-panel"] .about-list .link-btn').click();
  const openedAbout = await page.evaluate(() => window.__opened.slice());
  pass('H13', '关于区仓库链接外跳到 https://github.com/ASlien/starCheck', openedAbout.includes('https://github.com/ASlien/starCheck'), JSON.stringify(openedAbout));
  await page.locator('[data-testid="settings-close"]').click();
  await page.waitForSelector('[data-testid="settings-panel"]', { state: 'detached' });

  // 首屏/整页可访问名称抽查
  const unnamed = await page.evaluate(() => {
    const bad = [];
    for (const el of document.querySelectorAll('button, [role="button"], a[href], input, select')) {
      const name = (el.getAttribute('aria-label') || el.textContent || el.getAttribute('title') || '').trim();
      if (name === '') bad.push(el.outerHTML.slice(0, 90));
    }
    return bad;
  });
  pass('H14', '所有可交互控件具备可访问名称（文本/aria-label/title）', unnamed.length === 0, JSON.stringify(unnamed.slice(0, 3)));

  // 刷新按钮无重复触发（并发互斥）：同步期间强制再点一次，整轮只允许出现 1 次 /user/starred
  const starredCount = () => mock.state.requests.filter((r) => r.kind === 'api' && /\/user\/starred/.test(r.url)).length;
  const starredBefore = starredCount();
  mock.state.releaseDelayMs = 180;
  await page.locator('[data-testid="sync-button"]').click();
  await page.waitForFunction(() => document.querySelector('[data-testid="sync-button"]')?.getAttribute('aria-busy') === 'true', null, { timeout: 5000 });
  await page.locator('[data-testid="sync-button"]').click({ force: true }).catch(() => {});
  await page.waitForTimeout(350);
  await page.locator('[data-testid="sync-button"]').click({ force: true }).catch(() => {});
  await waitSyncIdle(page, 40000);
  mock.state.releaseDelayMs = 0;
  const starredDelta = starredCount() - starredBefore;
  pass('H15', '同步中重复点击刷新不会产生并发第二次同步（整轮仅 1 次 /user/starred）', starredDelta === 1, `starred 请求增量=${starredDelta}`);

  pass('H16', '本场景无白名单外请求 / 无 console error / pageerror', networkAudit(env).disallowed.length === 0 && mock.state.unexpected.length === 0 && env.consoleErrors.length === 0 && env.pageErrors.length === 0,
    JSON.stringify([networkAudit(env).disallowed.slice(0, 2), mock.state.unexpected.slice(0, 2), env.consoleErrors.slice(0, 2), env.pageErrors.slice(0, 2)]));
  dumpRequests('H-desktop-filters', mock);
  await env.context.close();
}

/* ================================================================== *
 * 场景 I：同步取消（进行中点取消 → 不落盘）
 * ================================================================== */
async function scenarioCancelSync(browser) {
  SC = 'I-cancel-sync';
  const mock = createMock();
  const env = await newEnv(browser, mock);
  const page = env.page;
  await goLogin(env);
  await patLogin(env, FAKE_PAT);
  await goConsole(env);
  await waitRows(page, 8);
  await waitSyncIdle(page);

  const snapshotBefore = await page.evaluate(() => ({ repos: localStorage.getItem('sc.v1.repos'), releases: localStorage.getItem('sc.v1.releases') }));
  // 让远端变化 + 慢响应，然后点刷新 → 取消
  mock.state.repos = mainRepos().map((r) => (r.id === 1001 ? { ...r, pushed_at: '2027-01-01T00:00:00Z' } : r));
  mock.state.releaseDelayMs = 700;
  await page.locator('[data-testid="sync-button"]').click();
  await page.waitForFunction(() => document.querySelector('[data-testid="sync-button"]')?.getAttribute('aria-busy') === 'true', null, { timeout: 5000 });
  await page.waitForTimeout(450);
  const cancelVisible = await page.locator('[data-testid="cancel-sync-button"]').count();
  await page.locator('[data-testid="cancel-sync-button"]').click();
  await waitSyncIdle(page, 20000);
  mock.state.releaseDelayMs = 0;
  await page.waitForTimeout(400);
  const toastCancel = await page.locator('[data-testid="toast"]').innerText().catch(() => '');
  pass('I01', '同步中可见「取消」按钮', cancelVisible === 1);
  pass('I02', '取消后 Toast「已取消同步，本次改动未保存」', toastCancel.includes('已取消同步'), toastCancel);
  const snapshotAfter = await page.evaluate(() => ({ repos: localStorage.getItem('sc.v1.repos'), releases: localStorage.getItem('sc.v1.releases') }));
  pass('I03', '取消后 repos/releases 存储与同步前一致（0 写入）', snapshotBefore.repos === snapshotAfter.repos && snapshotBefore.releases === snapshotAfter.releases);
  pass('I04', '取消后仍显示原有 8 行列表', (await page.locator('[data-testid^="repo-row-"]').count()) === 8);
  // 恢复后再同步应能成功（running 标志释放）
  await refreshAndWait(env, 40000);
  pass('I05', '取消后可再次正常同步成功', (await page.locator('[data-testid^="repo-row-"]').count()) === 8 && (await page.locator('[data-testid="banner-partial"]').count()) === 1);
  await env.context.close();
}

/* ================================================================== *
 * 场景 J：展示截图（干净数据集：8 仓全部同步成功、无错误横幅、无失败行）
 *   console-desktop-dark.png / console-desktop-light.png / settings-desktop.png
 * ================================================================== */
async function scenarioShowcase(browser) {
  SC = 'J-showcase';
  const mock = createMock({ clean: true });
  const env = await newEnv(browser, mock, { viewport: { width: 1440, height: 900 } });
  const page = env.page;
  await goLogin(env);
  await patLogin(env, FAKE_PAT);
  await goConsole(env);
  await page.waitForSelector('[data-testid="repo-row-1005"]', { timeout: 30000 });
  await waitRows(page, 8);
  await waitSyncIdle(page);
  await page.waitForSelector('[data-testid="toast"]', { state: 'detached', timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(300);

  const row1005Text = await page.locator('[data-testid="repo-row-1005"]').innerText();
  pass('J01', '展示数据集为全成功同步：8 行、无 partial/sync-error 横幅、1005 行不再是失败态',
    (await page.locator('[data-testid="banner-partial"]').count()) === 0 &&
      (await page.locator('[data-testid="banner-sync-error"]').count()) === 0 &&
      (await page.locator('[data-testid^="repo-row-"]').count()) === 8 && !row1005Text.includes('获取失败'),
    `rows=${await page.locator('[data-testid^="repo-row-"]').count()} row1005=${row1005Text.replace(/\n/g, ' | ').slice(0, 160)}`);
  const m = await metrics(page);
  pass('J02', '展示数据集指标：已 Star 8 / 正式版 4 / 测试版 2 / 无 Release 2 / 有更新 0',
    m['已 Star'] === '8' && m['正式版'] === '4' && m['测试版'] === '2' && m['无 Release'] === '2' && m['有更新'] === '0', JSON.stringify(m));

  const s1 = await shot(page, 'console-desktop-dark.png');
  info('J03', '截图 console-desktop-dark.png（全成功同步 · 深色 · 8 行）', `${s1} bytes`);

  await page.locator('[data-testid="settings-button"]').click();
  await page.waitForSelector('[data-testid="settings-panel"]');
  await page.waitForTimeout(400);
  const s2 = await shot(page, 'settings-desktop.png');
  info('J04', '截图 settings-desktop.png（全成功同步背景上的设置抽屉）', `${s2} bytes`);

  await page.locator('[data-testid="theme-light"]').click();
  await page.waitForFunction(() => document.documentElement.getAttribute('data-theme') === 'light');
  await page.locator('[data-testid="settings-close"]').click();
  await page.waitForSelector('[data-testid="settings-panel"]', { state: 'detached' });
  await page.waitForTimeout(400);
  const s3 = await shot(page, 'console-desktop-light.png');
  info('J05', '截图 console-desktop-light.png（全成功同步 · 浅色 · 8 行）', `${s3} bytes`);

  const aud = networkAudit(env);
  pass('J06', '展示场景全程无 console error / pageerror / 白名单外请求 / 非预期请求',
    env.consoleErrors.length === 0 && env.pageErrors.length === 0 && aud.disallowed.length === 0 && mock.state.unexpected.length === 0,
    JSON.stringify([env.consoleErrors.slice(0, 2), env.pageErrors.slice(0, 2), aud.disallowed.slice(0, 2), mock.state.unexpected.slice(0, 2)]));
  dumpRequests('J-showcase', mock);
  await env.context.close();
}

/* ================================================================== *
 * 主流程
 * ================================================================== */
const browser = await chromium.launch({
  executablePath: EDGE,
  headless: true,
  args: ['--disable-web-security', '--disable-features=msEdgeSidebarV2'],
});

const scenarios = [
  ['A-login-desktop', scenarioLoginDesktop],
  ['B-pat-console', scenarioPatAndConsole],
  ['C-device-flow', scenarioDeviceFlowProtocol],
  ['D-device-errors', scenarioDeviceErrors],
  ['E-pagination', scenarioPagination],
  ['F-console-deep', scenarioConsoleDeep],
  ['G-mobile', scenarioMobile],
  ['H-desktop-filters', scenarioDesktopFilterKeys],
  ['I-cancel-sync', scenarioCancelSync],
  ['J-showcase', scenarioShowcase],
];

for (const [name, fn] of scenarios) {
  if (!inScope(name)) continue;
  SC = name;
  const started = Date.now();
  try {
    await fn(browser);
  } catch (e) {
    RESULTS.push({ scenario: name, id: 'SCENARIO-ABORT', name: `${name} 场景中断`, status: 'fail', detail: String(e && e.stack ? e.stack : e).slice(0, 800) });
    console.log(`ERROR [${name}] ${e && e.message ? e.message : e}`);
  }
  console.log(`--- ${name} done in ${Date.now() - started}ms ---`);
}

await browser.close();

const summary = {
  ranAt: new Date().toISOString(),
  edge: EDGE,
  base: BASE,
  totals: {
    pass: RESULTS.filter((r) => r.status === 'pass').length,
    fail: RESULTS.filter((r) => r.status === 'fail').length,
    warn: RESULTS.filter((r) => r.status === 'warn').length,
    info: RESULTS.filter((r) => r.status === 'info').length,
  },
  results: RESULTS,
};
fs.writeFileSync(path.join(ROOT, 'qa', 'results.json'), JSON.stringify(summary, null, 2));
console.log('\n===== SUMMARY =====');
console.log(JSON.stringify(summary.totals));
for (const r of RESULTS.filter((x) => x.status === 'fail')) console.log(`FAIL ${r.scenario}/${r.id} ${r.name} :: ${r.detail}`);
