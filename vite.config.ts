import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vitest/config';
import react from '@vitejs/plugin-react';

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(path.join(rootDir, 'package.json'), 'utf-8')) as { version: string };

/** 生产 CSP（index.html 内联写入的同一份；仅 dev 模式通过插件放宽）。 */
const DEV_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https://avatars.githubusercontent.com",
  "font-src 'self' data:",
  "connect-src 'self' ws: wss: http://localhost:* http://127.0.0.1:* https://api.github.com https://github.com",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-src 'none'",
].join('; ');

/**
 * 仅开发模式生效：把 index.html 中的严格 CSP 替换为放宽版本（HMR websocket / 内联 preamble）。
 * 生产构建（Electron / Android / web）保持 index.html 里的原始严格 CSP 不变。
 */
function devCspPlugin(): Plugin {
  return {
    name: 'starcheck-dev-csp',
    apply: 'serve',
    transformIndexHtml(html) {
      return html.replace(
        /(<meta http-equiv="Content-Security-Policy" content=")([^"]*)(")/i,
        (_m, p1: string, _p2: string, p3: string) => `${p1}${DEV_CSP}${p3}`,
      );
    },
  };
}

/** `vite build --mode win-pat-only`：仅 Windows 客户端使用，隐藏 OAuth 设备码入口，只保留 Token/授权码登录。 */
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [react(), devCspPlugin()],
  resolve: {
    alias: {
      '@': path.resolve(rootDir, 'src'),
    },
  },
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __AUTH_PAT_ONLY__: JSON.stringify(mode === 'win-pat-only'),
  },
  server: {
    port: 5173,
    strictPort: false,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    target: 'es2020',
    cssTarget: 'chrome90',
    chunkSizeWarningLimit: 1600,
  },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.{ts,tsx}'],
    restoreMocks: true,
    clearMocks: true,
    css: false,
    testTimeout: 20000,
    setupFiles: ['tests/setup.ts'],
  },
}));
