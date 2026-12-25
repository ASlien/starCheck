import { t } from '@/hooks';

/** 桌面表格骨架（6 行） */
export function TableSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <>
      <div className="sr-only" role="status" aria-live="polite">
        {t('empty.loadingSkeleton')}
      </div>
      <div className="table-skeleton" aria-hidden="true" data-testid="repo-skeleton">
        <div className="table-skeleton-head">
          {Array.from({ length: 7 }, (_, index) => (
            <span key={index} className={`skeleton sk-line ${index === 0 ? 'sk-w55' : 'sk-w65'}`} />
          ))}
        </div>
        {Array.from({ length: rows }, (_, rowIndex) => (
          <div key={rowIndex} className="table-skeleton-row">
            <div className="sk-col">
              <span className="skeleton sk-line sk-w40" />
              <span className="skeleton sk-line sk-w55" />
              <span className="skeleton sk-line sk-w80" />
            </div>
            <div className="sk-col">
              <span className="skeleton sk-line sk-w80" />
            </div>
            <div className="sk-col">
              <span className="skeleton sk-line sk-w65" />
              <span className="skeleton sk-line sk-w55" />
            </div>
            <div className="sk-col">
              <span className="skeleton sk-line sk-w65" />
              <span className="skeleton sk-line sk-w80" />
            </div>
            <div className="sk-col">
              <span className="skeleton sk-line sk-w80" />
            </div>
            <div className="sk-col">
              <span className="skeleton sk-line sk-w80" />
            </div>
            <div className="sk-col">
              <span className="skeleton sk-line sk-w55" />
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

/** 移动 / 平板卡片骨架（4 张） */
export function CardsSkeleton({ cards = 4 }: { cards?: number }) {
  return (
    <>
      <div className="sr-only" role="status" aria-live="polite">
        {t('empty.loadingSkeleton')}
      </div>
      <ul className="repo-cards" aria-hidden="true" data-testid="repo-skeleton">
        {Array.from({ length: cards }, (_, index) => (
          <li key={index} className="repo-card card-skeleton">
            <div className="skeleton-head">
              <span className="skeleton sk-line" style={{ width: '46%', height: 14 }} />
              <span className="skeleton sk-line" style={{ width: 58, height: 20, borderRadius: 999 }} />
            </div>
            <span className="skeleton sk-line" style={{ width: '34%' }} />
            <span className="skeleton sk-line" style={{ width: '78%' }} />
            <div className="skeleton-grid">
              {Array.from({ length: 4 }, (_, cellIndex) => (
                <div key={cellIndex} className="sk-col">
                  <span className="skeleton sk-line sk-w55" />
                  <span className="skeleton sk-line sk-w80" />
                </div>
              ))}
            </div>
            <span className="skeleton" style={{ width: '100%', height: 44, borderRadius: 10 }} />
          </li>
        ))}
      </ul>
    </>
  );
}
