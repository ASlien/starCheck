import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import {
  capabilities,
  cancelUpdateDownload,
  downloadUpdate,
  getUpdateCapability,
  getUpdateSnapshot,
  hydrateUpdateState,
  installUpdate,
  onUpdateProgress,
  runUpdateCheck,
  subscribeUpdate,
  t,
  useSettings,
  type UiKey,
} from '@/hooks';
import type { StarcheckUpdateCapability } from '@/lib/global';
import { APP_VERSION, formatBeijingTime } from '@/lib/format';
import type { UpdateRoute } from '@/lib/types';
import { formatBytes, resolveDownloadUrl } from '@/lib/update';
import { UPDATE_PROXY_PRESETS, normalizeProxyPrefix, proxyHostLabel } from '@/lib/update-route';
import { IconExternal, IconRefresh } from '@/assets/icons';
import { Spinner } from '@/components/Spinner';
import { useUi } from '@/components/UiContext';

type DownloadPhase = 'idle' | 'downloading' | 'downloaded' | 'installing';

interface DownloadState {
  phase: DownloadPhase;
  received: number;
  total: number;
  /** 当前下载线路标签（主进程推送）；未知时为 null */
  route: string | null;
}

const IDLE_DOWNLOAD: DownloadState = { phase: 'idle', received: 0, total: 0, route: null };

/** 直连线路的显示名（与主进程 update-download 的进度事件标签一致，非 UI 文案） */
const DIRECT_ROUTE_LABEL = 'GitHub';

/** 下载线路三选一（v1.1.4 增量） */
const ROUTE_OPTIONS: ReadonlyArray<{ value: UpdateRoute; labelKey: UiKey }> = [
  { value: 'auto', labelKey: 'update.routeAuto' },
  { value: 'direct', labelKey: 'update.routeDirect' },
  { value: 'proxy', labelKey: 'update.routeProxy' },
];

/** 内置加速代理预设（testid 由 hostname 派生：gh-proxy.com → update-proxy-gh-proxy-com） */
const PROXY_PRESET_OPTIONS: ReadonlyArray<{ prefix: string; label: string; testId: string }> = UPDATE_PROXY_PRESETS.map(
  (prefix) => {
    const label = proxyHostLabel(prefix);
    return { prefix, label, testId: `update-proxy-${label.replace(/\./g, '-')}` };
  },
);

/**
 * 设置面板 · 更新（v1.5 增量；所有平台都显示）。
 * - 当前版本 / 自动检查更新开关 / 立即检查更新；
 * - v1.1.4：下载线路（自动测速择优 / 仅 GitHub / 仅加速代理）+ 加速代理前缀（仅 Windows 安装版显示）；
 * - 检查结果：已是最新 / 发现新版本（标题、发布时间、notes 摘要）/ 检查失败（可读错误 + 重试）；
 * - 主操作：Electron Windows 安装版 → 下载并安装（进度 + 线路 + 取消）→ 重启并安装；
 *   其余平台（便携版 / macOS / Android / Web）→ 前往下载页。
 */
