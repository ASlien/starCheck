import { useRepoData } from '@/hooks';
import { formatCount } from '@/lib/format';

interface MetricItem {
  key: string;
  label: string;
  value: number;
  attention?: boolean;
}

/**
 * 概览指标条（PRD §9.5）：5 项，全量口径（不受筛选影响）。
 * 已 Star / 正式版 / 测试版 / 无 Release / 有更新（behind，>0 时琥珀色）。
 */
export function MetricsBar() {
  const { summary } = useRepoData();
  const items: MetricItem[] = [
    { key: 'total', label: '已 Star', value: summary.total },
    { key: 'stable', label: '正式版', value: summary.stable },
    { key: 'prerelease', label: '测试版', value: summary.prerelease },
    { key: 'noRelease', label: '无 Release', value: summary.noRelease },
    { key: 'attention', label: '有更新', value: summary.needsAttention, attention: true },
  ];

  return (
    <dl
      className="metrics-bar"
      data-testid="metrics-bar"
      aria-label="全部已 Star 仓库的概览指标（不随筛选变化）"
    >
      {items.map((item) => (
        <div
          key={item.key}
          className={`metric${item.attention ? ' metric--attention' : ''}`}
          data-active={item.attention && item.value > 0 ? 'true' : 'false'}
        >
          <dt className="metric-label">{item.label}</dt>
          <dd className="metric-value">{formatCount(item.value)}</dd>
        </div>
      ))}
    </dl>
  );
}
