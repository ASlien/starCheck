import { useEffect, useState, type ReactNode } from 'react';
import { capabilities, t, useAuth, useRepoData, useSettings, useSync, type UiKey } from '@/hooks';
import { SYNC_INTERVAL_OPTIONS } from '@/lib/types';
import type { SyncIntervalMinutes, SyncRoute } from '@/lib/types';
import { formatBeijingTime } from '@/lib/format';
import { SYNC_PROXY_PRESETS, SYNC_ROUTE_OPTIONS } from '@/lib/sync-route';
import { normalizeProxyPrefix, proxyHostLabel } from '@/lib/update-route';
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

/** 同步线路两选一（v1.1.5 增量）：直连 GitHub（默认）/ 加速代理 */
const SYNC_ROUTE_LABELS: Record<SyncRoute, UiKey> = {
  direct: 'settings.syncRouteDirect',
  proxy: 'settings.syncRouteProxy',
};

/** 同步加速代理预设（testid 由 hostname 派生：gh-proxy.com → sync-proxy-gh-proxy-com） */
const SYNC_PROXY_PRESET_OPTIONS: ReadonlyArray<{ prefix: string; label: string; testId: string }> = SYNC_PROXY_PRESETS.map(
  (prefix) => {
    const label = proxyHostLabel(prefix);
    return { prefix, label, testId: `sync-proxy-${label.replace(/\./g, '-')}` };
  },
);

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

  // v1.1.5：同步线路（仅 Electron 生效；默认直连，显式选择加速代理时才把 API 请求经代理转发）
  const syncRoute = s.syncRoute;
  const savedProxy = s.syncProxy;
  const savedPreset = SYNC_PROXY_PRESETS.find((prefix) => prefix === savedProxy) ?? null;
  // 自定义代理：当前保存值不在预设内时默认处于「自定义」态
  const [customMode, setCustomMode] = useState<boolean>(savedPreset === null);
  const [proxyDraft, setProxyDraft] = useState<string>(savedPreset === null ? savedProxy : '');
  const [proxyInvalid, setProxyInvalid] = useState(false);

  // 已保存代理值变化（切预设 / 保存自定义 / 设置被外部修改）时同步本地编辑态
  useEffect(() => {
    setProxyInvalid(false);
    if (savedPreset !== null) {
      setCustomMode(false);
    } else {
      setCustomMode(true);
      setProxyDraft(savedProxy);
    }
  }, [savedProxy, savedPreset]);

  const handleSyncRouteChange = async (next: SyncRoute) => {
    if (next === syncRoute) return;
    await settings.updateSettings({ syncRoute: next });
    ui.showToast(next === 'proxy' ? t('settings.syncRouteProxyToast') : t('settings.syncRouteDirectToast'), 'info');
  };

  const handleSelectSyncPreset = async (prefix: string) => {
    setCustomMode(false);
    setProxyInvalid(false);
    if (prefix !== savedProxy) await settings.updateSettings({ syncProxy: prefix });
  };

  const handleSelectSyncCustom = () => {
    setCustomMode(true);
    setProxyInvalid(false);
    setProxyDraft(savedPreset === null ? savedProxy : '');
  };

  /** 校验自定义同步代理前缀：合法才保存（自动补尾部 /），非法显示错误且不保存。 */
  const handleCommitCustomSyncProxy = async () => {
    const normalized = normalizeProxyPrefix(proxyDraft);
    if (normalized === null) {
      setProxyInvalid(true);
      return;
    }
    setProxyInvalid(false);
    if (normalized !== savedProxy) await settings.updateSettings({ syncProxy: normalized });
  };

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

      {/* v1.1.5：同步线路与加速代理（仅 Electron 生效：API 请求由主进程经代理转发，失败自动回退直连） */}
      {capabilities.electron ? (
        <>
          <div className="setting-block">
            <div className="setting-row-label">{t('settings.syncRouteLabel')}</div>
            <div
              className="segmented segmented--startup segmented--route"
              role="radiogroup"
              aria-label={t('settings.syncRouteLabel')}
            >
              {SYNC_ROUTE_OPTIONS.map((value) => {
                const checked = syncRoute === value;
                return (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={checked}
                    className={`segmented-item${checked ? ' is-active' : ''}`}
                    data-testid={`sync-route-${value}`}
                    onClick={() => void handleSyncRouteChange(value)}
                  >
                    {t(SYNC_ROUTE_LABELS[value])}
                  </button>
                );
              })}
            </div>
            <p className="setting-row-desc">{t('settings.syncRouteDesc')}</p>
          </div>

          {syncRoute === 'proxy' ? (
            <div className="setting-block">
              <div className="setting-row-label">{t('settings.syncProxyLabel')}</div>
              <div
                className="segmented segmented--startup segmented--route"
                role="radiogroup"
                aria-label={t('settings.syncProxyLabel')}
              >
                {SYNC_PROXY_PRESET_OPTIONS.map((option) => {
                  const checked = !customMode && savedProxy === option.prefix;
                  return (
                    <button
                      key={option.prefix}
                      type="button"
                      role="radio"
                      aria-checked={checked}
                      className={`segmented-item${checked ? ' is-active' : ''}`}
                      data-testid={option.testId}
                      onClick={() => void handleSelectSyncPreset(option.prefix)}
                    >
                      {option.label}
                    </button>
                  );
                })}
                <button
                  type="button"
                  role="radio"
                  aria-checked={customMode}
                  className={`segmented-item${customMode ? ' is-active' : ''}`}
                  data-testid="sync-proxy-custom"
                  onClick={handleSelectSyncCustom}
                >
                  {t('update.proxyCustom')}
                </button>
              </div>
              <p className="setting-row-desc">{t('settings.syncProxyDesc')}</p>
              <p className="setting-hint setting-hint--warn" role="note" data-testid="sync-proxy-warn">
                {t('settings.syncProxyWarn')}
              </p>
              {customMode ? (
                <>
                  <input
                    type="url"
                    className="input input--mono update-proxy-input"
                    data-testid="sync-proxy-input"
                    aria-label={t('settings.syncProxyLabel')}
                    aria-invalid={proxyInvalid || undefined}
                    placeholder={t('update.proxyPlaceholder')}
                    spellCheck={false}
                    autoComplete="off"
                    value={proxyDraft}
                    onChange={(event) => {
                      setProxyDraft(event.target.value);
                      if (proxyInvalid) setProxyInvalid(false);
                    }}
                    onBlur={() => void handleCommitCustomSyncProxy()}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        void handleCommitCustomSyncProxy();
                      }
                    }}
                  />
                  {proxyInvalid ? (
                    <p className="setting-hint setting-hint--warn" role="alert" data-testid="sync-proxy-error">
                      {t('update.proxyInvalid')}
                    </p>
                  ) : (
                    <p className="setting-hint">{t('update.proxySaveHint')}</p>
                  )}
                </>
              ) : null}
            </div>
          ) : null}
        </>
      ) : null}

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
