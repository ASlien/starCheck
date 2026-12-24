// QA 探针：确认 Edge 可无头启动、preview 可访问（不属于正式验收脚本）
import { chromium } from 'playwright-core';

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const browser = await chromium.launch({ executablePath: EDGE, headless: true, args: ['--disable-web-security'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const resp = await page.goto('http://127.0.0.1:4173/', { waitUntil: 'domcontentloaded' });
console.log('status', resp && resp.status());
await page.waitForSelector('[data-testid="login-page"]', { timeout: 15000 });
console.log('title', await page.title());
console.log('ua', await page.evaluate(() => navigator.userAgent));
await browser.close();
