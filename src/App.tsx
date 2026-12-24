import { AppStateProvider, useAuth } from '@/hooks';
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
