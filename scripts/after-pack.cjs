/**
 * electron-builder afterPack 钩子（v1.3 增量）：裁剪 Electron 内置 locales，仅保留 en-US.pak 与 zh-CN.pak。
 * 仅删除 appDir/locales/ 下的多余 `.pak` 文件；LICENSES.chromium.html 等合规文件与 Electron 安全基线一律不动。
 * 目录不存在或出错时静默跳过，绝不阻断打包。
 */
const fs = require('node:fs');
const path = require('node:path');

const KEEP_LOCALES = new Set(['en-US.pak', 'zh-CN.pak']);

/**
 * @param {{ appOutDir?: string; appDir?: string }} context electron-builder afterPack 上下文
 * @returns {Promise<void>}
 */
async function afterPack(context) {
  const appDir =
    context && typeof context.appOutDir === 'string'
      ? context.appOutDir
      : context && typeof context.appDir === 'string'
        ? context.appDir
        : '';
  if (!appDir) return;
  const localesDir = path.join(appDir, 'locales');
  let entries;
  try {
    entries = await fs.promises.readdir(localesDir, { withFileTypes: true });
  } catch {
    return; // 目录不存在 / 不可读 → 静默跳过
  }
  let removed = 0;
  let freedBytes = 0;
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const name = entry.name;
    if (!name.toLowerCase().endsWith('.pak')) continue;
    if (KEEP_LOCALES.has(name)) continue;
    const full = path.join(localesDir, name);
    try {
      const stat = await fs.promises.stat(full);
      await fs.promises.unlink(full);
      removed += 1;
      freedBytes += stat.size;
    } catch {
      /* 单个文件删除失败不阻断打包 */
    }
  }
  if (removed > 0) {
    console.log(
      `[starCheck][afterPack] locales 裁剪：保留 ${[...KEEP_LOCALES].join(', ')}，删除 ${removed} 个 .pak，释放 ${freedBytes} 字节（${(freedBytes / 1024 / 1024).toFixed(2)} MiB）`,
    );
  }
}

module.exports = afterPack;
