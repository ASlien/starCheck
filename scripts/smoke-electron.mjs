#!/usr/bin/env node
/**
 * starCheck · Electron 生产模式冒烟自检
 *
 * 用途：验证「生产包不再白屏」——以 `STARCHECK_SMOKE=1` 启动 `electron .`（不设 VITE_DEV_SERVER_URL，
 * 因此走 `app://starcheck/index.html` 生产分支），主进程在页面加载完成后把渲染摘要（location.href、
 * document.title、#root 子节点数、可见文本前 120 字、console error 列表）写到临时文件并自行退出；
 * 本脚本读取摘要并打印，`ok !== true` 时以非 0 退出。
 *
 * 用法：
 *   npm run build            # 先生成 dist/（app:// 协议从 dist 提供静态资源）
 *   npm run smoke:electron   # 等价于 node scripts/smoke-electron.mjs
 *   node scripts/smoke-electron.mjs --disable-gpu --no-sandbox   # 远程桌面/沙箱环境下可追加 Chromium 开关
 *
 * 依赖：仅 Node 内置模块 + 本地已下载的 Electron 二进制（node_modules/electron/dist）。
 * 注意：部分托管环境默认带 ELECTRON_RUN_AS_NODE=1（会让 electron 退化成纯 Node 运行，require('electron')
 *      拿不到 app），脚本会主动清除该变量与 NODE_OPTIONS。
 */
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST_INDEX = path.join(ROOT, 'dist', 'index.html');
const REPORT = path.join(os.tmpdir(), `starcheck-smoke-${process.pid}.json`);
const TIMEOUT_MS = 60000;

if (!fs.existsSync(DIST_INDEX)) {
  console.error('[smoke] 缺少 dist/index.html，请先执行 `npm run build`。');
  process.exit(1);
}

const require = createRequire(import.meta.url);
let electronPath;
try {
  electronPath = require('electron');
} catch {
  console.error('[smoke] 未找到 electron 依赖，请先执行 npm ci（勿设 ELECTRON_SKIP_BINARY_DOWNLOAD）。');
  process.exit(1);
}
if (typeof electronPath !== 'string' || !fs.existsSync(electronPath)) {
  console.error('[smoke] electron 二进制不存在（node_modules/electron/dist），无法实测。');
  process.exit(1);
}

try {
  fs.rmSync(REPORT, { force: true });
} catch {
  /* ignore */
}

const env = { ...process.env, STARCHECK_SMOKE: '1', STARCHECK_SMOKE_OUT: REPORT };
delete env.ELECTRON_RUN_AS_NODE;
delete env.NODE_OPTIONS;
delete env.VITE_DEV_SERVER_URL;

const extraArgs = process.argv.slice(2);
console.log(`[smoke] electron ${require('electron/package.json').version} · args: . ${extraArgs.join(' ')}`.trim());

const child = spawn(electronPath, ['.', ...extraArgs], { cwd: ROOT, env, stdio: 'inherit' });

let timedOut = false;
const timer = setTimeout(() => {
  timedOut = true;
  try {
    child.kill();
  } catch {
    /* ignore */
  }
}, TIMEOUT_MS);

child.on('error', (e) => {
  clearTimeout(timer);
  console.error(`[smoke] 启动 Electron 失败：${e.message}`);
  process.exit(1);
});

child.on('exit', (code) => {
  clearTimeout(timer);
  if (timedOut) {
    console.error(`[smoke] 超时（${TIMEOUT_MS} ms）未产出报告`);
    process.exit(1);
  }
  let report = null;
  try {
    report = JSON.parse(fs.readFileSync(REPORT, 'utf8'));
  } catch {
    /* 报告缺失 → 下方按失败处理 */
  }
  if (report === null) {
    console.error(`[smoke] 未找到报告文件（electron 退出码 ${code}）`);
    process.exit(1);
  }
  console.log('[smoke] 报告：');
  console.log(JSON.stringify(report, null, 2));
  const ok = report.ok === true && code === 0;
  console.log(ok ? '[smoke] ✓ 生产模式渲染正常（app://starcheck/index.html）' : `[smoke] ✗ 冒烟失败（electron 退出码 ${code}）`);
  process.exit(ok ? 0 : 1);
});
