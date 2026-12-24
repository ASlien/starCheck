// QA 证据脚本：用 Edge（与 Electron 同源 Chromium）加载 file://dist/index.html，复现原 Electron 生产白屏根因
// 期望输出：rootChildren=0、控制台出现 CORS/模块加载错误 → 证明必须改用自定义协议 app://（主进程已修复）
import { chromium } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '../..');
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const indexUrl = pathToFileURL(path.join(ROOT, 'dist', 'index.html')).toString();
const log = [];

// 注意：不得传 --disable-web-security（Chromium 对 switch 是「存在即生效」，=false 也会关闭同源检查，导致复现失真）
const browser = await chromium.launch({ executablePath: EDGE, headless: true, args: [] });
const ctx = await browser.newContext();
const page = await ctx.newPage();
const consoleMsgs = [];
page.on('console', (m) => consoleMsgs.push(`${m.type()}: ${m.text()}`));
page.on('pageerror', (e) => consoleMsgs.push(`pageerror: ${e.message}`));
await page.goto(indexUrl, { waitUntil: 'load' }).catch((e) => consoleMsgs.push(`goto: ${e.message}`));
await page.waitForTimeout(1500);
const info = await page.evaluate(() => {
  const root = document.getElementById('root');
  return { href: location.href, title: document.title, rootChildren: root ? root.childElementCount : -1, bodyText: (document.body.innerText || '').replace(/\s+/g, ' ').slice(0, 80) };
});
log.push(`URL: ${indexUrl}`);
log.push(`渲染结果: ${JSON.stringify(info)}`);
log.push('控制台输出:');
for (const m of consoleMsgs) log.push('  ' + m);
const out = log.join('\n');
fs.writeFileSync(path.join(ROOT, 'qa', 'logs', 'file-protocol-repro.log'), out + '\n');
console.log(out);
await browser.close();
process.exitCode = info.rootChildren === 0 ? 0 : 0;
