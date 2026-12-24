import { useUi } from '@/components/UiContext';
import { Spinner } from '@/components/Spinner';
import { BASELINE_STATUS_LABELS, NO_VALUE } from '@/lib/format';
import type { RepoRow } from '@/lib/types';
import type { RepoListProps } from './RepoTable';
import {
  BaselineStatusLine,
  CategoryChip,
  ChangeBadge,
  ReleaseCellValue,
  ReleaseLinkButton,
  RepoMetaLine,
  UpdatedText,
} from './RepoBits';

/**
 * 移动 / 平板卡片列表（<1024，单列）：
 * 行 1 仓库名 + 变更类型徽章；行 2 @owner + 语言 + Star；描述 1 行；
 * 2×2 网格（平板 ≥760 四列）：分类 ｜ 基线版本 ｜ 最新 Release ｜ 更新时间；
 * 底部整宽「下载 Release」（44px）。字段与桌面 7 列一一对应。
 */
export function RepoCards({ rows, updatingIds, onEditCategory, onEditBaseline }: RepoListProps) {
  const ui = useUi();

  return (
    <ul className="repo-cards" data-testid="repo-list">
      {rows.map((row) => {
        const updating = updatingIds.includes(row.repoId);
        const manualCategory = row.categorySource === 'manual';
        return (
          <li key={row.repoId} className="repo-card" data-testid="repo-card">
            <div className="card-head">
              <button
                type="button"
                className="repo-name-btn repo-name-btn--card"
                title={`在系统浏览器中打开仓库主页：${row.fullName}`}
                aria-label={`在系统浏览器中打开仓库 ${row.fullName} 的主页`}
                onClick={() => void ui.openExternal(row.htmlUrl)}
              >
                {row.name}
              </button>
              <div className="card-badges">
                {row.archived ? <span className="tag-archived">已归档</span> : null}
                <ChangeBadge changeType={row.changeType} />
              </div>
            </div>

            <RepoMetaLine row={row} wrap />

            {row.description ? <p className="card-desc">{row.description}</p> : null}

            <dl className="card-grid">
              <div className="card-field">
                <dt>分类</dt>
                <dd>
                  <button
                    type="button"
                    className="card-field-btn"
                    data-testid="category-editor"
                    aria-haspopup="dialog"
                    aria-busy={updating || undefined}
                    aria-label={`修改分类：当前为${manualCategory ? '手动' : '自动'}分类「${row.category}」`}
                    onClick={(event) => onEditCategory(row.repoId, event.currentTarget)}
                  >
                    <span className="cell-btn-inline">
                      <CategoryChip category={row.category} manual={manualCategory} />
                      {updating ? <Spinner size={12} /> : null}
                    </span>
                  </button>
                </dd>
              </div>

              <div className="card-field">
                <dt>基线版本</dt>
                <dd>
                  <button
                    type="button"
                    className="card-field-btn"
                    data-testid="baseline-editor"
                    aria-haspopup="dialog"
                    aria-busy={updating || undefined}
                    aria-label={`修改基线版本：当前 ${row.baselineVersion ?? '未设置'}，状态 ${BASELINE_STATUS_LABELS[row.baselineStatus]}`}
                    onClick={(event) => onEditBaseline(row.repoId, event.currentTarget)}
                  >
                    <span className={`baseline-value${row.baselineVersion ? '' : ' is-empty'}`}>
                      {row.baselineVersion ?? NO_VALUE}
                    </span>
                    <BaselineStatusLine status={row.baselineStatus} />
                  </button>
                </dd>
              </div>

              <div className="card-field">
                <dt>最新 Release</dt>
                <dd>
                  <ReleaseCellValue row={row} />
                </dd>
              </div>

              <div className="card-field">
                <dt>更新时间（北京时间）</dt>
                <dd>
                  <UpdatedText row={row} />
                </dd>
              </div>
            </dl>

            <ReleaseLinkButton row={row} variant="card" />
          </li>
        );
      })}
    </ul>
  );
}
