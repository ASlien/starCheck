import type { ReactNode } from 'react';
import { t } from '@/hooks';
import { IconAlertCircle, IconAlertTriangle, IconInfo, IconX } from '@/assets/icons';

export type BannerTone = 'info' | 'warn' | 'danger';

export interface BannerAction {
  label: string;
  onClick: () => void;
}

export interface BannerProps {
  tone: BannerTone;
  message: ReactNode;
  actions?: BannerAction[];
  /** 可选关闭按钮（aria-label） */
  onDismiss?: () => void;
  dismissLabel?: string;
  /** 语义角色：离线等持续状态用 status，错误/警告用 alert */
  role?: 'alert' | 'status';
  testId?: string;
}

const TONE_ICON = {
  info: IconInfo,
  warn: IconAlertTriangle,
  danger: IconAlertCircle,
} as const;

/** 常驻横幅（PRD §9.5）：整宽、高自适应 40、圆角 8、语义色软底 + 同色文字。 */
export function Banner({ tone, message, actions, onDismiss, dismissLabel = t('common.dismissHint'), role, testId }: BannerProps) {
  const Icon = TONE_ICON[tone];
  const ariaRole = role ?? (tone === 'info' ? 'status' : 'alert');
  return (
    <div className={`banner banner--${tone}`} role={ariaRole} data-testid={testId}>
      <span className="banner-icon">
        <Icon size={16} />
      </span>
      <span className="banner-message">{message}</span>
      {actions && actions.length > 0 ? (
        <span className="banner-actions">
          {actions.map((action) => (
            <button key={action.label} type="button" className="btn-banner" onClick={action.onClick}>
              {action.label}
            </button>
          ))}
        </span>
      ) : null}
      {onDismiss ? (
        <button
          type="button"
          className="btn-banner-icon"
          aria-label={dismissLabel}
          onClick={onDismiss}
          style={{ marginLeft: actions && actions.length > 0 ? 0 : 'auto' }}
        >
          <IconX size={14} />
        </button>
      ) : null}
    </div>
  );
}
