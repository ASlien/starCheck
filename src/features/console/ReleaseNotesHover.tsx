import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { t } from '@/hooks';
import { formatBeijingTime, NO_VALUE } from '@/lib/format';
import type { ReleaseSnapshot } from '@/lib/types';

export interface ReleaseNotesHoverProps {
  /** 版本号文本（用于弹层标题） */
  version: string;
  /** 对应 Release 快照（含 body 更新记录） */
  snapshot?: ReleaseSnapshot | null;
  /** 旧数据没有快照时的更新记录兜底文本 */
  fallbackNotes?: string | null;
  /** 版本号本身的渲染内容 */
  children: ReactNode;
}

const CLOSE_DELAY_MS = 120;
const GAP = 8;
const VIEWPORT_MARGIN = 12;

/** 编辑浮层（如基线版本选择器）打开期间抑制所有更新记录弹层，避免两个窗口重叠。 */
let notesSuppressed = false;
const suppressCloseListeners = new Set<() => void>();

export function setReleaseNotesSuppressed(suppressed: boolean): void {
  notesSuppressed = suppressed;
  if (suppressed) {
    for (const close of suppressCloseListeners) close();
  }
}

interface PopoverStyle {
  top?: number;
  bottom?: number;
  left: number;
}

/**
 * 版本号悬停更新记录：
 * - 默认不渲染；鼠标进入版本号后弹出，移开版本号与弹层后隐藏（120ms 缓冲允许移到弹层内滚动）。
 * - 弹层通过 portal 定位到 body，不受表格 / 卡片容器裁剪；宽高随内容自适应并带上限，内容超出可滚动。
 */
export function ReleaseNotesHover({ version, snapshot, fallbackNotes, children }: ReleaseNotesHoverProps) {
  const triggerRef = useRef<HTMLSpanElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [open, setOpen] = useState(false);
  const [style, setStyle] = useState<PopoverStyle | null>(null);

  const cancelClose = () => {
    if (closeTimer.current !== null) {
      clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  };

  const scheduleClose = () => {
    cancelClose();
    closeTimer.current = setTimeout(() => {
      closeTimer.current = null;
      setOpen(false);
      setStyle(null);
    }, CLOSE_DELAY_MS);
  };

  const forceClose = useCallback(() => {
    cancelClose();
    setOpen(false);
    setStyle(null);
  }, []);

  useEffect(() => {
    suppressCloseListeners.add(forceClose);
    return () => {
      suppressCloseListeners.delete(forceClose);
    };
  }, [forceClose]);

  useEffect(() => cancelClose, []);

  useLayoutEffect(() => {
    if (!open || typeof window === 'undefined') return;
    const update = () => {
      const anchor = triggerRef.current;
      const panel = panelRef.current;
      if (!anchor || !panel) return;
      const rect = anchor.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const width = Math.min(panel.offsetWidth || 320, vw - VIEWPORT_MARGIN * 2);
      const height = Math.min(panel.offsetHeight || 180, vh - VIEWPORT_MARGIN * 2);
      const left = Math.min(
        Math.max(rect.left, VIEWPORT_MARGIN),
        Math.max(VIEWPORT_MARGIN, vw - width - VIEWPORT_MARGIN),
      );
      const spaceBelow = vh - rect.bottom - GAP - VIEWPORT_MARGIN;
      const spaceAbove = rect.top - GAP - VIEWPORT_MARGIN;
      if (spaceBelow < Math.min(height, 160) && spaceAbove > spaceBelow) {
        setStyle({ bottom: Math.max(VIEWPORT_MARGIN, vh - rect.top + GAP), left });
      } else {
        setStyle({ top: Math.min(Math.max(VIEWPORT_MARGIN, rect.bottom + GAP), Math.max(VIEWPORT_MARGIN, vh - height - VIEWPORT_MARGIN)), left });
      }
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [open, version, snapshot?.releaseId]);

  const notes = snapshot?.body ?? fallbackNotes ?? null;
  const publishedText = snapshot?.publishedAt ? formatBeijingTime(snapshot.publishedAt) : NO_VALUE;

  const panelStyle: CSSProperties = style
    ? { top: style.top, bottom: style.bottom, left: style.left }
    : { top: -9999, left: -9999 };

  return (
    <>
      <span
        ref={triggerRef}
        className="notes-hover-trigger"
        onMouseEnter={() => {
          if (notesSuppressed) return;
          cancelClose();
          setOpen(true);
        }}
        onMouseLeave={scheduleClose}
        onFocus={() => {
          if (notesSuppressed) return;
          cancelClose();
          setOpen(true);
        }}
        onBlur={scheduleClose}
      >
        {children}
      </span>
      {open && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={panelRef}
              className="notes-popover"
              role="tooltip"
              data-testid="release-notes-popover"
              style={panelStyle}
              onMouseEnter={cancelClose}
              onMouseLeave={scheduleClose}
            >
              <div className="notes-head">
                <span className="notes-version mono">{version}</span>
                {snapshot ? <span className={`notes-kind${snapshot.prerelease ? ' is-pre' : ''}`}>{snapshot.prerelease ? t('common.prerelease') : t('common.stable')}</span> : null}
              </div>
              <div className="notes-meta">{t('console.notesPublishedAt', { time: publishedText })}{snapshot?.title ? ` · ${snapshot.title}` : ''}</div>
              <div className="notes-body" data-testid="release-notes-body">
                {notes && notes.trim() !== '' ? notes : t('console.notesEmpty')}
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
