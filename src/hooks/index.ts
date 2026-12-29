import type { AppError } from '@/lib/errors';
import { getLocale, categoryLabel, tLib } from '@/lib/format';
import type { Locale, LibI18nKey } from '@/lib/format';
import { uiZhCN, uiEnUS } from '@/i18n/ui';
import type { UiKey } from '@/i18n/ui';

export { AppStateProvider } from './AppStateProvider';
export { useAuth } from './useAuth';
export { useSync } from './useSync';
export { useRepoData } from './useRepoData';
export { useSettings } from './useSettings';
export { useAutoSync } from './useAutoSync';
export { openExternalUrl } from './openExternal';
export { copyText } from './clipboard';
export { APP_VERSION, getLocale, categoryLabel } from '@/lib/format';
export type { Locale, LibI18nKey } from '@/lib/format';
export type { UiKey } from '@/i18n/ui';
export type { AuthStatus, AuthController, SyncController, RepoDataController, SettingsController } from './types';
export type { SyncState } from './types';

const UI_KEY_SET: ReadonlySet<string> = new Set(Object.keys(uiZhCN));

function interpolate(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = vars[name];
    return value === undefined ? match : String(value);
  });
}

/**
 * 全应用统一文案入口（普通函数，无 React hook 依赖，可在事件回调/纯渲染函数/测试中调用）：
 * UI 字典优先 → lib 级 tLib → 中文兜底 → key；永不抛。
 * 语言由 getLocale() 读取；切换语言时 settings.updateSettings({ locale }) 触发 React 重渲染。
 */
export function t(key: UiKey | LibI18nKey, vars?: Record<string, string | number>): string {
  try {
    const dict = getLocale() === 'en-US' ? uiEnUS : uiZhCN;
    if (UI_KEY_SET.has(key)) {
      const raw = (dict as Record<string, string>)[key] ?? (uiZhCN as Record<string, string>)[key] ?? key;
      return interpolate(raw, vars);
    }
    const libText = tLib(key as LibI18nKey, vars);
    if (libText && libText !== key) return libText;
    const fallback = (uiZhCN as Record<string, string>)[key] ?? (uiEnUS as Record<string, string>)[key] ?? key;
    return interpolate(fallback, vars);
  } catch {
    return String(key);
  }
}

/**
 * 错误文案：优先按错误码取 lib 级多语言文案（errors.<CODE>），
 * 若 lib 未提供该码对应词条则回退到 AppError.message（绝不抛）。
 */
export function errorMessage(err: AppError | null | undefined): string {
  if (!err) return '';
  const key = `errors.${err.code}` as LibI18nKey;
  const localized = t(key);
  return localized === key ? err.message : localized;
}

/* v1.4 增量：原生托盘与开机自启能力探测及 fail-safe 包装（实现见 ./native） */
export { capabilities, getTrayState, setTrayEnabled, getAutoLaunch, setAutoLaunch } from './native';
export type { Capabilities } from './native';

/* v1.5 增量：应用内自动更新原生包装（实现见 ./native）与在线检查更新 store / 调度（实现见 ./useUpdateCheck） */
export {
  getUpdateCapability,
  downloadUpdate,
  installUpdate,
  cancelUpdateDownload,
  onUpdateProgress,
} from './native';
export {
  useUpdateCheck,
  runUpdateCheck,
  hydrateUpdateState,
  dismissUpdateBanner,
  subscribeUpdate,
  getUpdateSnapshot,
  __resetUpdateStoreForTests,
} from './useUpdateCheck';
export type { UpdatePhase, UpdateSnapshot } from './useUpdateCheck';
