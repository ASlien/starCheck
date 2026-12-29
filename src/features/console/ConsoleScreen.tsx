import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import {
  dismissUpdateBanner,
  errorMessage,
  getUpdateSnapshot,
  subscribeUpdate,
  t,
  useAuth,
  useAutoSync,
  useRepoData,
  useSync,
} from '@/hooks';
import type { SyncResult } from '@/lib/types';
import { filterByMetric, filterRows, sortRows } from '@/lib/selectors';
import type { MetricFilterKey, RepoFilter, RepoSort } from '@/lib/selectors';
import { formatBeijingTime } from '@/lib/format';
import { Banner } from '@/components/Banner';
import type { BannerTone } from '@/components/Banner';
import { Spinner } from '@/components/Spinner';
import { useUi } from '@/components/UiContext';
import { useMediaQuery } from '@/components/useMediaQuery';
import { TopBar } from './TopBar';
import { MetricsBar } from './MetricsBar';
import { FilterBar } from './FilterBar';
import type { ChangeTypeFilter, SortKey } from './FilterBar';
import { RepoTable } from './RepoTable';
import { RepoCards } from './RepoCards';
import { CategoryEditor } from './CategoryEditor';
import { BaselineEditor } from './BaselineEditor';
import { setReleaseNotesSuppressed } from './ReleaseNotesHover';
import { EmptyFilterState, EmptyStarState, FirstSyncError, NotSyncedState, WaitingFirstSync } from './EmptyStates';
import { CardsSkeleton, TableSkeleton } from './ListSkeleton';
import { isFutureIso, isRateLimitCode, rateLimitMessage } from './syncText';

interface EditorState {
  kind: 'category' | 'baseline';
  repoId: number;
  anchor: HTMLElement;
}

interface BannerModel {
  key: string;
  tone: BannerTone;
  message: string;
  actions?: { label: string; onClick: () => void }[];
  onDismiss?: () => void;
  dismissLabel?: string;
  role?: 'alert' | 'status';
  testId?: string;
}

const SORT_MAP: Record<SortKey, RepoSort> = {
  updatedAt: { key: 'updatedAt', dir: 'desc' },
  starredAt: { key: 'starredAt', dir: 'desc' },
  name: { key: 'name', dir: 'asc' },
  stars: { key: 'stars', dir: 'desc' },
};

function metricLabel(key: MetricFilterKey): string {
  switch (key) {
    case 'all':
      return t('console.metricAll');
    case 'stable':
      return t('common.stable');
    case 'prerelease':
      return t('common.prerelease');
    case 'noRelease':
      return t('console.metricNoRelease');
    case 'attention':
      return t('console.metricAttention');
  }
}

/**
 * 主控制台（signed_in / offline_signed_in）：
 * 顶栏 → 横幅 → 概览指标条 → 同步进度 → 筛选工具条 → 仓库列表（≥1024 表格 / <1024 卡片）→ 编辑浮层。
 * useAutoSync() 在本分支顶层组件调用一次（INTERFACE §8.4 / §8.5）。
 */
