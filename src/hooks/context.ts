import { createContext, useContext } from 'react';

/** AppStateProvider 挂载标记：在 Provider 之外调用任何 hook 属编程错误（抛出）。 */
export const ProviderMountedContext = createContext<boolean>(false);

export function useAssertInProvider(): void {
  const mounted = useContext(ProviderMountedContext);
  if (!mounted) {
    throw new Error('starCheck hooks 必须在 <AppStateProvider> 内部调用');
  }
}
