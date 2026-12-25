import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MetricsBar } from '@/features/console/MetricsBar';
import type { MetricFilterKey } from '@/lib/selectors';

vi.mock('@/hooks', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/hooks')>();
  return {
    ...actual,
    useRepoData: () => ({
      summary: { total: 8, stable: 3, prerelease: 2, noRelease: 3, failed: 1, needsAttention: 2 },
    }),
  };
});

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('console.MetricsBar', () => {
  it('五项均为可点击按钮，数字始终为全量口径', () => {
    act(() => root.render(<MetricsBar active="all" onSelect={vi.fn()} />));
    const buttons = container.querySelectorAll('button.metric--button');
    expect(buttons).toHaveLength(5);
    expect(container.querySelector('[data-testid="metrics-bar"]')?.textContent).toContain('已 Star8');
    expect(container.querySelector('[data-testid="metric-stable"]')?.textContent).toBe('正式版3');
    expect(container.querySelector('[data-testid="metric-prerelease"]')?.textContent).toBe('测试版2');
    expect(container.querySelector('[data-testid="metric-noRelease"]')?.textContent).toBe('无 Release3');
    expect(container.querySelector('[data-testid="metric-attention"]')?.textContent).toBe('有更新2');
  });

  it('按 active 标记 aria-pressed，点击时回传对应统计口径', () => {
    const onSelect = vi.fn();
    act(() => root.render(<MetricsBar active="stable" onSelect={onSelect} />));
    for (const key of ['all', 'stable', 'prerelease', 'noRelease', 'attention'] as MetricFilterKey[]) {
      const btn = container.querySelector(`[data-testid="metric-${key}"]`);
      expect(btn?.getAttribute('aria-pressed')).toBe(key === 'stable' ? 'true' : 'false');
    }
    act(() => {
      (container.querySelector('[data-testid="metric-attention"]') as HTMLButtonElement).click();
    });
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith('attention');
  });
});