export function ConsoleScreen() {
  useAutoSync();
  const auth = useAuth();
  const sync = useSync();
  const repoData = useRepoData();
  const ui = useUi();
  const { showToast } = ui;

  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const isSheetEditor = useMediaQuery('(max-width: 639px)');
  // v1.5：自动检查更新发现新版本时的可关闭横幅（同一版本被关闭后不再自动弹出）
  const updateInfo = useSyncExternalStore(subscribeUpdate, getUpdateSnapshot, getUpdateSnapshot);

  /* ---------------- 筛选 / 排序（会话内状态） ---------------- */
  const [queryInput, setQueryInput] = useState('');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string>('all');
  const [changeType, setChangeType] = useState<ChangeTypeFilter>('all');
  const [metricFilter, setMetricFilter] = useState<MetricFilterKey>('all');
  const [sortKey, setSortKey] = useState<SortKey>('updatedAt');

  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(queryInput), 150);
    return () => window.clearTimeout(timer);
  }, [queryInput]);

  const handleClearFilters = useCallback(() => {
    setQueryInput('');
    setQuery('');
    setCategory('all');
    setChangeType('all');
    setMetricFilter('all');
  }, []);

  // 统计项点击：按该口径筛选下方列表；再次点击同一项或点「已 Star」恢复全部
  const handleMetricSelect = useCallback((key: MetricFilterKey) => {
    setMetricFilter((prev) => (prev === key ? 'all' : key));
    setChangeType('all');
    setEditor(null);
  }, []);

  // 变更类型分段控件与统计项筛选互斥，避免两种口径叠加造成困惑
  const handleChangeTypeChange = useCallback((value: ChangeTypeFilter) => {
    setChangeType(value);
    setMetricFilter('all');
    setEditor(null);
  }, []);

  const filteredRows = useMemo(() => {
    const filter: RepoFilter = {
      query,
      category,
      changeType: changeType === 'all' ? 'all' : changeType,
    };
    return filterByMetric(
      sortRows(filterRows(repoData.rows, filter), SORT_MAP[sortKey]),
      metricFilter,
    );
  }, [repoData.rows, query, category, changeType, metricFilter, sortKey]);

  /* ---------------- 编辑浮层（分类 / 基线） ---------------- */
  const [editor, setEditor] = useState<EditorState | null>(null);
  const editingRow = editor ? (repoData.rows.find((row) => row.repoId === editor.repoId) ?? null) : null;

  useEffect(() => {
    if (editor && !editingRow) setEditor(null);
  }, [editor, editingRow]);

  useEffect(() => {
    // 桌面 ↔ 移动切换时布局重排，关闭已锚定的浮层
    setEditor(null);
  }, [isDesktop]);

  const handleCloseEditor = useCallback(() => setEditor(null), []);

  // 打开基线编辑弹层时立即关闭所有版本号悬停更新记录，并在弹层关闭前不再弹出
  useEffect(() => {
    setReleaseNotesSuppressed(editor?.kind === 'baseline');
    return () => setReleaseNotesSuppressed(false);
  }, [editor?.kind]);

  const handleEditCategory = useCallback((repoId: number, anchor: HTMLElement) => {
    setEditor((prev) =>
      prev && prev.kind === 'category' && prev.repoId === repoId
        ? null
        : { kind: 'category', repoId, anchor },
    );
  }, []);

  const handleEditBaseline = useCallback((repoId: number, anchor: HTMLElement) => {
    setEditor((prev) =>
      prev && prev.kind === 'baseline' && prev.repoId === repoId
        ? null
        : { kind: 'baseline', repoId, anchor },
    );
  }, []);

  /* ---------------- 同步动作 ---------------- */
  const handleRefresh = useCallback(() => {
    void sync.syncNow('full');
  }, [sync]);

  /* ---------------- 同步结果 Toast（新结果对象触发一次） ---------------- */
  const lastToastResultRef = useRef<SyncResult | null | undefined>(undefined);
  useEffect(() => {
    const result = sync.state.result;
    if (lastToastResultRef.current === undefined) {
      lastToastResultRef.current = result;
      return;
    }
    if (!result || result === lastToastResultRef.current) return;
    lastToastResultRef.current = result;

    if (result.phase === 'success') {
      showToast(
        t('console.syncCompleteToast', {
          totalStarred: result.totalStarred,
          added: result.added,
          removed: result.removed,
          succeeded: result.succeeded,
        }),
        'success',
      );
    } else if (result.phase === 'partial') {
      if (result.failed > 0) {
        showToast(t('console.partialToast', { failed: result.failed }), 'info');
      } else {
        showToast(t('console.rateLimitStoppedToast'), 'error');
      }
    } else if (result.phase === 'cancelled') {
      showToast(t('console.cancelledToast'), 'info');
    } else if (result.phase === 'error') {
      const code = result.error?.code ?? null;
      if (code !== 'UNAUTHORIZED' && code !== 'CANCELLED') {
        showToast(errorMessage(result.error) || t('console.syncFailedFallback'), 'error');
      }
    }
  }, [sync.state.result, showToast]);

  /* ---------------- 派生状态 ---------------- */
  const offline = auth.status === 'offline_signed_in';
  const syncing = sync.state.phase === 'syncing';
  const rateLimited = isFutureIso(sync.state.rateLimitedUntil);
  const lastSuccessAt = sync.state.lastSuccessAt;
  const hasSyncedOnce =
    lastSuccessAt !== null || sync.state.phase === 'success' || sync.state.phase === 'partial';
  const rows = repoData.rows;

  const total = sync.state.total;
  const completed = sync.state.completed;
  const progressPct = total > 0 ? Math.min(100, Math.round((completed / total) * 100)) : null;

  /* ---------------- 横幅 ---------------- */
  const banners: BannerModel[] = [];
  if (offline) {
    const lastText = lastSuccessAt
      ? t('console.offlineBannerLast', { time: formatBeijingTime(lastSuccessAt) })
      : '';
    banners.push({
      key: 'offline',
      tone: 'info',
      role: 'status',
      testId: 'banner-offline',
      message: t('console.offlineBanner', { lastText }),
    });
  }

  if (!offline && !syncing) {
    const err = sync.state.error ?? sync.state.result?.error ?? null;
    const errCode = err?.code ?? null;
    const partial = sync.state.phase === 'partial';
    const failedCount = sync.state.result?.failed ?? sync.state.failed;

    if (errCode && errCode !== 'CANCELLED' && errCode !== 'UNAUTHORIZED') {
      if (isRateLimitCode(errCode)) {
        banners.push({
          key: 'rate-limit',
          tone: 'warn',
          testId: 'banner-rate-limit',
          message: rateLimitMessage(errCode, err?.retryAfterAt ?? sync.state.rateLimitedUntil, partial),
          actions: [{ label: t('common.retry'), onClick: handleRefresh }],
        });
      } else if (partial) {
        banners.push({
          key: 'partial',
          tone: 'warn',
          testId: 'banner-partial',
          message: t('console.partialToast', { failed: failedCount }),
          actions: [{ label: t('common.retry'), onClick: handleRefresh }],
        });
      } else {
        banners.push({
          key: 'sync-error',
          tone: 'danger',
          testId: 'banner-sync-error',
          message: errorMessage(err) || t('console.syncFailedFallback'),
          actions: [{ label: t('common.retry'), onClick: handleRefresh }],
        });
      }
    } else if (partial) {
      banners.push({
        key: 'partial',
        tone: 'warn',
        testId: 'banner-partial',
        message: t('console.partialToast', { failed: failedCount }),
        actions: [{ label: t('common.retry'), onClick: handleRefresh }],
      });
    } else if (rateLimited && sync.state.rateLimitedUntil) {
      banners.push({
        key: 'rate-limit',
        tone: 'warn',
        testId: 'banner-rate-limit',
        message: rateLimitMessage('RATE_LIMITED', sync.state.rateLimitedUntil, false),
        actions: [{ label: t('common.retry'), onClick: handleRefresh }],
      });
    }
  }

  if (updateInfo.phase === 'available' && updateInfo.release && updateInfo.dismissedVersion !== updateInfo.release.version) {
    banners.push({
      key: 'update-available',
      tone: 'info',
      role: 'status',
      testId: 'banner-update-available',
      message: t('update.bannerMessage', { version: updateInfo.release.version }),
      actions: [{ label: t('update.bannerView'), onClick: () => ui.openSettings('update') }],
      onDismiss: dismissUpdateBanner,
      dismissLabel: t('update.bannerDismiss'),
    });
  }

  if (repoData.dataError) {
    banners.push({
      key: 'data-error',
      tone: 'danger',
      testId: 'banner-data-error',
      message: t('console.dataErrorBanner', { message: errorMessage(repoData.dataError) }),
      onDismiss: repoData.clearDataError,
      dismissLabel: t('console.dismissDataError'),
    });
  }

  /* ---------------- 列表区（骨架 / 空态 / 筛选无结果 / 表格 / 卡片） ---------------- */
  let listContent: ReactNode;
  if (!repoData.ready) {
    listContent = isDesktop ? <TableSkeleton /> : <CardsSkeleton />;
  } else if (rows.length === 0) {
    if (hasSyncedOnce) {
      listContent = <EmptyStarState onSync={handleRefresh} busy={syncing} />;
    } else if (sync.state.phase === 'error') {
      const message =
        errorMessage(sync.state.error) ||
        errorMessage(sync.state.result?.error) ||
        t('console.firstSyncFailedFallback');
      listContent = <FirstSyncError message={message} onSync={handleRefresh} busy={syncing} />;
    } else if (sync.state.phase === 'cancelled') {
      listContent = <NotSyncedState onSync={handleRefresh} busy={syncing} />;
    } else if (sync.state.phase === 'syncing' || sync.state.phase === 'idle') {
      listContent = <WaitingFirstSync />;
    } else {
      listContent = <NotSyncedState onSync={handleRefresh} busy={syncing} />;
    }
  } else if (filteredRows.length === 0) {
    listContent = <EmptyFilterState onClear={handleClearFilters} />;
  } else if (isDesktop) {
    listContent = (
      <RepoTable
        rows={filteredRows}
        updatingIds={repoData.metaUpdatingRepoIds}
        onEditCategory={handleEditCategory}
        onEditBaseline={handleEditBaseline}
      />
    );
  } else {
    listContent = (
      <RepoCards
        rows={filteredRows}
        updatingIds={repoData.metaUpdatingRepoIds}
        onEditCategory={handleEditCategory}
        onEditBaseline={handleEditBaseline}
      />
    );
  }

  return (
    <div className="console-screen" data-testid="console-page">
      <TopBar />

      <main className="console-main">
        <div className="shell-container">
          {syncing ? (
            <div className="mobile-sync-row" role="status" aria-live="polite">
              <Spinner size={12} />
              <span className="mobile-sync-text">
                {t('common.syncingProgress', { completed, total })}
                {sync.state.currentRepo ? ` · ${sync.state.currentRepo}` : ''}
              </span>
              <button type="button" className="btn-banner" onClick={sync.cancelSync}>
                {t('console.syncCancel')}
              </button>
            </div>
          ) : null}

          {banners.length > 0 ? (
            <div className="banner-stack" data-testid="banner-stack">
              {banners.map((banner) => (
                <Banner
                  key={banner.key}
                  tone={banner.tone}
                  message={banner.message}
                  actions={banner.actions}
                  onDismiss={banner.onDismiss}
                  dismissLabel={banner.dismissLabel}
                  role={banner.role}
                  testId={banner.testId}
                />
              ))}
            </div>
          ) : null}

          <MetricsBar active={metricFilter} onSelect={handleMetricSelect} />

          {syncing ? (
            <div
              className="sync-progress"
              role="progressbar"
              aria-label={t('console.syncProgressAria')}
              aria-valuemin={0}
              aria-valuemax={total > 0 ? total : undefined}
              aria-valuenow={total > 0 ? completed : undefined}
              aria-valuetext={
                total > 0 ? t('console.syncProgressText', { completed, total }) : t('console.syncPreparing')
              }
            >
              <div
                className={`sync-progress-bar${progressPct === null ? ' is-indeterminate' : ''}`}
                style={progressPct === null ? undefined : { width: `${progressPct}%` }}
              />
            </div>
          ) : null}

          <FilterBar
            query={queryInput}
            onQueryChange={setQueryInput}
            category={category}
            onCategoryChange={setCategory}
            changeType={changeType}
            onChangeTypeChange={handleChangeTypeChange}
            sortKey={sortKey}
            onSortKeyChange={setSortKey}
          />

          {metricFilter !== 'all' ? (
            <div className="metric-filter-hint" data-testid="metric-filter-hint" role="status">
              <span>
                {t('console.metricFilterHint', {
                  label: metricLabel(metricFilter),
                  count: filteredRows.length,
                })}
              </span>
              <button
                type="button"
                data-testid="metric-filter-clear"
                onClick={() => setMetricFilter('all')}
              >
                {t('console.restoreAll')}
              </button>
            </div>
          ) : null}

          {listContent}
        </div>
      </main>

      {editor && editingRow && editor.kind === 'category' ? (
        <CategoryEditor
          row={editingRow}
          anchorEl={editor.anchor}
          sheet={isSheetEditor}
          onClose={handleCloseEditor}
        />
      ) : null}
      {editor && editingRow && editor.kind === 'baseline' ? (
        <BaselineEditor
          row={editingRow}
          anchorEl={editor.anchor}
          sheet={isSheetEditor}
          onClose={handleCloseEditor}
        />
      ) : null}
    </div>
  );
}
