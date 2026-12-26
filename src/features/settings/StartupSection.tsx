import { useEffect, useRef, useState } from 'react';
import {
  capabilities,
  getAutoLaunch,
  getTrayState,
  setAutoLaunch,
  t,
  useSettings,
  type UiKey,
} from '@/hooks';
import type { ExitBehavior } from '@/lib/types';
import { useUi } from '@/components/UiContext';

const EXIT_OPTIONS: ReadonlyArray<{ value: ExitBehavior; labelKey: UiKey }> = [
  { value: 'quit', labelKey: 'settings.exitQuit' },
  { value: 'tray', labelKey: 'settings.exitTray' },
];

/** 设置面板 · 启动与退出（仅 Electron 端；托盘与开机自启能力经 @/hooks 封装，不直接访问原生桥） */
export function StartupSection() {
  const settings = useSettings();
  const ui = useUi();
  const [trayAvailable, setTrayAvailable] = useState(true);
  const [autoLaunchBusy, setAutoLaunchBusy] = useState(false);

  const exitBehavior = settings.settings.exitBehavior;
  const autoLaunch = settings.settings.autoLaunch;
  const autoLaunchRef = useRef(autoLaunch);
  autoLaunchRef.current = autoLaunch;

  useEffect(() => {
    if (capabilities?.electron !== true) return;
    let alive = true;
    void getTrayState().then((res) => {
      if (!alive) return;
      setTrayAvailable(res.ok ? res.data.available : false);
    });
    return () => {
      alive = false;
    };
  }, []);

  // 挂载与设置面板打开时以 OS 启动项真实状态校准镜像值；读取失败仅提示，不改动本地设置
  useEffect(() => {
    if (!ui.settingsOpen || capabilities?.electron !== true || capabilities.autoLaunch === false) return;
    let alive = true;
    void getAutoLaunch().then((res) => {
      if (!alive) return;
      if (!res.ok) {
        ui.showToast(t('settings.autoLaunchReadFailed'), 'error');
        return;
      }
      const osState = res.data.openAtLogin;
      if (osState !== autoLaunchRef.current) {
        autoLaunchRef.current = osState;
        void settings.updateSettings({ autoLaunch: osState });
        ui.showToast(t('settings.autoLaunchSynced'), 'info');
      }
    });
    return () => {
      alive = false;
    };
  }, [ui.settingsOpen, ui.showToast]);

  const handleExitBehaviorChange = async (next: ExitBehavior) => {
    if (next === exitBehavior) return;
    if (next === 'tray' && !trayAvailable) return;
    await settings.updateSettings({ exitBehavior: next });
  };

  const handleToggleAutoLaunch = async () => {
    if (autoLaunchBusy || capabilities?.autoLaunch === false) return;
    const next = !autoLaunch;
    setAutoLaunchBusy(true);
    try {
      const res = await setAutoLaunch(next);
      if (!res.ok) {
        // 未提前改写本地镜像值，失败即保持原值
        ui.showToast(t('settings.autoLaunchFailedToast'), 'error');
        return;
      }
      await settings.updateSettings({ autoLaunch: res.data.openAtLogin });
      ui.showToast(
        res.data.openAtLogin ? t('settings.autoLaunchOnToast') : t('settings.autoLaunchOffToast'),
        'info',
      );
    } finally {
      setAutoLaunchBusy(false);
    }
  };

  if (capabilities?.electron !== true) return null;

  return (
    <section
      className="settings-section"
      id="settings-section-startup"
      aria-labelledby="settings-startup-title"
    >
      <h3 className="settings-section-title" id="settings-startup-title">
        {t('settings.startup')}
      </h3>

      <div className="setting-block">
        <div className="setting-row-label">{t('settings.exitBehavior')}</div>
        <div
          className="segmented segmented--startup"
          role="radiogroup"
          aria-label={t('settings.exitBehaviorAria')}
        >
          {EXIT_OPTIONS.map((option) => {
            const checked = exitBehavior === option.value;
            const disabled = option.value === 'tray' && !trayAvailable;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={checked}
                aria-pressed={checked}
                className={`segmented-item${checked ? ' is-active' : ''}`}
                data-testid={`exit-behavior-${option.value}`}
                disabled={disabled}
                onClick={() => void handleExitBehaviorChange(option.value)}
              >
                {t(option.labelKey)}
              </button>
            );
          })}
        </div>
        <p className="setting-row-desc">{t('settings.exitBehaviorDesc')}</p>
        {!trayAvailable ? (
          <p className="setting-hint setting-hint--warn">{t('settings.trayUnavailable')}</p>
        ) : null}
      </div>

      <div className="setting-row">
        <div className="setting-row-main">
          <div className="setting-row-label">{t('settings.autoLaunch')}</div>
          <div className="setting-row-desc">{t('settings.autoLaunchDesc')}</div>
        </div>
        <div className="setting-row-control">
          <button
            type="button"
            role="switch"
            aria-checked={autoLaunch}
            aria-label={t('settings.autoLaunch')}
            className="switch"
            data-testid="auto-launch-toggle"
            disabled={autoLaunchBusy || capabilities.autoLaunch === false}
            onClick={() => void handleToggleAutoLaunch()}
          >
            <span className="switch-thumb" />
          </button>
        </div>
      </div>
    </section>
  );
}
