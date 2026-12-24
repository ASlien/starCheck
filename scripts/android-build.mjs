#!/usr/bin/env node
/**
 * Android Debug APK 构建（本地 / CI 通用）。
 * 前置：已执行 `npx cap add android` 且 `npx cap sync android`（npm run android:sync 已包含 build + sync）。
 * 步骤：调用 android/gradlew assembleDebug → 复制 APK 为 release/starCheck-<version>-android.apk。
 * 依赖：JDK 21（JAVA_HOME）与 Android SDK（ANDROID_HOME / ANDROID_SDK_ROOT 或 android/local.properties）。
 * 用法：node scripts/android-build.mjs [--flavor debug]
 */
import { spawn } from 'node:child_process';
import fsp from 'node:fs/promises';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(__filename), '..');
const ANDROID_DIR = path.join(ROOT, 'android');
const RELEASE_DIR = path.join(ROOT, 'release');

function log(msg) {
  console.log(`[android] ${msg}`);
}

function fail(msg) {
  console.error(`[android] ✗ ${msg}`);
  process.exit(1);
}

if (!fs.existsSync(path.join(ANDROID_DIR, 'gradlew')) && !fs.existsSync(path.join(ANDROID_DIR, 'gradlew.bat'))) {
  fail('未找到 android/gradlew —— 请先运行 `npx cap add android` 生成 Android 工程');
}

const pkg = JSON.parse(await fsp.readFile(path.join(ROOT, 'package.json'), 'utf8'));
const version = String(pkg.version || '0.0.0');

const hasEnv = (name) => typeof process.env[name] === 'string' && process.env[name] !== '';
if (!hasEnv('JAVA_HOME') && !hasEnv('ANDROID_HOME') && !hasEnv('ANDROID_SDK_ROOT') && !fs.existsSync(path.join(ANDROID_DIR, 'local.properties'))) {
  log('提示：未检测到 JAVA_HOME / ANDROID_HOME / android/local.properties；若 Gradle 失败请配置 JDK 21 与 Android SDK。');
}

const gradlew = process.platform === 'win32' ? 'gradlew.bat' : './gradlew';
const args = ['assembleDebug', '--no-daemon', '--console=plain'];

log(`在 ${ANDROID_DIR} 执行 ${gradlew} ${args.join(' ')}`);
const code = await new Promise((resolve) => {
  const child = spawn(gradlew, args, {
    cwd: ANDROID_DIR,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: { ...process.env },
  });
  child.on('error', (e) => {
    console.error('[android] 无法启动 Gradle：', e.message);
    resolve(1);
  });
  child.on('exit', (c) => resolve(c ?? 1));
});

if (code !== 0) fail(`Gradle 构建失败（exit ${code}）`);

const apkCandidates = [
  path.join(ANDROID_DIR, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk'),
  path.join(ANDROID_DIR, 'app', 'build', 'outputs', 'apk', 'debug', 'androidApp-debug.apk'),
];
let apk = null;
for (const c of apkCandidates) {
  if (fs.existsSync(c)) {
    apk = c;
    break;
  }
}
if (!apk) fail('未找到 app-debug.apk（检查 android/app/build/outputs/apk/debug/）');

await fsp.mkdir(RELEASE_DIR, { recursive: true });
const out = path.join(RELEASE_DIR, `starCheck-${version}-android.apk`);
await fsp.copyFile(apk, out);
const stat = await fsp.stat(out);
log(`✓ 产物：${path.relative(ROOT, out)}（${(stat.size / 1024 / 1024).toFixed(1)} MB）`);
