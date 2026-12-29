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
} from '@/hooks';
import type { StarcheckUpdateCapability } from '@/lib/global';
import { APP_VERSION, formatBeijingTime } from '@/lib/format';
import { formatBytes, resolveDownloadUrl } from '@/lib/update';
import { IconExternal, IconRefresh } from '@/assets/icons';
import { Spinner } from '@/components/Spinner';
import { useUi } from '@/components/UiContext';

type DownloadPhase = 'idle' | 'downloading' | 'downloaded' | 'installing';

interface DownloadState {
  phase: DownloadPhase;
  received: number;
  total: number;
}

const IDLE_DOWNLOAD: DownloadState = { phase: 'idle', received: 0, total: 0 };

/**
 * 设置面板 · 更新（v1.5 增量；所有平台都显示）。
 * - 当前版本 / 自动检查更新开关 / 立即检查更新；
 * - 检查结果：已是最新 / 发现新版本（标题、发布时间、notes 摘要）/ 检查失败（可读错误 + 重试）；
 * - 主操作：Electron Windows 安装版 → 下载并安装（进度 + 取消）→ 重启并安装；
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
  const updaterAvailable = capabilities?.updater === true;
  const checking = checkBusy || snapshot.phase === 'checking';
  const release = snapshot.release;
  const asset = snapshot.asset;
  const canAutoUpdate = capability?.canAutoUpdate === true;
  // 主进程 update-download 要求 size 为有限正数：资产缺 size（解析为 0）时无法应用内下载 → 降级「前往下载页」
  const installableAsset = canAutoUpdate && asset !== null && asset.size > 0 ? asset : null;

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
        }));
      } else if (progress.phase === 'downloaded') {
        setDownload((prev) => ({
          phase: 'downloaded',
          received: progress.received > 0 ? progress.received : prev.received,
          total: progress.total > 0 ? progress.total : prev.total,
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
    setDownload({ phase: 'downloading', received: 0, total: installableAsset.size });
    const res = await downloadUpdate({ url: installableAsset.url, fileName: installableAsset.name, size: installableAsset.size });
    if (!res.ok) {
      setDownload(IDLE_DOWNLOAD);
      setNotice(res.error.message || t('update.downloadFailed'));
      return;
    }
    setDownload((prev) => ({
      phase: 'downloaded',
      received: res.data.bytes > 0 ? res.data.bytes : prev.received,
      total: prev.total > 0 ? prev.total : res.data.bytes,
    }));
  }, [release, installableAsset]);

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
