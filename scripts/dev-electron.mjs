#!/usr/bin/env node
/**
 * 开发模式启动 Electron：并发运行 Vite dev server 与 Electron（指向 dev server）。
 * 用法：npm run dev:electron（或 npm run electron:dev）
 * 依赖：devDependencies 中的 vite 与 electron（无需额外包）。
 * 环境变量：
 *   STARCHECK_DEV_PORT   dev server 端口，默认 5173
 *   STARCHECK_DEV_HOST   dev server 主机，默认 localhost（仅允许 localhost/127.0.0.1）
 * 退出：关闭 Electron 窗口即结束（同时终止 Vite）；Ctrl+C 一并清理。
 */
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import process from 'node:process';

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(__filename), '..');

const PORT = Number(process.env.STARCHECK_DEV_PORT || 5173);
const HOST = process.env.STARCHECK_DEV_HOST || 'localhost';
const URL_ = `http://${HOST}:${PORT}`;

function log(msg) {
  console.log(`[dev:electron] ${msg}`);
}

function resolveElectronBinary() {
  // require('electron') 在 Node 侧返回已下载二进制的绝对路径（字符串）
  const p = require('electron');
  return typeof p === 'string' ? p : null;
}

function waitForPort(host, port, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const socket = net.connect({ host, port });
      let settled = false;
      const done = (ok) => {
        if (settled) return;
        settled = true;
        socket.destroy();
        if (ok) return resolve();
        if (Date.now() > deadline) return reject(new Error(`等待 ${host}:${port} 超时（${timeoutMs}ms）`));
        setTimeout(attempt, 250);
      };
      socket.once('connect', () => done(true));
      socket.once('error', () => done(false));
      socket.setTimeout(1000, () => done(false));
    };
    attempt();
  });
}

function killTree(child, signal = 'SIGTERM') {
  if (!child || child.killed || child.exitCode !== null) return;
  try {
    if (process.platform === 'win32' && child.pid) {
      // Windows：taskkill 递归结束子进程树
      spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    } else {
      child.kill(signal);
    }
  } catch {
    /* ignore */
  }
}

const electronBinary = resolveElectronBinary();
if (!electronBinary) {
  console.error('[dev:electron] 未找到 electron 二进制（请先 npm install；若网络受限可设 ELECTRON_SKIP_BINARY_DOWNLOAD=0 重装 electron）。');
  process.exit(1);
}

log(`启动 Vite dev server：${URL_}`);
const vite = spawn(process.execPath, [path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', String(PORT), '--strictPort', '--host', HOST], {
  cwd: ROOT,
  stdio: 'inherit',
  env: { ...process.env, FORCE_COLOR: process.env.FORCE_COLOR ?? '1' },
});

let electron = null;
let shuttingDown = false;

function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  killTree(electron);
  killTree(vite);
  setTimeout(() => process.exit(code), 300);
}

vite.on('exit', (code) => {
  if (!shuttingDown) {
    console.error(`[dev:electron] Vite 退出（code=${code}）`);
    shutdown(code ?? 1);
  }
});

try {
  await waitForPort(HOST, PORT, 60_000);
  log('dev server 就绪，启动 Electron…');
  electron = spawn(electronBinary, ['.'], {
    cwd: ROOT,
    stdio: 'inherit',
    env: { ...process.env, VITE_DEV_SERVER_URL: URL_, ELECTRON_ENABLE_LOGGING: process.env.ELECTRON_ENABLE_LOGGING ?? '1' },
  });
  electron.on('exit', (code) => {
    log(`Electron 退出（code=${code}），关闭 dev server`);
    shutdown(code ?? 0);
  });
  electron.on('error', (e) => {
    console.error('[dev:electron] 无法启动 Electron：', e.message);
    shutdown(1);
  });
} catch (e) {
  console.error('[dev:electron]', e.message);
  shutdown(1);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
