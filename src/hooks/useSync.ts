import { useMemo, useSyncExternalStore } from 'react';
import * as controller from './controller';
import { useAssertInProvider } from './context';
import { getState, subscribe } from './store';
import type { SyncController } from './types';

export function useSync(): SyncController {
  useAssertInProvider();
  const state = useSyncExternalStore(
    subscribe,
    () => getState().sync,
    () => getState().sync,
  );
  const authStatus = useSyncExternalStore(
    subscribe,
    () => getState().auth.status,
    () => getState().auth.status,
  );

  return useMemo<SyncController>(() => {
    const rl = state.rateLimitedUntil ? Date.parse(state.rateLimitedUntil) : NaN;
    const rateLimited = Number.isFinite(rl) && rl > Date.now();
    const canSync = authStatus === 'signed_in' && state.phase !== 'syncing' && !rateLimited;
    return {
      state,
      canSync,
      syncNow: controller.syncNow,
      cancelSync: controller.cancelSync,
      clearSyncNotice: controller.clearSyncNotice,
    };
  }, [state, authStatus]);
}
