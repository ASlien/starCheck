import { useAuth, useSync } from '@/hooks';
import { OrbitMark } from '@/assets/brand';
import { IconGear, IconRefresh } from '@/assets/icons';
import { Avatar } from '@/components/Avatar';
import { Spinner } from '@/components/Spinner';
import { useUi } from '@/components/UiContext';
import { displayName, formatLastSyncLabel, truncate } from '@/lib/format';
import { isFutureIso } from './syncText';

type PillTone = 'muted' | 'ok' | 'accent' | 'warn' | 'danger' | 'info';

/**
 * 粘性顶栏（PRD §9.5）：
 * 左：轨道星徽 + starCheck 字标 + 中文名「观星台」副标（<1280 隐藏）
 * 右（桌面）：同步状态胶囊（仅展示）+ 主按钮「刷新同步」（同步中显示 n/N + 取消）+ 设置 + 分隔线 + 用户区
 * 右（移动 <640）：刷新图标按钮 + 设置图标按钮 + 头像按钮（44px 触控）
 */
export function TopBar() {
  const auth = useAuth();
  const sync = useSync();
  const ui = useUi();

  const profile = auth.profile;
  const login = profile?.login ?? auth.session?.login ?? '';
  const name = profile ? displayName(profile) : login;

  const offline = auth.status === 'offline_signed_in';
  const syncing = sync.state.phase === 'syncing';
  const rateLimited = isFutureIso(sync.state.rateLimitedUntil);
  const lastSuccessAt = sync.state.lastSuccessAt;

  let pillTone: PillTone = 'muted';
  let pillText = formatLastSyncLabel(lastSuccessAt);
  if (offline) {
    pillTone = 'info';
    pillText = '离线 · 显示缓存';
  } else if (syncing) {
    pillTone = 'accent';
    pillText = `同步中 ${sync.state.completed}/${sync.state.total}`;
  } else if (rateLimited) {
    pillTone = 'warn';
    pillText = '限流中 · 稍后重试';
  } else if (sync.state.phase === 'error') {
    pillTone = 'danger';
    pillText = '同步有误';
  } else if (sync.state.phase === 'partial') {
    pillTone = 'warn';
    pillText = '部分完成';
  } else if (lastSuccessAt) {
    pillTone = 'ok';
    pillText = formatLastSyncLabel(lastSuccessAt);
  }

  const refreshLabel = syncing ? `同步中 ${sync.state.completed}/${sync.state.total}` : '刷新同步';
  const refreshTitle = offline
    ? '当前离线，恢复联网后才能同步'
    : syncing
      ? '同步进行中，可在右侧取消'
      : rateLimited
        ? 'GitHub API 限流中，点击会提示恢复时间'
        : '重新拉取全部仓库的最新 Release（全量同步）';

  return (
    <header className="topbar" data-testid="topbar">
      <div className="topbar-inner shell-container">
        <div className="topbar-brand">
          <OrbitMark size={20} className="topbar-brand-mark" />
          <span className="topbar-wordmark">starCheck</span>
          <span className="topbar-sub">观星台</span>
        </div>

        <div className="topbar-actions">
          <span
            className={`topbar-sync-pill topbar-pill-wrap topbar-sync-pill--${pillTone}`}
            aria-live="polite"
            data-testid="sync-status-pill"
          >
            <span className="pill-dot" aria-hidden="true" />
            <span className="pill-text">{pillText}</span>
          </span>

          <button
            type="button"
            className="btn btn--primary topbar-sync-btn"
            data-testid="sync-button"
            disabled={offline}
            aria-busy={syncing || undefined}
            aria-label={refreshLabel}
            title={refreshTitle}
            onClick={() => void sync.syncNow('full')}
          >
            {syncing ? <Spinner size={14} /> : <IconRefresh size={15} />}
            <span className="topbar-sync-label">{refreshLabel}</span>
          </button>

          {syncing ? (
            <button
              type="button"
              className="btn btn--text topbar-cancel"
              data-testid="cancel-sync-button"
              onClick={sync.cancelSync}
            >
              取消
            </button>
          ) : null}

          <button
            type="button"
            className="icon-btn topbar-settings-btn"
            data-testid="settings-button"
            aria-label="打开设置"
            onClick={() => ui.openSettings()}
          >
            <IconGear size={18} />
          </button>

          <span className="topbar-divider" aria-hidden="true" />

          <button
            type="button"
            className="user-btn"
            data-testid="user-menu"
            aria-label={`打开设置面板（当前账号 ${name}）`}
            onClick={() => ui.openSettings('account')}
          >
            <Avatar src={profile?.avatarUrl} login={login} size={28} />
            <span className="user-meta">
              <span className="user-name" title={name}>
                {truncate(name, 12)}
              </span>
              <span className="user-login" title={`@${login}`}>
                @{login}
              </span>
            </span>
          </button>

          <button
            type="button"
            className="mobile-avatar-btn"
            data-testid="user-avatar-button"
            aria-label={`打开设置面板（当前账号 ${name}）`}
            onClick={() => ui.openSettings('account')}
          >
            <Avatar src={profile?.avatarUrl} login={login} size={32} />
          </button>
        </div>
      </div>
    </header>
  );
}
