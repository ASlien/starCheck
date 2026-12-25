import type { ReactNode } from 'react';
import { t, useAuth, useRepoData, useSettings, useSync, type UiKey } from '@/hooks';
import { SYNC_INTERVAL_OPTIONS } from '@/lib/types';
import type { SyncIntervalMinutes } from '@/lib/types';
import { formatBeijingTime } from '@/lib/format';
import { IconChevronDown, IconRefresh } from '@/assets/icons';
import { Spinner } from '@/components/Spinner';
import { useUi } from '@/components/UiContext';
import { isFutureIso, rateLimitMessage } from '@/features/console/syncText';

const INTERVAL_KEYS: Record<SyncIntervalMinutes, UiKey> = {
  15: 'settings.interval15',
  30: 'settings.interval30',
  60: 'settings.interval60',
  180: 'settings.interval180',
  360: 'settings.interval360',
  720: 'settings.interval720',
  1440: 'settings.interval1440',
};

function SwitchButton({
  checked,
  label,
  testId,
  disabled,
  onToggle,
}: {
  checked: boolean;
  label: string;
  testId: string;
  disabled?: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className="switch"
      data-testid={testId}
      disabled={disabled}
      onClick={onToggle}
    >
      <span className="switch-thumb" />
    </button>
  );
}

/** 设置面板 · 同步（仅登录后显示） */
export function SyncSection() {
  const auth = useAuth();
  const settings = useSettings();
  const sync = useSync();
  const repoData = useRepoData();
  const ui = useUi();

  const s = settings.settings;
  const offline = auth.status === 'offline_signed_in';
  const syncing = sync.state.phase === 'syncing';
  const rateLimited = isFutureIso(sync.state.rateLimitedUntil);
  const lastSuccessAt = sync.state.lastSuccessAt;
  const nextAutoSyncAt = sync.state.nextAutoSyncAt;
  const cachedReleaseCount = repoData.rows.filter((row) => row.releaseStatus === 'ok').length;

  const handleToggleInclude = async () => {
    const next = !s.includePrerelease;
    await settings.updateSettings({ includePrerelease: next });
    ui.showToast(next ? t('settings.includeOnToast') : t('settings.includeOffToast'), 'info');
  };

  const handleToggleAuto = async () => {
    const next = !s.autoSync;
    await settings.updateSettings({ autoSync: next });
    ui.showToast(next ? t('settings.autoOnToast') : t('settings.autoOffToast'), 'info');
  };

  const handleIntervalChange = async (raw: string) => {
    const minutes = Number(raw) as SyncIntervalMinutes;
    if (!SYNC_INTERVAL_OPTIONS.includes(minutes)) return;
    await settings.updateSettings({ syncIntervalMinutes: minutes });
    ui.showToast(t('settings.intervalToast', { label: t(INTERVAL_KEYS[minutes]) }), 'info');
  };

  const handleSyncNow = async () => {
    if (syncing) return;
    if (offline) {
      ui.showToast(t('settings.offlineCannotSync'), 'error');
      return;
    }
    if (rateLimited && sync.state.rateLimitedUntil) {
      ui.showToast(rateLimitMessage('RATE_LIMITED', sync.state.rateLimitedUntil), 'error');
      return;
    }
    await sync.syncNow('full');
  };

  let nextAutoText: ReactNode;
  if (!s.autoSync) {
    nextAutoText = t('settings.autoOff');
  } else if (offline) {
    nextAutoText = t('settings.offlineReschedule');
  } else if (nextAutoSyncAt) {
    nextAutoText = t('settings.nextAutoAt', { time: formatBeijingTime(nextAutoSyncAt) });
  } else {
    nextAutoText = t('settings.notScheduled');
  }

  return (
    <section className="settings-section" id="settings-section-sync" aria-labelledby="settings-sync-title">
      <h3 className="settings-section-title" id="settings-sync-title">
        {t('settings.sync')}
      </h3>

      <div className="setting-row">
        <div className="setting-row-main">
          <div className="setting-row-label">{t('settings.includePrerelease')}</div>
          <div className="setting-row-desc">{t('settings.includePrereleaseDesc')}</div>
        </div>
        <div className="setting-row-control">
          <SwitchButton
            checked={s.includePrerelease}
            label={t('settings.includePrerelease')}
            testId="switch-include-prerelease"
            onToggle={() => void handleToggleInclude()}
          />
        </div>
      </div>

      <div className="setting-row">
        <div className="setting-row-main">
          <div className="setting-row-label">{t('settings.autoSync')}</div>
          <div className="setting-row-desc">{t('settings.autoSyncDesc')}</div>
        </div>
        <div className="setting-row-control">
          <SwitchButton
            checked={s.autoSync}
            label={t('settings.autoSync')}
            testId="switch-auto-sync"
            onToggle={() => void handleToggleAuto()}
          />
        </div>
      </div>

      <div className="setting-row">
        <div className="setting-row-main">
          <div className="setting-row-label">{t('settings.syncInterval')}</div>
          <div className="setting-row-desc">{t('settings.syncIntervalDesc')}</div>
        </div>
        <div className="setting-row-control">
          <span className="select-wrap">
            <label htmlFor="settings-interval" className="sr-only">
              {t('settings.syncInterval')}
            </label>
            <select
              id="settings-interval"
              className="select"
              value={s.syncIntervalMinutes}
              data-testid="sync-interval-select"
              onChange={(event) => void handleIntervalChange(event.target.value)}
            >
              {SYNC_INTERVAL_OPTIONS.map((minutes) => (
                <option key={minutes} value={minutes}>
                  {t(INTERVAL_KEYS[minutes])}
                </option>
              ))}
            </select>
            <IconChevronDown size={14} className="select-chevron" />
          </span>
        </div>
      </div>

      <dl className="sync-info">
        <div className="sync-info-row">
          <dt>{t('settings.lastSuccess')}</dt>
          <dd className="mono">
            {lastSuccessAt
              ? t('settings.lastSuccessAt', { time: formatBeijingTime(lastSuccessAt) })
              : t('settings.neverSynced')}
          </dd>
        </div>
        <div className="sync-info-row">
          <dt>{t('settings.nextAuto')}</dt>
          <dd>{nextAutoText}</dd>
        </div>
        <div className="sync-info-row">
          <dt>{t('settings.cache')}</dt>
          <dd>
            {t('settings.cacheValue', {
              repos: repoData.summary.total,
              releases: cachedReleaseCount,
            })}
          </dd>
        </div>
        {rateLimited && sync.state.rateLimitedUntil ? (
          <div className="sync-info-row sync-info-row--warn">
            <dt>{t('settings.apiRateLimit')}</dt>
            <dd>{t('settings.rateLimitRecovers', { time: formatBeijingTime(sync.state.rateLimitedUntil) })}</dd>
          </div>
        ) : null}
      </dl>

      <button
        type="button"
        className="btn btn--primary btn--lg sync-now-btn"
        data-testid="settings-sync-now"
        disabled={syncing || offline}
        aria-busy={syncing || undefined}
        onClick={() => void handleSyncNow()}
      >
        {syncing ? (
          <>
            <Spinner size={14} />
            <span>
              {t('common.syncingProgress', { completed: sync.state.completed, total: sync.state.total })}
            </span>
          </>
        ) : (
          <>
            <IconRefresh size={15} />
            <span>{t('settings.syncNowFull')}</span>
          </>
        )}
      </button>
      {offline ? <p className="setting-hint">{t('settings.offlineCannotSync')}</p> : null}
    </section>
  );
}
