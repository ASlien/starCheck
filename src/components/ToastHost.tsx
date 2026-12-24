import { createPortal } from 'react-dom';
import { IconAlertCircle, IconCheck, IconInfo } from '@/assets/icons';

export type ToastKind = 'info' | 'success' | 'error';

export interface ToastData {
  id: number;
  message: string;
  kind: ToastKind;
}

/**
 * 全局 Toast（PRD §9.5）：底部居中，最多 1 条（新替旧由 provider 保证），
 * 3.2s / 错误 5s 自动消失；role="status" aria-live="polite"。
 */
export function ToastHost({ toast }: { toast: ToastData | null }) {
  if (!toast || typeof document === 'undefined') return null;
  const icon =
    toast.kind === 'success' ? (
      <IconCheck size={15} />
    ) : toast.kind === 'error' ? (
      <IconAlertCircle size={15} />
    ) : (
      <IconInfo size={15} />
    );

  return createPortal(
    <div className="toast-host">
      <div
        key={toast.id}
        className={`toast toast--${toast.kind}`}
        role="status"
        aria-live="polite"
        data-testid="toast"
      >
        <span className="toast-icon">{icon}</span>
        <span className="toast-message">{toast.message}</span>
      </div>
    </div>,
    document.body,
  );
}
