import { useSyncExternalStore } from 'react';
import { AppStateProvider, useAuth, useUpdateCheck } from '@/hooks';
import { getState, subscribe } from '@/hooks/store';
import { UiProvider } from '@/components/UiContext';
import { BootScreen } from '@/features/auth/BootScreen';
import { LoginScreen } from '@/features/auth/LoginScreen';
import { ConsoleScreen } from '@/features/console/ConsoleScreen';
import { SettingsPanel } from '@/features/settings/SettingsPanel';

/**
 * 根组件（INTERFACE §1 / §8.5）：
 * <AppStateProvider> 包裹全部 hooks 使用方；按 auth.status 切换：
 * bootstrapping → 启动屏；signed_out / device_pending / pat_verifying → 登录页；
 * signed_in / offline_signed_in → 主控制台（其顶层调用 useAutoSync）。
 * 设置面板与 Toast 两个分支共用；Android 返回键浮层栈在 `@/components/overlay` 顶层单例监听。
 */
function Root() {
  const auth = useAuth();
  // v1.5：自动检查更新调度（登录页也生效，不依赖登录态；由 settings.autoCheckUpdates 控制）
  useUpdateCheck();
  // 订阅 settings.locale 字符串快照（原值、不新建对象）：语言切换时整棵子树即时重渲染以重新读取 t()，
  // 不 remount、不丢筛选/滚动态，也不改动 store 状态。
  useSyncExternalStore(
    subscribe,
    () => getState().settings.locale,
    () => getState().settings.locale,
  );

  if (auth.status === 'bootstrapping') {
    return <BootScreen />;
  }

  const authed = auth.status === 'signed_in' || auth.status === 'offline_signed_in';

  return (
    <div className="app-root">
      {authed ? <ConsoleScreen /> : <LoginScreen />}
      <SettingsPanel />
    </div>
  );
}

export default function App() {
  return (
    <AppStateProvider>
      <UiProvider>
        <Root />
      </UiProvider>
    </AppStateProvider>
  );
}
