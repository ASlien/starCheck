import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';

/* ==========================================================================
   浮层层级管理（INTERFACE §8.6 / PRD D6）
   - 全应用仅此一处监听 Android 返回键 `starcheck:back` 与 Escape。
   - 浮层栈：后打开者在栈顶（确认弹窗 > 编辑弹层/Popover > 设置面板）。
   - 栈非空时 preventDefault() 并只关闭栈顶；栈空不消费（交给平台默认退出）。
   - Toast / Banner / 行内输入 / 列表滚动不入栈。
   ========================================================================== */

interface OverlayEntry {
  id: symbol;
  dismiss: () => void;
}

const overlayStack: OverlayEntry[] = [];

export function pushOverlay(dismiss: () => void): () => void {
  const id = Symbol('overlay');
  overlayStack.push({ id, dismiss });
  return () => {
    const idx = overlayStack.findIndex((entry) => entry.id === id);
    if (idx >= 0) overlayStack.splice(idx, 1);
  };
}

export function closeTopOverlay(): boolean {
  const top = overlayStack[overlayStack.length - 1];
  if (!top) return false;
  top.dismiss();
  return true;
}

export function overlayCount(): number {
  return overlayStack.length;
}

if (typeof window !== 'undefined') {
  window.addEventListener('starcheck:back', (event: Event) => {
    if (overlayStack.length === 0) return; // 栈空：不消费，平台执行默认退出
    if (event.cancelable) event.preventDefault();
    closeTopOverlay();
  });

  document.addEventListener(
    'keydown',
    (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || overlayStack.length === 0) return;
      if (event.defaultPrevented) return;
      event.preventDefault();
      closeTopOverlay();
    },
    true,
  );
}

/**
 * 将组件登记为浮层栈的一员（active 为 true 时入栈，卸载/失活时出栈）。
 * 回调通过 ref 更新，确保浮层顺序只取决于打开先后。
 */
export function useOverlayLayer(active: boolean, onDismiss: () => void): void {
  const dismissRef = useRef(onDismiss);
  useEffect(() => {
    dismissRef.current = onDismiss;
  }, [onDismiss]);
  useEffect(() => {
    if (!active) return;
    return pushOverlay(() => dismissRef.current());
  }, [active]);
}

/* ==========================================================================
   滚动锁定（嵌套浮层计数）
   ========================================================================== */
let scrollLockCount = 0;
let savedOverflow = '';
let savedPaddingRight = '';

export function useScrollLock(active: boolean): void {
  useEffect(() => {
    if (!active || typeof document === 'undefined') return;
    const body = document.body;
    if (scrollLockCount === 0) {
      savedOverflow = body.style.overflow;
      savedPaddingRight = body.style.paddingRight;
      const scrollbar = window.innerWidth - document.documentElement.clientWidth;
      body.style.overflow = 'hidden';
      if (scrollbar > 0) body.style.paddingRight = `${scrollbar}px`;
    }
    scrollLockCount += 1;
    return () => {
      scrollLockCount = Math.max(0, scrollLockCount - 1);
      if (scrollLockCount === 0) {
        body.style.overflow = savedOverflow;
        body.style.paddingRight = savedPaddingRight;
      }
    };
  }, [active]);
}

/* ==========================================================================
   焦点陷阱（只由最顶层陷阱处理 Tab；关闭时还原焦点）
   ========================================================================== */
const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

export function getFocusable(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => el.getAttribute('aria-hidden') !== 'true' && !el.hasAttribute('hidden'),
  );
}

interface TrapEntry {
  id: symbol;
  getRoot: () => HTMLElement | null;
}

const trapStack: TrapEntry[] = [];

export function useFocusTrap(
  active: boolean,
  rootRef: RefObject<HTMLElement | null>,
  initialFocusRef?: RefObject<HTMLElement | null>,
  /** 备用还原目标：激活时焦点在 body 上（如触摸点击/脚本触发）时，关闭后还原到该元素 */
  restoreFocusRef?: RefObject<HTMLElement | null>,
): void {
  useEffect(() => {
    if (!active || typeof document === 'undefined') return;
    const id = Symbol('trap');
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const root = rootRef.current;
    const initial = initialFocusRef?.current ?? root ?? null;
    if (initial && typeof initial.focus === 'function') {
      initial.focus({ preventScroll: true });
    }
    trapStack.push({ id, getRoot: () => rootRef.current });

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || trapStack.length === 0) return;
      const top = trapStack[trapStack.length - 1];
      if (!top || top.id !== id) return;
      const container = top.getRoot();
      if (!container) return;
      const items = getFocusable(container);
      if (items.length === 0) {
        event.preventDefault();
        container.focus({ preventScroll: true });
        return;
      }
      const first = items[0] as HTMLElement;
      const last = items[items.length - 1] as HTMLElement;
      const activeEl = document.activeElement;
      const inside = activeEl instanceof Node && container.contains(activeEl);
      if (event.shiftKey) {
        if (!inside || activeEl === first || activeEl === container) {
          event.preventDefault();
          last.focus();
        }
      } else if (!inside || activeEl === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      const idx = trapStack.findIndex((entry) => entry.id === id);
      if (idx >= 0) trapStack.splice(idx, 1);
      const restoreTo =
        previous && previous !== document.body && document.contains(previous)
          ? previous
          : (restoreFocusRef?.current ?? null);
      if (restoreTo && document.contains(restoreTo) && typeof restoreTo.focus === 'function') {
        restoreTo.focus({ preventScroll: true });
      }
    };
  }, [active, rootRef, initialFocusRef, restoreFocusRef]);
}
