/**
 * 幂等修补 electron-builder 26.18.0 的 portable.unpackDirName:false 判定缺陷。
 *
 * 背景：electron-builder 的 scheme.json 声明 `unpackDirName: false` 会使用每次启动唯一的
 * Windows $PLUGINSDIR，但 NsisTarget.js 的条件写成 `typeof unpackDirName === "string" || !unpackDirName`，
 * 导致 false 与 undefined 一样仍生成构建期固化的 ksuid（UNPACK_DIR_NAME），
 * 便携版第二包装器无法进入 ExecWait，退出后还可能被残留 NSIS 包装器拉起新实例。
 *
 * 本脚本在 postinstall 阶段执行，仅在命中精确模式时替换该条件；已修补则静默 no-op；
 * 若 electron-builder 升级导致模式不匹配，打印明确告警并以 0 退出，不阻断 npm install。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TARGET = path.join(
  ROOT,
  'node_modules',
  'app-builder-lib',
  'out',
  'targets',
  'nsis',
  'NsisTarget.js',
);

const OLD_LINE = 'if (typeof unpackDirName === "string" || !unpackDirName) {';
const NEW_LINE = 'if (typeof unpackDirName === "string") {';

function main() {
  let content;
  try {
    content = fs.readFileSync(TARGET, 'utf8');
  } catch (error) {
    console.warn(
      `[starCheck][eb-patch] 告警：未找到 electron-builder 目标文件，跳过修补：${TARGET}（${error?.message ?? error}）`,
    );
    return;
  }

  if (content.includes(NEW_LINE) && !content.includes(OLD_LINE)) {
    // 已修补，静默 no-op
    return;
  }

  if (!content.includes(OLD_LINE)) {
    console.warn(
      `[starCheck][eb-patch] 告警：electron-builder 版本已变化，未匹配到预期条件（${OLD_LINE}），跳过修补，请人工核对 ${TARGET}。`,
    );
    return;
  }

  const occurrences = content.split(OLD_LINE).length - 1;
  if (occurrences !== 1) {
    console.warn(
      `[starCheck][eb-patch] 告警：预期 1 处匹配，实际 ${occurrences} 处，跳过修补以避免误改：${TARGET}`,
    );
    return;
  }

  const patched = content.replace(OLD_LINE, NEW_LINE);
  fs.writeFileSync(TARGET, patched, 'utf8');

  // 以磁盘实际内容核对替换结果
  const verified = fs.readFileSync(TARGET, 'utf8');
  if (!verified.includes(NEW_LINE) || verified.includes(OLD_LINE)) {
    console.error(`[starCheck][eb-patch] 错误：补丁写回后内容核对失败：${TARGET}`);
    process.exitCode = 1;
    return;
  }

  console.log(
    `[starCheck][eb-patch] 已修补 ${path.relative(ROOT, TARGET)}：\n  - ${OLD_LINE}\n  + ${NEW_LINE}`,
  );
}

main();
