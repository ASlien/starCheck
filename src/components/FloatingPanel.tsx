import { createPortal } from 'react-dom';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode, RefObject } from 'react';
import { t } from '@/hooks';
import { useFocusTrap, useOverlayLayer, useScrollLock } from './overlay';
import { IconX } from '@/assets/icons';

export interface FloatingPanelProps {
  /** Popover 的锚点（触发按钮）；sheet 模式忽略 */
  anchorEl: HTMLElement | null;
  /** true = 移动端底部弹层，false = 桌面 Popover */
  sheet: boolean;
  /** 桌面 Popover 宽度（默认 280） */
  width?: number;
  title: string;
  testId?: string;
  busy?: boolean;
  initialFocusRef?: RefObject<HTMLElement | null>;
  onClose: () => void;
  children: ReactNode;
}

const POPOVER_WIDTH = 280;

interface PopoverPosition {
  top?: number;
  bottom?: number;
  left: number;
}

/**
 * 分类 / 基线编辑浮层：
 * - 桌面（≥640）：锚定 Popover（280px，点击外部 / Esc / 返回键关闭并还原焦点）
 * - 移动（<640）：底部弹层（遮罩 + 85vh 上限 + 内部滚动 + 安全区）
 * 打开期间登记为浮层栈成员，滚动锁定仅用于底部弹层。
 */
export function FloatingPanel({
  anchorEl,
  sheet,
  width = POPOVER_WIDTH,
  title,
  testId,
  busy = false,
  initialFocusRef,
  onClose,
  children,
}: FloatingPanelProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [position, setPosition] = useState<PopoverPosition | null>(null);
  const anchorRef = useRef<HTMLElement | null>(anchorEl);
  anchorRef.current = anchorEl;

  useOverlayLayer(true, onClose);
  useFocusTrap(true, panelRef, initialFocusRef, anchorRef);
  useScrollLock(sheet);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // 桌面 Popover：点击 panel 与锚点按钮之外的外部区域关闭（锚点自身由触发按钮的 toggle 逻辑处理）
  useEffect(() => {
    if (sheet || typeof document === 'undefined') return;
    const handlePointerDown = (event: Event) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (panelRef.current?.contains(target)) return;
      if (anchorEl && anchorEl.contains(target)) return;
      onCloseRef.current();
    };
    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('mousedown', handlePointerDown, true);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('mousedown', handlePointerDown, true);
    };
  }, [sheet, anchorEl]);

  useLayoutEffect(() => {
    if (sheet || !anchorEl) return;
    const update = () => {
      const rect = anchorEl.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const panelWidth = Math.min(width, Math.max(200, vw - 16));
      const left = Math.min(Math.max(rect.left, 8), Math.max(8, vw - panelWidth - 8));
      const panelHeight = panelRef.current?.offsetHeight ?? 320;
      const spaceBelow = vh - rect.bottom - 10;
      const spaceAbove = rect.top - 10;
      if (spaceBelow < panelHeight && spaceAbove > spaceBelow) {
        setPosition({ bottom: Math.max(8, vh - rect.top + 6), left });
      } else {
        setPosition({ top: Math.max(8, rect.bottom + 6), left });
      }
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [sheet, anchorEl, width]);

  if (typeof document === 'undefined') return null;

  if (sheet) {
    return createPortal(
      <div
        className="overlay sheet-overlay"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
      >
        <div
          ref={panelRef}
          className="sheet-panel"
          role="dialog"
          aria-modal="true"
          aria-label={title}
          aria-busy={busy || undefined}
          tabIndex={-1}
          data-testid={testId}
        >
          <div className="sheet-handle" aria-hidden="true" />
          <div className="sheet-head">
            <h2 className="sheet-title">{title}</h2>
            <button type="button" className="icon-btn" aria-label={t('common.close')} onClick={onClose}>
              <IconX size={18} />
            </button>
          </div>
          <div className="sheet-body">{children}</div>
        </div>
      </div>,
      document.body,
    );
  }

  const panelWidth = typeof window !== 'undefined' ? Math.min(width, window.innerWidth - 16) : width;
  const style: CSSProperties = position
    ? {
        top: position.top,
        bottom: position.bottom,
        left: position.left,
        width: panelWidth,
      }
    : { top: -9999, left: -9999, width: panelWidth };

  return createPortal(
    <div
      ref={panelRef}
      className="popover"
      role="dialog"
      aria-label={title}
      aria-busy={busy || undefined}
      tabIndex={-1}
      data-testid={testId}
      style={style}
    >
      {children}
    </div>,
    document.body,
  );
}
