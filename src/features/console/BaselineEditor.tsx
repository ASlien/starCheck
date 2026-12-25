import { useEffect, useMemo, useRef, useState } from 'react';
import { t, useRepoData } from '@/hooks';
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
      else setLoadError(t('console.loadReleasesError'));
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
        ui.showToast(t('console.baselineSavedToast', { tag: selected.tagName }), 'success');
        onClose();
      } else {
        setError(t('console.saveFailed'));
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
        ui.showToast(t('console.baselineResetToast'), 'success');
        onClose();
      } else {
        setError(t('console.saveFailed'));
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
      title={t('console.editBaseline')}
      testId={sheet ? 'baseline-sheet' : 'baseline-popover'}
      busy={busy}
      initialFocusRef={searchRef}
      onClose={onClose}
    >
      <div className="baseline-form">
        <div className="editor-head">
          <span className="editor-title">{t('console.selectPublishedVersion')}</span>
          {latestTag ? (
            <span className="editor-note mono" title={t('console.latestReleaseTag', { tag: latestTag })}>
              {t('common.latest')} {latestTag}
            </span>
          ) : (
            <span className="editor-note">{t('common.noRelease')}</span>
          )}
        </div>
        <p className="editor-desc">{t('console.baselineDesc')}</p>

        <div className="baseline-search-wrap">
          <input
            ref={searchRef}
            id="baseline-search"
            type="search"
            className="input baseline-search"
            data-testid="baseline-search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('console.baselineSearchPlaceholder')}
            autoComplete="off"
            spellCheck={false}
            disabled={busy}
            aria-label={t('console.baselineSearchAria')}
          />
        </div>

        {loading ? (
          <div className="baseline-status" role="status">
            <Spinner size={13} />
            <span>{t('console.loadingReleases')}</span>
          </div>
        ) : null}
        {loadError ? (
          <div className="baseline-status is-error" role="alert" data-testid="baseline-load-error">
            <span>{loadError}</span>
            <button type="button" className="link-btn" onClick={() => setReloadKey((k) => k + 1)}>
              {t('common.retry')}
            </button>
          </div>
        ) : null}

        <ul className="baseline-version-list" data-testid="baseline-version-list" aria-label={t('console.publishedVersionsAria')}>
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
                      {isCurrent ? <span className="baseline-flag">{t('common.current')}</span> : null}
                      {isLatest ? <span className="baseline-flag is-latest">{t('common.latest')}</span> : null}
                      {item.prerelease ? <span className="baseline-flag is-pre">{t('common.pre')}</span> : null}
                    </span>
                  </span>
                  {item.title ? <span className="baseline-option-title">{item.title}</span> : null}
                  <span className="baseline-option-date">
                    {t('common.beijingTime')} {formatBeijingTime(item.publishedAt)}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>

        {!loading && options.length === 0 ? (
          <p className="baseline-empty">{t('console.noMatchingVersions')}</p>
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
                <span>{t('console.resetting')}</span>
              </>
            ) : (
              <>
                <IconRotateCcw size={13} />
                <span>{t('console.resetToLatest')}</span>
              </>
            )}
          </button>
          <div className="editor-actions-right">
            <button type="button" className="btn btn--secondary" disabled={busy} onClick={onClose}>
              {t('common.cancel')}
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
                  <span>{t('common.saving')}</span>
                </>
              ) : (
                t('common.save')
              )}
            </button>
          </div>
        </div>
      </div>
    </FloatingPanel>
  );
}
