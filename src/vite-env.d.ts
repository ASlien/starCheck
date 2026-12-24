/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** 构建期注入的默认 GitHub OAuth App Client ID（可留空）。 */
  readonly VITE_GITHUB_CLIENT_ID?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

/** 构建期注入的 package.json version（vite.config.ts `define`）。 */
declare const __APP_VERSION__: string;

/** 构建期注入：Windows 客户端仅保留 Token/授权码登录（`vite build --mode win-pat-only`）。 */
declare const __AUTH_PAT_ONLY__: boolean;
