import { t, useRepoData } from '@/hooks';
import { formatCount } from '@/lib/format';
import type { MetricFilterKey } from '@/lib/selectors';

export interface MetricsBarProps {
  active: MetricFilterKey;
  onSelect: (key: MetricFilterKey) => void;
}

interface MetricItem {
  key: MetricFilterKey;
  label: string;
  value: number;
  attention?: boolean;
}

/**
 * 概览指标条（PRD §9.5）：5 项，数字始终为全量口径（不受筛选影响）。
 * 点击任一统计项按该口径筛选下方仓库列表；再次点击或点「已 Star」恢复全部。
 */
export function MetricsBar({ active, onSelect }: MetricsBarProps) {
  const { summary } = useRepoData();
  const items: MetricItem[] = [
    { key: 'all', label: t('console.metricAll'), value: summary.total },
    { key: 'stable', label: t('common.stable'), value: summary.stable },
    { key: 'prerelease', label: t('common.prerelease'), value: summary.prerelease },
    { key: 'noRelease', label: t('console.metricNoRelease'), value: summary.noRelease },
    { key: 'attention', label: t('console.metricAttention'), value: summary.needsAttention, attention: true },
  ];

  return (
    <div
      className="metrics-bar"
      data-testid="metrics-bar"
      role="group"
      aria-label={t('console.metricsAria')}
    >
      {items.map((item) => {
        const selected = active === item.key;
        return (
          <button
            key={item.key}
            type="button"
            className={`metric metric--button${item.attention ? ' metric--attention' : ''}${selected ? ' metric--selected' : ''}`}
            data-active={item.attention && item.value > 0 ? 'true' : 'false'}
            data-testid={`metric-${item.key}`}
            aria-pressed={selected}
            title={
              item.key === 'all'
                ? t('console.metricAllTitle')
                : t('console.metricTitle', { label: item.label, count: formatCount(item.value) })
            }
            onClick={() => onSelect(item.key)}
          >
            <span className="metric-label">{item.label}</span>
            <span className="metric-value">{formatCount(item.value)}</span>
          </button>
        );
      })}
    </div>
  );
}
