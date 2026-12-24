import { useUi } from '@/components/UiContext';
import { Spinner } from '@/components/Spinner';
import { IconPencil } from '@/assets/icons';
import { BASELINE_STATUS_LABELS, NO_VALUE } from '@/lib/format';
import type { RepoRow } from '@/lib/types';
import {
  BaselineStatusLine,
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
      <caption className="sr-only">
        已 Star 仓库的最新 Release 与基线版本对照表；分类与基线版本可点击编辑，Release 链接在系统浏览器打开。
      </caption>
      <thead>
        <tr>
          <th scope="col" className="col-repo">
            仓库名称
          </th>
          <th scope="col" className="col-cat">
            分类
          </th>
          <th scope="col" className="col-baseline">
            基线版本
          </th>
          <th scope="col" className="col-release">
            最新 Release
          </th>
          <th scope="col" className="col-updated">
            更新时间（北京时间）
          </th>
          <th scope="col" className="col-change">
            变更类型
          </th>
          <th scope="col" className="col-link">
            Release 链接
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
                      title={`在系统浏览器中打开仓库主页：${row.fullName}`}
                      aria-label={`在系统浏览器中打开仓库 ${row.fullName} 的主页`}
                      onClick={() => void ui.openExternal(row.htmlUrl)}
                    >
                      {row.name}
                    </button>
                    {row.archived ? <span className="tag-archived">已归档</span> : null}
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
                  aria-label={`修改分类：当前为${manualCategory ? '手动' : '自动'}分类「${row.category}」`}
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
                  aria-label={`修改基线版本：当前 ${row.baselineVersion ?? '未设置'}，状态 ${BASELINE_STATUS_LABELS[row.baselineStatus]}`}
                  onClick={(event) => onEditBaseline(row.repoId, event.currentTarget)}
                >
                  <span className="cell-btn-inline">
                    <span className={`baseline-value${row.baselineVersion ? '' : ' is-empty'}`}>
                      {row.baselineVersion ?? NO_VALUE}
                    </span>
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
