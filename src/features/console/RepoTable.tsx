import { t } from '@/hooks';
import { Spinner } from '@/components/Spinner';
import { useUi } from '@/components/UiContext';
import { IconPencil } from '@/assets/icons';
import { categoryLabel } from '@/lib/format';
import type { RepoRow } from '@/lib/types';
import {
  baselineStatusLabel,
  BaselineStatusLine,
  BaselineValue,
  CategoryChip,
  ChangeBadge,
  ReleaseCellValue,
  ReleaseLinkButton,
  RepoMetaLine,
  UpdatedText,
} from './RepoBits';

export interface RepoListProps {
  rows: RepoRow[];
  updatingIds: number[];
  onEditCategory: (repoId: number, anchor: HTMLElement) => void;
  onEditBaseline: (repoId: number, anchor: HTMLElement) => void;
}

/**
 * 桌面主列表（≥1024）：语义 table，7 列固定顺序：
 * 仓库名称 → 分类 → 基线版本 → 最新 Release → 更新时间（北京时间）→ 变更类型 → Release 链接。
 * 分类与基线版本整格为可点按钮（hover 虚线 + 铅笔），键盘 Enter/Space 可触发。
 */
export function RepoTable({ rows, updatingIds, onEditCategory, onEditBaseline }: RepoListProps) {
  const ui = useUi();

  return (
    <table className="repo-table" data-testid="repo-table">
      <caption className="sr-only">{t('console.tableCaption')}</caption>
      <thead>
        <tr>
          <th scope="col" className="col-repo">
            {t('common.repoName')}
          </th>
          <th scope="col" className="col-cat">
            {t('common.category')}
          </th>
          <th scope="col" className="col-baseline">
            {t('common.baselineVersion')}
          </th>
          <th scope="col" className="col-release">
            {t('common.latestRelease')}
          </th>
          <th scope="col" className="col-updated">
            {t('common.updatedAt')}
          </th>
          <th scope="col" className="col-change">
            {t('common.changeType')}
          </th>
          <th scope="col" className="col-link">
            {t('common.releaseLink')}
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const updating = updatingIds.includes(row.repoId);
          const manualCategory = row.categorySource === 'manual';
          return (
            <tr key={row.repoId} data-testid={`repo-row-${row.repoId}`}>
              <td className="col-repo">
                <div className="repo-cell">
                  <div className="repo-name-line">
                    <button
                      type="button"
                      className="repo-name-btn repo-name-btn--table"
                      title={t('tooltip.openRepoTitle', { fullName: row.fullName })}
                      aria-label={t('tooltip.openRepoAria', { fullName: row.fullName })}
                      onClick={() => void ui.openExternal(row.htmlUrl)}
                    >
                      {row.name}
                    </button>
                    {row.archived ? <span className="tag-archived">{t('common.archived')}</span> : null}
                  </div>
                  <RepoMetaLine row={row} />
                  {row.description ? (
                    <div className="repo-desc" title={row.description}>
                      {row.description}
                    </div>
                  ) : null}
                </div>
              </td>

              <td className="col-cat">
                <button
                  type="button"
                  className="cell-btn"
                  data-testid="category-editor"
                  aria-haspopup="dialog"
                  aria-busy={updating || undefined}
                  aria-label={t('console.editCategoryAria', {
                    kind: manualCategory ? t('common.manual') : t('common.auto'),
                    category: categoryLabel(row.category),
                  })}
                  onClick={(event) => onEditCategory(row.repoId, event.currentTarget)}
                >
                  <span className="cell-btn-inline">
                    <CategoryChip category={row.category} manual={manualCategory} />
                    {updating ? (
                      <Spinner size={12} />
                    ) : (
                      <IconPencil size={12} className="cell-pencil" />
                    )}
                  </span>
                </button>
              </td>

              <td className="col-baseline">
                <button
                  type="button"
                  className="cell-btn"
                  data-testid="baseline-editor"
                  aria-haspopup="dialog"
                  aria-busy={updating || undefined}
                  aria-label={t('console.editBaselineAria', {
                    baseline: row.baselineVersion ?? t('common.notSet'),
                    status: baselineStatusLabel(row.baselineStatus),
                  })}
                  onClick={(event) => onEditBaseline(row.repoId, event.currentTarget)}
                >
                  <span className="cell-btn-inline">
                    <BaselineValue row={row} />
                    {updating ? (
                      <Spinner size={12} />
                    ) : (
                      <IconPencil size={12} className="cell-pencil" />
                    )}
                  </span>
                  <BaselineStatusLine status={row.baselineStatus} />
                </button>
              </td>

              <td className="col-release">
                <ReleaseCellValue row={row} />
              </td>

              <td className="col-updated">
                <UpdatedText row={row} />
              </td>

              <td className="col-change">
                <ChangeBadge changeType={row.changeType} />
              </td>

              <td className="col-link">
                <ReleaseLinkButton row={row} variant="table" />
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
