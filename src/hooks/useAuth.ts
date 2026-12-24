import { useMemo, useSyncExternalStore } from 'react';
import * as controller from './controller';
import { useAssertInProvider } from './context';
import { getState, subscribe } from './store';
import type { AuthController } from './types';

export function useAuth(): AuthController {
  useAssertInProvider();
  const auth = useSyncExternalStore(
    subscribe,
    () => getState().auth,
    () => getState().auth,
  );

  return useMemo<AuthController>(
    () => ({
      status: auth.status,
      session: auth.session,
      profile: auth.profile,
      deviceCode: auth.deviceCode,
      deviceExpiresAt: auth.deviceExpiresAt,
      authError: auth.authError,
      expiredNotice: auth.expiredNotice,
      startDeviceFlow: controller.startDeviceFlow,
      cancelDeviceFlow: controller.cancelDeviceFlow,
      signInWithPat: controller.signInWithPat,
      signOut: controller.signOut,
      clearAuthError: controller.clearAuthError,
      dismissExpiredNotice: controller.dismissExpiredNotice,
      openVerificationPage: controller.openVerificationPage,
    }),
    [auth],
  );
}
