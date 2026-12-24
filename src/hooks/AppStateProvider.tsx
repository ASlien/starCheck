import { useEffect, type ReactNode } from 'react';
import * as controller from './controller';
import { ProviderMountedContext } from './context';

/**
 * 唯一 Provider（INTERFACE §8.3）：挂载时初始化 store（读设置/主题/会话恢复/首次同步调度）。
 * 内部使用模块级 guard，React StrictMode 双执行也只初始化一次。无必需 props。
 */
export function AppStateProvider({ children }: { children?: ReactNode }) {
  useEffect(() => {
    void controller.bootstrap();
  }, []);

  return <ProviderMountedContext.Provider value={true}>{children}</ProviderMountedContext.Provider>;
}
