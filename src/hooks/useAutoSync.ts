import { useEffect, useSyncExternalStore } from 'react';
import * as controller from './controller';
import { useAssertInProvider } from './context';
import { getState, subscribe } from './store';

/**
 * 自动同步调度（INTERFACE §8.4 / PRD §8.3）：在已登录分支的顶层组件内调用一次。
 * 未登录时安全 no-op；定时器为单 setTimeout（30s 粒度重算），卸载时清理。
 */
export function useAutoSync(): void {
  useAssertInProvider();
  const authStatus = useSyncExternalStore(
    subscribe,
    () => getState().auth.status,
    () => getState().auth.status,
  );
  const autoSync = useSyncExternalStore(
    subscribe,
    () => getState().settings.autoSync,
    () => getState().settings.autoSync,
  );
  const intervalMinutes = useSyncExternalStore(
    subscribe,
    () => getState().settings.syncIntervalMinutes,
    () => getState().settings.syncIntervalMinutes,
  );
  const phase = useSyncExternalStore(
    subscribe,
    () => getState().sync.phase,
    () => getState().sync.phase,
  );

  useEffect(() => {
    controller.mountAutoSync();
    return () => {
      controller.unmountAutoSync();
    };
  }, []);

  useEffect(() => {
    controller.autoSyncRefresh();
  }, [authStatus, autoSync, intervalMinutes, phase]);
}
