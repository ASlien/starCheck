import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { openExternalUrl, t } from '@/hooks';
import { ToastHost } from './ToastHost';
import type { ToastData, ToastKind } from './ToastHost';

export type SettingsSection = 'account' | 'auth' | 'sync' | 'startup' | 'update' | 'appearance' | 'about';

export interface UiContextValue {
  settingsOpen: boolean;
  settingsSection: SettingsSection | null;
  openSettings: (section?: SettingsSection) => void;
  closeSettings: () => void;
  showToast: (message: string, kind?: ToastKind) => void;
  /** 外链唯一出口包装：失败时 Toast「链接不在允许的外部域名白名单内，已阻止打开」（INTERFACE §8.1 / §13） */
  openExternal: (url: string | null | undefined) => Promise<void>;
}

const UiContext = createContext<UiContextValue | null>(null);

const TOAST_DURATION_MS = 3200;
const TOAST_ERROR_DURATION_MS = 5000;

export function useUi(): UiContextValue {
  const ctx = useContext(UiContext);
  if (!ctx) throw new Error('useUi must be used within UiProvider');
  return ctx;
}

export function UiProvider({ children }: { children: ReactNode }) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSection | null>(null);
  const [toast, setToast] = useState<ToastData | null>(null);
  const seqRef = useRef(0);
  const timerRef = useRef<number | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => clearTimer, [clearTimer]);

  const showToast = useCallback(
    (message: string, kind: ToastKind = 'info') => {
      seqRef.current += 1;
      setToast({ id: seqRef.current, message, kind });
      clearTimer();
      timerRef.current = window.setTimeout(
        () => {
          setToast(null);
          timerRef.current = null;
        },
        kind === 'error' ? TOAST_ERROR_DURATION_MS : TOAST_DURATION_MS,
      );
    },
    [clearTimer],
  );

  const openSettings = useCallback((section?: SettingsSection) => {
    setSettingsSection(section ?? null);
    setSettingsOpen(true);
  }, []);

  const closeSettings = useCallback(() => {
    setSettingsOpen(false);
    setSettingsSection(null);
  }, []);

  const openExternal = useCallback(
    async (url: string | null | undefined) => {
      if (!url) return;
      const ok = await openExternalUrl(url);
      if (!ok) showToast(t('tooltip.externalBlocked'), 'error');
    },
    [showToast],
  );

  const value = useMemo<UiContextValue>(
    () => ({
      settingsOpen,
      settingsSection,
      openSettings,
      closeSettings,
      showToast,
      openExternal,
    }),
    [settingsOpen, settingsSection, openSettings, closeSettings, showToast, openExternal],
  );

  return (
    <UiContext.Provider value={value}>
      {children}
      <ToastHost toast={toast} />
    </UiContext.Provider>
  );
}
