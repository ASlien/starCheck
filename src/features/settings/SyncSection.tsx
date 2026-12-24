import type { ReactNode } from 'react';
import { useAuth, useRepoData, useSettings, useSync } from '@/hooks';
import { SYNC_INTERVAL_OPTIONS } from '@/lib/types';
import type { SyncIntervalMinutes } from '@/lib/types';
import { formatBeijingTime } from '@/lib/format';
import { IconChevronDown, IconRefresh } from '@/assets/icons';
import { Spinner } from '@/components/Spinner';
import { useUi } from '@/components/UiContext';
import { isFutureIso, rateLimitMessage } from '@/features/console/syncText';

const INTERVAL_LABELS: Record<SyncIntervalMinutes, string> = {
  15: '每 15 分钟',
  30: '每 30 分钟',
  60: '每 1 小时',
  180: '每 3 小时',
  360: '每 6 小时',
  720: '每 12 小时',
  1440: '每 24 小时',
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
    ui.showToast(
      next ? '已开启包含测试版，将在下次同步后生效' : '已关闭包含测试版，将在下次同步后生效',
      'info',
    );
  };

  const handleToggleAuto = async () => {
    const next = !s.autoSync;
    await settings.updateSettings({ autoSync: next });
    ui.showToast(next ? '已开启自动同步' : '已关闭自动同步', 'info');
  };

  const handleIntervalChange = async (raw: string) => {
    const minutes = Number(raw) as SyncIntervalMinutes;
    if (!SYNC_INTERVAL_OPTIONS.includes(minutes)) return;
    await settings.updateSettings({ syncIntervalMinutes: minutes });
    ui.showToast(`同步间隔已设为${INTERVAL_LABELS[minutes]}`, 'info');
  };

  const handleSyncNow = async () => {
    if (syncing) return;
    if (offline) {
      ui.showToast('当前处于离线状态，无法发起同步', 'error');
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
    nextAutoText = '已关闭';
  } else if (offline) {
    nextAutoText = '离线中，联网后重新安排';
  } else if (nextAutoSyncAt) {
    nextAutoText = `约 ${formatBeijingTime(nextAutoSyncAt)}（北京时间）`;
  } else {
    nextAutoText = '尚未安排';
  }

  return (
    <section className="settings-section" id="settings-section-sync" aria-labelledby="settings-sync-title">
      <h3 className="settings-section-title" id="settings-sync-title">
        同步
      </h3>

      <div className="setting-row">
        <div className="setting-row-main">
          <div className="setting-row-label">包含测试版</div>
          <div className="setting-row-desc">
            开启后「最新 Release」可能是预发布版本（测试版）；修改在下次同步后生效。
          </div>
        </div>
        <div className="setting-row-control">
          <SwitchButton
            checked={s.includePrerelease}
            label="包含测试版"
            testId="switch-include-prerelease"
            onToggle={() => void handleToggleInclude()}
          />
        </div>
      </div>

      <div className="setting-row">
        <div className="setting-row-main">
          <div className="setting-row-label">自动同步</div>
          <div className="setting-row-desc">按间隔在前台自动做增量同步；仅在已登录且在线时触发。</div>
        </div>
        <div className="setting-row-control">
          <SwitchButton
            checked={s.autoSync}
            label="自动同步"
            testId="switch-auto-sync"
            onToggle={() => void handleToggleAuto()}
          />
        </div>
      </div>

      <div className="setting-row">
        <div className="setting-row-main">
          <div className="setting-row-label">同步间隔</div>
          <div className="setting-row-desc">自动同步的触发间隔；手动「刷新同步」始终为全量同步。</div>
        </div>
        <div className="setting-row-control">
          <span className="select-wrap">
            <label htmlFor="settings-interval" className="sr-only">
              同步间隔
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
                  {INTERVAL_LABELS[minutes]}
                </option>
              ))}
            </select>
            <IconChevronDown size={14} className="select-chevron" />
          </span>
        </div>
      </div>

      <dl className="sync-info">
        <div className="sync-info-row">
          <dt>上次成功同步</dt>
          <dd className="mono">
            {lastSuccessAt ? `${formatBeijingTime(lastSuccessAt)}（北京时间）` : '尚未成功同步'}
          </dd>
        </div>
        <div className="sync-info-row">
          <dt>下次自动同步</dt>
          <dd>{nextAutoText}</dd>
        </div>
        <div className="sync-info-row">
          <dt>数据缓存</dt>
          <dd>
            {repoData.summary.total} 个仓库 · {cachedReleaseCount} 条 Release 记录
          </dd>
        </div>
        {rateLimited && sync.state.rateLimitedUntil ? (
          <div className="sync-info-row sync-info-row--warn">
            <dt>API 限流</dt>
            <dd>将于 {formatBeijingTime(sync.state.rateLimitedUntil)}（北京时间）后恢复</dd>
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
              同步中 {sync.state.completed}/{sync.state.total}
            </span>
          </>
        ) : (
          <>
            <IconRefresh size={15} />
            <span>立即全量同步</span>
          </>
        )}
      </button>
      {offline ? <p className="setting-hint">当前处于离线状态，无法发起同步。</p> : null}
    </section>
  );
}
