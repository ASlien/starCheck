import { useEffect, useMemo, useRef, useState } from 'react';
import { useRepoData } from '@/hooks';
import { FloatingPanel } from '@/components/FloatingPanel';
import { Spinner } from '@/components/Spinner';
import { useUi } from '@/components/UiContext';
import { IconRotateCcw } from '@/assets/icons';
import { formatBeijingTime } from '@/lib/format';
import type { ReleaseSnapshot } from '@/lib/types';
import type { EditorProps } from './CategoryEditor';

/** 按版本号 / 标题 / 北京时间过滤已发布版本列表（仅用于检索，不作为基线输入值）。 */
export function filterReleaseOptions(list: ReleaseSnapshot[], query: string): ReleaseSnapshot[] {
  const q = query.trim().toLowerCase();
  if (q === '') return list;
  return list.filter((s) =>
    [s.tagName, s.title ?? '', formatBeijingTime(s.publishedAt)].some((field) =>
      field.toLowerCase().includes(q),
    ),
  );
}

/**
 * 基线编辑器：不允许手动输入版本号，只能从该仓库「已经发布的所有版本」中检索并选择。
 * 打开时按需抓取全量已发布版本（排除 draft），并缓存到 releases.history 供列表悬浮更新记录使用。
 */
export function BaselineEditor({ row, anchorEl, sheet, onClose }: EditorProps) {
  const repoData = useRepoData();
  const ui = useUi();
  const searchRef = useRef<HTMLInputElement | null>(null);
  const [releases, setReleases] = useState<ReleaseSnapshot[]>(() => (row.latestRelease ? [row.latestRelease] : []));
  const [selectedTag, setSelectedTag] = useState<string | null>(row.baselineVersion);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pending, setPending] = useState<'save' | 'reset' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const rowBusy = repoData.metaUpdatingRepoIds.includes(row.repoId);
  const busy = pending !== null || rowBusy;
  const options = useMemo(() => filterReleaseOptions(releases, query), [releases, query]);
  const selected = releases.find((s) => s.tagName === selectedTag) ?? null;
  const latestTag = row.latestRelease?.tagName ?? releases[0]?.tagName ?? null;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    void repoData.loadRepoReleases(row.repoId).then((res) => {
      if (cancelled) return;
      setLoading(false);
      if (res.ok) setReleases(res.data);
      else setLoadError('获取已发布版本失败，请检查网络后重试');
    });
    return () => {
      cancelled = true;
    };
  }, [repoData.loadRepoReleases, row.repoId, reloadKey]);

  useEffect(() => {
    const el = searchRef.current;
    if (!el) return;
    el.focus({ preventScroll: true });
  }, []);

  const handleSave = async () => {
    if (busy || loading || !selected) return;
    setError(null);
    setPending('save');
    try {
      const ok = await repoData.setBaseline(row.repoId, selected.tagName, selected.body ?? null);
      if (ok) {
        ui.showToast(`基线版本已保存为 ${selected.tagName}`, 'success');
        onClose();
      } else {
        setError('保存失败，请重试');
      }
    } finally {
      setPending(null);
    }
  };

  const handleReset = async () => {
    if (busy) return;
    setError(null);
    setPending('reset');
    try {
      const ok = await repoData.resetBaseline(row.repoId);
      if (ok) {
        ui.showToast('基线已重置为最新版本', 'success');
        onClose();
      } else {
        setError('保存失败，请重试');
      }
    } finally {
      setPending(null);
    }
  };

  return (
    <FloatingPanel
      anchorEl={anchorEl}
      sheet={sheet}
      width={340}
      title="修改基线版本"
      testId={sheet ? 'baseline-sheet' : 'baseline-popover'}
      busy={busy}
      initialFocusRef={searchRef}
      onClose={onClose}
    >
      <div className="baseline-form">
        <div className="editor-head">
          <span className="editor-title">选择已发布版本</span>
          {latestTag ? (
            <span className="editor-note mono" title={`最新 Release：${latestTag}`}>
              最新 {latestTag}
            </span>
          ) : (
            <span className="editor-note">暂无 Release</span>
          )}
        </div>
        <p className="editor-desc">检索并选择该仓库已发布的版本作为基线，不支持手动输入。</p>

        <div className="baseline-search-wrap">
          <input
            ref={searchRef}
            id="baseline-search"
            type="search"
            className="input baseline-search"
            data-testid="baseline-search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="检索版本号、标题或日期…"
            autoComplete="off"
            spellCheck={false}
            disabled={busy}
            aria-label="检索已发布版本"
          />
        </div>

        {loading ? (
          <div className="baseline-status" role="status">
            <Spinner size={13} />
            <span>正在获取已发布版本…</span>
          </div>
        ) : null}
        {loadError ? (
          <div className="baseline-status is-error" role="alert" data-testid="baseline-load-error">
            <span>{loadError}</span>
            <button type="button" className="link-btn" onClick={() => setReloadKey((k) => k + 1)}>
              重试
            </button>
          </div>
        ) : null}

        <ul className="baseline-version-list" data-testid="baseline-version-list" aria-label="已发布版本">
          {options.map((item) => {
            const isSelected = item.tagName === selectedTag;
            const isCurrent = item.tagName === row.baselineVersion;
            const isLatest = item.tagName === latestTag;
            return (
              <li key={item.releaseId}>
                <button
                  type="button"
                  className={`baseline-option${isSelected ? ' is-selected' : ''}`}
                  data-testid="baseline-option"
                  data-tag={item.tagName}
                  aria-pressed={isSelected}
                  disabled={busy}
                  onClick={() => {
                    setSelectedTag(item.tagName);
                    setError(null);
                  }}
                >
                  <span className="baseline-option-top">
                    <span className="baseline-option-tag mono">{item.tagName}</span>
                    <span className="baseline-option-flags">
                      {isCurrent ? <span className="baseline-flag">当前</span> : null}
                      {isLatest ? <span className="baseline-flag is-latest">最新</span> : null}
                      {item.prerelease ? <span className="baseline-flag is-pre">测试</span> : null}
                    </span>
                  </span>
                  {item.title ? <span className="baseline-option-title">{item.title}</span> : null}
                  <span className="baseline-option-date">北京时间 {formatBeijingTime(item.publishedAt)}</span>
                </button>
              </li>
            );
          })}
        </ul>

        {!loading && options.length === 0 ? (
          <p className="baseline-empty">没有匹配的已发布版本</p>
        ) : null}
        {error ? (
          <p className="field-error" role="alert" data-testid="baseline-save-error">
            {error}
          </p>
        ) : null}

        <div className="editor-actions">
          <button
            type="button"
            className="btn btn--text editor-reset"
            data-testid="baseline-reset"
            disabled={busy}
            onClick={() => void handleReset()}
          >
            {pending === 'reset' ? (
              <>
                <Spinner size={12} />
                <span>重置中…</span>
              </>
            ) : (
              <>
                <IconRotateCcw size={13} />
                <span>重置为最新</span>
              </>
            )}
          </button>
          <div className="editor-actions-right">
            <button type="button" className="btn btn--secondary" disabled={busy} onClick={onClose}>
              取消
            </button>
            <button
              type="button"
              className="btn btn--primary"
              data-testid="baseline-save"
              disabled={busy || loading || !selected}
              aria-busy={pending === 'save' || undefined}
              onClick={() => void handleSave()}
            >
              {pending === 'save' ? (
                <>
                  <Spinner size={12} />
                  <span>保存中…</span>
                </>
              ) : (
                '保存'
              )}
            </button>
          </div>
        </div>
      </div>
    </FloatingPanel>
  );
}