export function UpdateSection() {
  const settings = useSettings();
  const ui = useUi();
  const snapshot = useSyncExternalStore(subscribeUpdate, getUpdateSnapshot, getUpdateSnapshot);

  const [capability, setCapability] = useState<StarcheckUpdateCapability | null>(null);
  const [download, setDownload] = useState<DownloadState>(IDLE_DOWNLOAD);
  const [notice, setNotice] = useState<string | null>(null);
  const [checkBusy, setCheckBusy] = useState(false);

  const autoCheck = settings.settings.autoCheckUpdates;
  const route = settings.settings.updateRoute;
  const savedProxy = settings.settings.updateProxy;
  const savedPreset = UPDATE_PROXY_PRESETS.find((prefix) => prefix === savedProxy) ?? null;
  // 自定义代理：当前保存值不在预设内时默认处于「自定义」态
  const [customMode, setCustomMode] = useState<boolean>(savedPreset === null);
  const [proxyDraft, setProxyDraft] = useState<string>(savedPreset === null ? savedProxy : '');
  const [proxyInvalid, setProxyInvalid] = useState(false);

  const updaterAvailable = capabilities?.updater === true;
  const checking = checkBusy || snapshot.phase === 'checking';
  const release = snapshot.release;
  const asset = snapshot.asset;
  const canAutoUpdate = capability?.canAutoUpdate === true;
  // 主进程 update-download 要求 size 为有限正数：资产缺 size（解析为 0）时无法应用内下载 → 降级「前往下载页」
  const installableAsset = canAutoUpdate && asset !== null && asset.size > 0 ? asset : null;
  // 已选线路的预期标签（进度事件未带 route 时兜底；auto 需等测速结果，故为 null）
  const expectedRouteLabel = route === 'direct' ? DIRECT_ROUTE_LABEL : route === 'proxy' ? proxyHostLabel(savedProxy) : null;
  const activeRouteLabel = download.route ?? expectedRouteLabel;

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

  // 读取持久化的上次检查时间 / 已关闭版本（幂等）
  useEffect(() => {
    void hydrateUpdateState();
  }, []);

  // 查询主进程更新能力（仅 Electron）
  useEffect(() => {
    if (!updaterAvailable) return;
    let alive = true;
    void getUpdateCapability().then((res) => {
      if (!alive) return;
      if (res.ok) setCapability(res.data);
    });
    return () => {
      alive = false;
    };
  }, [updaterAvailable]);

  // 订阅主进程推送的下载进度
  useEffect(() => {
    if (!updaterAvailable) return;
    const unsubscribe = onUpdateProgress((progress) => {
      if (progress.phase === 'downloading') {
        setDownload((prev) => ({
          phase: 'downloading',
          received: progress.received,
          total: progress.total > 0 ? progress.total : prev.total,
          route: typeof progress.route === 'string' && progress.route !== '' ? progress.route : prev.route,
        }));
      } else if (progress.phase === 'downloaded') {
        setDownload((prev) => ({
          phase: 'downloaded',
          received: progress.received > 0 ? progress.received : prev.received,
          total: progress.total > 0 ? progress.total : prev.total,
          route: typeof progress.route === 'string' && progress.route !== '' ? progress.route : prev.route,
        }));
      } else if (progress.phase === 'cancelled') {
        setDownload(IDLE_DOWNLOAD);
        setNotice(t('update.cancelled'));
      } else {
        setDownload(IDLE_DOWNLOAD);
        setNotice(t('update.downloadFailed'));
      }
    });
    return () => {
      if (typeof unsubscribe === 'function') unsubscribe();
    };
  }, [updaterAvailable]);

  const handleToggleAutoCheck = useCallback(async () => {
    const next = !autoCheck;
    await settings.updateSettings({ autoCheckUpdates: next });
    ui.showToast(next ? t('update.autoCheckOnToast') : t('update.autoCheckOffToast'), 'info');
  }, [autoCheck, settings, ui]);

  const handleRouteChange = useCallback(
    async (next: UpdateRoute) => {
      if (next === route) return;
      await settings.updateSettings({ updateRoute: next });
    },
    [route, settings],
  );

  const handleSelectPreset = useCallback(
    async (prefix: string) => {
      setCustomMode(false);
      setProxyInvalid(false);
      if (prefix !== savedProxy) await settings.updateSettings({ updateProxy: prefix });
    },
    [savedProxy, settings],
  );

  const handleSelectCustom = useCallback(() => {
    setCustomMode(true);
    setProxyInvalid(false);
    setProxyDraft(savedPreset === null ? savedProxy : '');
  }, [savedPreset, savedProxy]);

  /** 校验自定义前缀：合法才保存（自动补尾部 /），非法显示错误且不保存。 */
  const handleCommitCustomProxy = useCallback(async () => {
    const normalized = normalizeProxyPrefix(proxyDraft);
    if (normalized === null) {
      setProxyInvalid(true);
      return;
    }
    setProxyInvalid(false);
    if (normalized !== savedProxy) await settings.updateSettings({ updateProxy: normalized });
  }, [proxyDraft, savedProxy, settings]);

  const handleCheck = useCallback(async () => {
    if (checking) return;
    setCheckBusy(true);
    setNotice(null);
    try {
      await runUpdateCheck(true);
    } finally {
      setCheckBusy(false);
    }
  }, [checking]);

  const handleOpenDownloadPage = useCallback(() => {
    if (!release) return;
    // Android APK 资产直链（github.com）可直接打开；其余平台统一打开 Release 页面
    const preferAsset = asset !== null && /\.apk$/i.test(asset.name);
    void ui.openExternal(resolveDownloadUrl(release, asset, preferAsset));
  }, [release, asset, ui]);

  const handleDownload = useCallback(async () => {
    if (!release || !installableAsset) return;
    setNotice(null);
    setDownload({ phase: 'downloading', received: 0, total: installableAsset.size, route: null });
    const res = await downloadUpdate({
      url: installableAsset.url,
      fileName: installableAsset.name,
      size: installableAsset.size,
      route,
      proxy: savedProxy,
    });
    if (!res.ok) {
      setDownload(IDLE_DOWNLOAD);
      setNotice(res.error.message || t('update.downloadFailed'));
      return;
    }
    setDownload((prev) => ({
      phase: 'downloaded',
      received: res.data.bytes > 0 ? res.data.bytes : prev.received,
      total: prev.total > 0 ? prev.total : res.data.bytes,
      route: prev.route,
    }));
  }, [release, installableAsset, route, savedProxy]);

  const handleCancel = useCallback(async () => {
    await cancelUpdateDownload();
  }, []);

  const handleInstall = useCallback(async () => {
    if (download.phase !== 'downloaded') return;
    setNotice(null);
    setDownload((prev) => ({ ...prev, phase: 'installing' }));
    const res = await installUpdate();
    if (!res.ok) {
      setDownload((prev) => ({ ...prev, phase: 'downloaded' }));
      setNotice(t('update.installFailed'));
    }
  }, [download.phase]);

  const percent = download.total > 0 ? Math.min(100, Math.round((download.received / download.total) * 100)) : 0;

  let fallbackHint = t('update.manualOnlyHint');
  if (capability?.portable === true) fallbackHint = t('update.portableHint');
  else if (capability?.canAutoUpdate === true && installableAsset === null) fallbackHint = t('update.assetMissingHint');

  return (
    <section className="settings-section" id="settings-section-update" aria-labelledby="settings-update-title">
      <h3 className="settings-section-title" id="settings-update-title">
        {t('update.title')}
      </h3>

      <div className="setting-row">
        <div className="setting-row-main">
          <div className="setting-row-label">{t('update.currentVersion')}</div>
          <div className="setting-row-desc mono" data-testid="update-current-version">
            v{APP_VERSION}
          </div>
        </div>
      </div>

      <div className="setting-row">
        <div className="setting-row-main">
          <div className="setting-row-label">{t('update.autoCheck')}</div>
          <div className="setting-row-desc">{t('update.autoCheckDesc')}</div>
        </div>
        <div className="setting-row-control">
          <button
            type="button"
            role="switch"
            aria-checked={autoCheck}
            aria-label={t('update.autoCheck')}
            className="switch"
            data-testid="auto-check-updates-toggle"
            onClick={() => void handleToggleAutoCheck()}
          >
            <span className="switch-thumb" />
          </button>
        </div>
      </div>

      {/* v1.1.4：下载线路与加速代理（仅支持应用内自动更新的 Windows 安装版显示） */}
      {canAutoUpdate ? (
        <>
          <div className="setting-block">
            <div className="setting-row-label">{t('update.routeLabel')}</div>
            <div
              className="segmented segmented--startup segmented--route"
              role="radiogroup"
              aria-label={t('update.routeLabel')}
            >
              {ROUTE_OPTIONS.map((option) => {
                const checked = route === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={checked}
                    className={`segmented-item${checked ? ' is-active' : ''}`}
                    data-testid={`update-route-${option.value}`}
                    onClick={() => void handleRouteChange(option.value)}
                  >
                    {t(option.labelKey)}
                  </button>
                );
              })}
            </div>
            <p className="setting-row-desc">{t('update.routeDesc')}</p>
          </div>

          {route !== 'direct' ? (
            <div className="setting-block">
              <div className="setting-row-label">{t('update.proxyLabel')}</div>
              <div
                className="segmented segmented--startup segmented--route"
                role="radiogroup"
                aria-label={t('update.proxyLabel')}
              >
                {PROXY_PRESET_OPTIONS.map((option) => {
                  const checked = !customMode && savedProxy === option.prefix;
                  return (
                    <button
                      key={option.prefix}
                      type="button"
                      role="radio"
                      aria-checked={checked}
                      className={`segmented-item${checked ? ' is-active' : ''}`}
                      data-testid={option.testId}
                      onClick={() => void handleSelectPreset(option.prefix)}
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
                  data-testid="update-proxy-custom"
                  onClick={handleSelectCustom}
                >
                  {t('update.proxyCustom')}
                </button>
              </div>
              <p className="setting-row-desc">{t('update.proxyDesc')}</p>
              {customMode ? (
                <>
                  <input
                    type="url"
                    className="input input--mono update-proxy-input"
                    data-testid="update-proxy-input"
                    aria-label={t('update.proxyLabel')}
                    aria-invalid={proxyInvalid || undefined}
                    placeholder={t('update.proxyPlaceholder')}
                    spellCheck={false}
                    autoComplete="off"
                    value={proxyDraft}
                    onChange={(event) => {
                      setProxyDraft(event.target.value);
                      if (proxyInvalid) setProxyInvalid(false);
                    }}
                    onBlur={() => void handleCommitCustomProxy()}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        void handleCommitCustomProxy();
                      }
                    }}
                  />
                  {proxyInvalid ? (
                    <p className="setting-hint setting-hint--warn" role="alert" data-testid="update-proxy-error">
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

      <div className="update-actions">
        <button
          type="button"
          className="btn btn--primary btn--lg update-check-btn"
          data-testid="check-updates-button"
          disabled={checking}
          aria-busy={checking || undefined}
          onClick={() => void handleCheck()}
        >
          {checking ? (
            <>
              <Spinner size={14} />
              <span>{t('update.checking')}</span>
            </>
          ) : (
            <>
              <IconRefresh size={15} />
              <span>{t('update.checkNow')}</span>
            </>
          )}
        </button>
      </div>
      <p className="setting-hint" data-testid="update-last-checked">
        {snapshot.lastCheckAt
          ? t('update.lastChecked', { time: formatBeijingTime(snapshot.lastCheckAt) })
          : t('update.neverChecked')}
      </p>

      {snapshot.phase === 'up-to-date' && release ? (
        <p className="update-result update-result--ok" role="status" data-testid="update-result-up-to-date">
          {t('update.upToDate', { version: release.version })}
        </p>
      ) : null}

      {snapshot.phase === 'error' ? (
        <div className="update-result update-result--error" role="alert" data-testid="update-result-error">
          <p className="update-error-title">{t('update.checkFailed')}</p>
          <p className="update-error-detail">{snapshot.error?.message ?? t('update.checkFailed')}</p>
          <div className="update-result-actions">
            <button
              type="button"
              className="btn btn--secondary"
              data-testid="update-retry-button"
              disabled={checking}
              onClick={() => void handleCheck()}
            >
              {t('common.retry')}
            </button>
          </div>
        </div>
      ) : null}

      {snapshot.phase === 'available' && release ? (
        <div className="update-card" data-testid="update-result-available">
          <div className="update-card-head">
            <span className="update-card-title">{t('update.available', { version: release.version })}</span>
            <span className="update-card-date mono">
              {t('update.publishedAt', { time: formatBeijingTime(release.publishedAt) })}
            </span>
          </div>
          {release.title ? <p className="update-card-sub">{release.title}</p> : null}
          <div className="update-notes" data-testid="update-notes">
            {release.notes && release.notes.trim() !== '' ? release.notes : t('update.notesEmpty')}
          </div>

          {installableAsset ? (
            <div className="update-action">
              {download.phase === 'idle' ? (
                <button
                  type="button"
                  className="btn btn--primary btn--lg update-action-btn"
                  data-testid="update-download-button"
                  onClick={() => void handleDownload()}
                >
                  {t('update.downloadAndInstall')}
                </button>
              ) : null}

              {download.phase === 'downloading' ? (
                <>
                  <div
                    className="update-progress"
                    role="progressbar"
                    aria-label={t('update.downloading')}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={percent}
                    data-testid="update-progress"
                  >
                    <div className="update-progress-bar" style={{ width: `${percent}%` }} />
                  </div>
                  <p className="setting-hint mono" data-testid="update-progress-text">
                    {t('update.downloadProgress', {
                      received: formatBytes(download.received),
                      total: formatBytes(download.total),
                      percent,
                    })}
                  </p>
                  {activeRouteLabel ? (
                    <p className="setting-hint mono" data-testid="update-download-route">
                      {t('update.downloadVia', { route: activeRouteLabel })}
                    </p>
                  ) : null}
                  <button
                    type="button"
                    className="btn btn--secondary"
                    data-testid="update-cancel-button"
                    onClick={() => void handleCancel()}
                  >
                    {t('update.cancelDownload')}
                  </button>
                </>
              ) : null}

              {download.phase === 'downloaded' ? (
                <>
                  <p className="setting-hint">{t('update.downloaded')}</p>
                  <button
                    type="button"
                    className="btn btn--primary btn--lg update-action-btn"
                    data-testid="update-install-button"
                    onClick={() => void handleInstall()}
                  >
                    {t('update.restartAndInstall')}
                  </button>
                </>
              ) : null}

              {download.phase === 'installing' ? (
                <p className="update-installing" role="status" data-testid="update-installing">
                  {t('update.installing')}
                </p>
              ) : null}
            </div>
          ) : (
            <div className="update-action">
              <button
                type="button"
                className="btn btn--secondary btn--lg update-action-btn"
                data-testid="update-open-release"
                onClick={handleOpenDownloadPage}
              >
                <span>{t('update.openDownloadPage')}</span>
                <IconExternal size={13} />
              </button>
              <p className="setting-hint">{fallbackHint}</p>
            </div>
          )}

          {notice ? (
            <p className="setting-hint setting-hint--warn" role="status" data-testid="update-notice">
              {notice}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
