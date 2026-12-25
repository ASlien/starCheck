import { useState } from 'react';
import { t, useRepoData } from '@/hooks';
import { CATEGORY_NAMES } from '@/lib/classify';
import { categoryLabel } from '@/lib/format';
import type { RepoRow } from '@/lib/types';
import { FloatingPanel } from '@/components/FloatingPanel';
import { Spinner } from '@/components/Spinner';
import { useUi } from '@/components/UiContext';
import { IconCheck, IconRefresh } from '@/assets/icons';

export interface EditorProps {
  row: RepoRow;
  anchorEl: HTMLElement | null;
  /** true = 移动端底部弹层；false = 桌面 Popover */
  sheet: boolean;
  onClose: () => void;
}

const AUTO_PENDING = '__auto__';

/**
 * 分类编辑器（PRD §5.7）：
 * 9 个预置分类（当前项 ✓ + accent-soft）+ 分隔线 +「恢复自动分类（{autoCategory}）」。
 * 选择即生效并关闭；保存失败在浮层内红字提示并保留现场。
 */
export function CategoryEditor({ row, anchorEl, sheet, onClose }: EditorProps) {
  const repoData = useRepoData();
  const ui = useUi();
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const rowBusy = repoData.metaUpdatingRepoIds.includes(row.repoId);
  const busy = pending !== null || rowBusy;
  const autoMode = row.categorySource === 'auto';
  const autoLabel = categoryLabel(row.autoCategory);

  const handleSelect = async (category: string) => {
    if (busy) return;
    if (!autoMode && row.category === category) {
      onClose();
      return;
    }
    setError(null);
    setPending(category);
    try {
      const ok = await repoData.setCategory(row.repoId, category);
      if (ok) {
        ui.showToast(t('console.categoryUpdatedToast', { category: categoryLabel(category) }), 'success');
        onClose();
      } else {
        setError(t('console.saveFailed'));
      }
    } finally {
      setPending(null);
    }
  };

  const handleResetAuto = async () => {
    if (busy) return;
    setError(null);
    setPending(AUTO_PENDING);
    try {
      const ok = await repoData.resetCategory(row.repoId);
      if (ok) {
        ui.showToast(t('console.autoCategoryRestoredToast', { category: autoLabel }), 'success');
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
      title={t('console.editCategoryTitle')}
      testId={sheet ? 'category-sheet' : 'category-popover'}
      busy={busy}
      onClose={onClose}
    >
      <div className="editor-head">
        <span className="editor-title">{t('console.editCategory')}</span>
        <span className="editor-note">
          {autoMode ? t('console.editCategoryAuto', { category: autoLabel }) : t('console.editCategoryManual')}
        </span>
      </div>

      <div className="cat-list" role="menu" aria-label={t('console.selectCategory')}>
        {CATEGORY_NAMES.map((name) => {
          const selected = row.category === name;
          const itemPending = pending === name;
          return (
            <button
              key={name}
              type="button"
              className="cat-item"
              role="menuitemradio"
              aria-checked={selected}
              disabled={busy}
              onClick={() => void handleSelect(name)}
            >
              <span className="cat-item-dot" aria-hidden="true" />
              <span className="cat-item-label">{categoryLabel(name)}</span>
              {itemPending ? (
                <Spinner size={12} />
              ) : selected ? (
                <IconCheck size={14} className="cat-item-check" />
              ) : null}
            </button>
          );
        })}
      </div>

      <div className="editor-divider" role="separator" />

      <button
        type="button"
        className="cat-item cat-item--auto"
        role="menuitem"
        disabled={busy}
        onClick={() => void handleResetAuto()}
      >
        {pending === AUTO_PENDING ? <Spinner size={14} /> : <IconRefresh size={14} />}
        <span className="cat-item-label">
          {t('console.resetAutoCategory')}
          <span className="cat-item-sub">{t('console.autoCategorySuffix', { category: autoLabel })}</span>
        </span>
      </button>

      {error ? (
        <p className="field-error" role="alert" data-testid="category-error">
          {error}
        </p>
      ) : null}
    </FloatingPanel>
  );
}
