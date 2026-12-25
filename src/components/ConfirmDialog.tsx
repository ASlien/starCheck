import { createPortal } from 'react-dom';
import { useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { t } from '@/hooks';
import { useFocusTrap, useOverlayLayer, useScrollLock } from './overlay';
import { Spinner } from './Spinner';

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  busyLabel?: string;
  tone?: 'danger' | 'primary';
  onCancel: () => void;
  onConfirm: () => void | Promise<void>;
  testId?: string;
}

/**
 * 二次确认弹窗（退出登录等危险操作）。
 * 浮层栈顶层：Esc / Android 返回键只关闭它；处理中（busy）不响应取消。
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = t('common.cancel'),
  busyLabel = t('common.processing'),
  tone = 'primary',
  onCancel,
  onConfirm,
  testId = 'confirm-dialog',
}: ConfirmDialogProps) {
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const titleId = useId();
  const descId = useId();

  const handleDismiss = () => {
    if (busyRef.current) return;
    onCancel();
  };

  useOverlayLayer(open, handleDismiss);
  useFocusTrap(open, dialogRef, cancelRef);
  useScrollLock(open);

  if (!open || typeof document === 'undefined') return null;

  const handleConfirm = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await onConfirm();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  return createPortal(
    <div
      className="overlay dialog-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) handleDismiss();
      }}
    >
      <div
        ref={dialogRef}
        className="dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        aria-busy={busy || undefined}
        tabIndex={-1}
        data-testid={testId}
      >
        <h2 id={titleId} className="dialog-title">
          {title}
        </h2>
        <div id={descId} className="dialog-body">
          {description}
        </div>
        <div className="dialog-actions">
          <button
            ref={cancelRef}
            type="button"
            className="btn btn--secondary"
            onClick={handleDismiss}
            disabled={busy}
            data-testid={`${testId}-cancel`}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className={tone === 'danger' ? 'btn btn--danger' : 'btn btn--primary'}
            onClick={() => void handleConfirm()}
            disabled={busy}
            aria-busy={busy || undefined}
            data-testid={`${testId}-confirm`}
          >
            {busy ? (
              <>
                <Spinner size={13} />
                <span>{busyLabel}</span>
              </>
            ) : (
              confirmLabel
            )}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
