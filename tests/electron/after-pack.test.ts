import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const afterPack = require(path.join(ROOT, 'scripts', 'after-pack.cjs')) as (ctx: {
  appOutDir?: string;
  appDir?: string;
}) => Promise<void>;

function makeTempAppDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'starcheck-afterpack-'));
}

describe('afterPack locales 裁剪', () => {
  it('仅保留 en-US.pak 与 zh-CN.pak，不动合规文件与其他目录', async () => {
    const appDir = makeTempAppDir();
    const locales = path.join(appDir, 'locales');
    fs.mkdirSync(locales, { recursive: true });
    const files = [
      'en-US.pak', 'zh-CN.pak', 'af.pak', 'ar.pak', 'ja.pak', 'zh-TW.pak',
      'LICENSES.chromium.html', 'snapshot_blob.bin',
    ];
    for (const f of files) fs.writeFileSync(path.join(locales, f), 'fake');
    fs.writeFileSync(path.join(appDir, 'resources.pak'), 'fake'); // 应用根 resources.pak 不得受影响
    fs.mkdirSync(path.join(locales, 'subdir'), { recursive: true });
    try {
      await afterPack({ appOutDir: appDir });
      expect(fs.readdirSync(locales).sort()).toEqual(
        ['LICENSES.chromium.html', 'en-US.pak', 'snapshot_blob.bin', 'subdir', 'zh-CN.pak'].sort(),
      );
      expect(fs.existsSync(path.join(appDir, 'resources.pak'))).toBe(true);
      expect(fs.existsSync(path.join(locales, 'subdir'))).toBe(true);
    } finally {
      fs.rmSync(appDir, { recursive: true, force: true });
    }
  });

  it('locales 目录不存在或上下文为空时静默跳过，不抛异常', async () => {
    const appDir = makeTempAppDir();
    try {
      await expect(afterPack({ appDir })).resolves.toBeUndefined();
      await expect(afterPack({})).resolves.toBeUndefined();
    } finally {
      fs.rmSync(appDir, { recursive: true, force: true });
    }
  });

  it('package.json 已登记 afterPack 钩子', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as {
      build?: { afterPack?: string };
    };
    expect(pkg.build?.afterPack).toBe('scripts/after-pack.cjs');
  });
});
