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
