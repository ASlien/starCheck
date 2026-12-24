import { EmptyOrbit } from '@/assets/brand';
import { IconRefresh } from '@/assets/icons';
import { Spinner } from '@/components/Spinner';

interface RetryProps {
  onSync: () => void;
  busy: boolean;
}

function RetryButton({ onSync, busy }: RetryProps) {
  return (
    <button
      type="button"
      className="btn btn--primary"
      onClick={onSync}
      disabled={busy}
      aria-busy={busy || undefined}
      data-testid="empty-sync-button"
    >
      {busy ? (
        <>
          <Spinner size={13} />
          <span>同步中…</span>
        </>
      ) : (
        <>
          <IconRefresh size={15} />
          <span>重新同步</span>
        </>
      )}
    </button>
  );
}

/** 首次同步进行中 / 尚未开始（无缓存且尚无成功同步记录） */
export function WaitingFirstSync() {
  return (
    <div className="empty-state" data-testid="state-waiting-sync" role="status" aria-live="polite">
      <div className="empty-graphic">
        <EmptyOrbit size={104} />
      </div>
      <h2 className="empty-title">正在等待首次同步</h2>
      <p className="empty-desc">正在读取你已 Star 的仓库与最新 Release，请稍候…</p>
    </div>
  );
}

/** 空 Star：成功同步后确实没有任何已 Star 仓库 */
export function EmptyStarState({ onSync, busy }: RetryProps) {
  return (
    <div className="empty-state" data-testid="state-empty-star">
      <div className="empty-graphic">
        <EmptyOrbit size={112} />
      </div>
      <h2 className="empty-title">还没有 Star 的仓库</h2>
      <p className="empty-desc">在 GitHub 上 Star 仓库后再回来同步，它们会出现在这里。</p>
      <div className="empty-actions">
        <RetryButton onSync={onSync} busy={busy} />
      </div>
    </div>
  );
}

/** 首次同步失败（无任何缓存） */
export function FirstSyncError({ message, onSync, busy }: RetryProps & { message: string }) {
  return (
    <div className="empty-state" data-testid="state-first-sync-error">
      <div className="empty-graphic">
        <EmptyOrbit size={112} />
      </div>
      <h2 className="empty-title">首次同步未完成</h2>
      <p className="empty-desc">{message}</p>
      <div className="empty-actions">
        <RetryButton onSync={onSync} busy={busy} />
      </div>
    </div>
  );
}

/** 首次同步被取消：未落盘任何数据 */
export function NotSyncedState({ onSync, busy }: RetryProps) {
  return (
    <div className="empty-state" data-testid="state-not-synced">
      <div className="empty-graphic">
        <EmptyOrbit size={112} />
      </div>
      <h2 className="empty-title">尚未完成同步</h2>
      <p className="empty-desc">你已 Star 的仓库还没有同步到本机，重新同步即可开始。</p>
      <div className="empty-actions">
        <RetryButton onSync={onSync} busy={busy} />
      </div>
    </div>
  );
}

/** 筛选无结果 */
export function EmptyFilterState({ onClear }: { onClear: () => void }) {
  return (
    <div className="empty-state" data-testid="state-empty-filter">
      <div className="empty-graphic">
        <EmptyOrbit size={104} />
      </div>
      <h2 className="empty-title">没有符合筛选条件的仓库</h2>
      <p className="empty-desc">试试调整搜索关键词、分类或变更类型。</p>
      <div className="empty-actions">
        <button type="button" className="btn btn--secondary" data-testid="clear-filters" onClick={onClear}>
          清除筛选
        </button>
      </div>
    </div>
  );
}
