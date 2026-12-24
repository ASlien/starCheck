import { useMemo, useSyncExternalStore } from 'react';
import { effectiveClientId } from '@/lib/auth';
import * as controller from './controller';
import { useAssertInProvider } from './context';
import { getState, subscribe } from './store';
import type { SettingsController } from './types';

export function useSettings(): SettingsController {
  useAssertInProvider();
  const settings = useSyncExternalStore(
    subscribe,
    () => getState().settings,
    () => getState().settings,
  );

  return useMemo<SettingsController>(() => {
    const eff = effectiveClientId(settings);
    return {
      settings,
      effectiveClientId: eff.clientId,
      clientIdSource: eff.source,
      updateSettings: controller.updateSettings,
      resetClientIdOverride: controller.resetClientIdOverride,
    };
  }, [settings]);
}
