import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { filterReleaseOptions } from '@/features/console/BaselineEditor';
import { ReleaseNotesHover, setReleaseNotesSuppressed } from '@/features/console/ReleaseNotesHover';
import type { ReleaseSnapshot } from '@/lib/types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => setReleaseNotesSuppressed(false));
  act(() => root.unmount());
  container.remove();
  document.querySelectorAll('[data-testid="release-notes-popover"]').forEach((el) => el.remove());
  vi.useRealTimers();
});

const SNAP: ReleaseSnapshot = {
  releaseId: 1,
  tagName: 'v1.2.0',
  title: '正式版 1.2',
  htmlUrl: 'https://github.com/acme/demo/releases/tag/v1.2.0',
  publishedAt: '2026-12-24T00:15:00Z',
  createdAt: '2026-12-24T00:00:00Z',
  prerelease: false,
  body: '## 更新\n- 新增基线检索\n- 更新记录悬浮显示',
};

describe('console.releaseNotesHover', () => {
  it('默认不显示；鼠标放到版本号上弹出更新记录；移开后隐藏', async () => {
    vi.useFakeTimers();
    await act(async () => {
      root.render(
        <ReleaseNotesHover version={SNAP.tagName} snapshot={SNAP}>
          <span className="release-tag">{SNAP.tagName}</span>
        </ReleaseNotesHover>,
      );
    });
    expect(document.querySelector('[data-testid="release-notes-popover"]')).toBeNull();

    const trigger = container.querySelector('.notes-hover-trigger') as HTMLElement;
    expect(trigger).not.toBeNull();
    await act(async () => {
      trigger.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    const popover = document.querySelector('[data-testid="release-notes-popover"]') as HTMLElement;
    expect(popover).not.toBeNull();
    expect(popover.querySelector('[data-testid="release-notes-body"]')?.textContent).toContain('新增基线检索');
    expect(popover.querySelector('.notes-version')?.textContent).toBe('v1.2.0');
    expect(popover.querySelector('.notes-meta')?.textContent).toContain('2026-12-24 08:15');

    await act(async () => {
      trigger.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
      vi.advanceTimersByTime(200);
    });
    expect(document.querySelector('[data-testid="release-notes-popover"]')).toBeNull();
  });

  it('鼠标移入弹层后停留期间不隐藏，无更新记录时显示占位文案', async () => {
    vi.useFakeTimers();
    await act(async () => {
      root.render(
        <ReleaseNotesHover version="v0.1.0" snapshot={{ ...SNAP, body: null }}>
          <span className="baseline-value">v0.1.0</span>
        </ReleaseNotesHover>,
      );
    });
    const trigger = container.querySelector('.notes-hover-trigger') as HTMLElement;
    await act(async () => {
      trigger.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    const popover = document.querySelector('[data-testid="release-notes-popover"]') as HTMLElement;
    expect(popover.querySelector('[data-testid="release-notes-body"]')?.textContent).toBe('该版本暂无更新记录');

    await act(async () => {
      trigger.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
      popover.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      vi.advanceTimersByTime(300);
    });
    expect(document.querySelector('[data-testid="release-notes-popover"]')).not.toBeNull();
  });

  it('进入基线编辑时立即关闭更新记录，抑制期间不再弹出，关闭编辑后恢复', async () => {
    vi.useFakeTimers();
    await act(async () => {
      root.render(
        <ReleaseNotesHover version={SNAP.tagName} snapshot={SNAP}>
          <span className="baseline-value">{SNAP.tagName}</span>
        </ReleaseNotesHover>,
      );
    });
    const trigger = container.querySelector('.notes-hover-trigger') as HTMLElement;
    await act(async () => {
      trigger.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    expect(document.querySelector('[data-testid="release-notes-popover"]')).not.toBeNull();

    await act(async () => setReleaseNotesSuppressed(true));
    expect(document.querySelector('[data-testid="release-notes-popover"]')).toBeNull();

    await act(async () => {
      trigger.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      vi.advanceTimersByTime(300);
    });
    expect(document.querySelector('[data-testid="release-notes-popover"]')).toBeNull();

    await act(async () => {
      setReleaseNotesSuppressed(false);
      trigger.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    expect(document.querySelector('[data-testid="release-notes-popover"]')).not.toBeNull();
  });
});

describe('console.baselineVersionFilter', () => {
  const list: ReleaseSnapshot[] = [
    SNAP,
    { ...SNAP, releaseId: 2, tagName: 'v2.0.0-beta.1', title: '测试预览', prerelease: true, body: null },
  ];

  it('按 tag / 标题检索已发布版本，空查询返回全部', () => {
    expect(filterReleaseOptions(list, '').map((s) => s.tagName)).toEqual(['v1.2.0', 'v2.0.0-beta.1']);
    expect(filterReleaseOptions(list, 'BETA').map((s) => s.tagName)).toEqual(['v2.0.0-beta.1']);
    expect(filterReleaseOptions(list, '正式版').map((s) => s.tagName)).toEqual(['v1.2.0']);
    expect(filterReleaseOptions(list, '不存在')).toEqual([]);
  });
});
