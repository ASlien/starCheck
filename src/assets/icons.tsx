import type { SVGProps } from 'react';

/**
 * starCheck 内联图标集（全部自绘、currentColor、离线可用）。
 * 所有图标默认 aria-hidden，语义由按钮文案/aria-label 提供。
 */
export interface IconProps {
  size?: number;
  className?: string;
  strokeWidth?: number;
}

type SvgRest = Omit<SVGProps<SVGSVGElement>, 'children'>;

function strokeProps({ size = 16, className, strokeWidth = 1.8 }: IconProps): SvgRest {
  return {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    className,
    'aria-hidden': true,
    focusable: false,
  };
}

export function IconRefresh({ size, className, strokeWidth }: IconProps) {
  return (
    <svg {...strokeProps({ size, className, strokeWidth })}>
      <path d="M20 11a8 8 0 0 0-14.3-4.3L4 8.5" />
      <path d="M4 4v4.5h4.5" />
      <path d="M4 13a8 8 0 0 0 14.3 4.3L20 15.5" />
      <path d="M20 20v-4.5h-4.5" />
    </svg>
  );
}

export function IconRotateCcw({ size, className, strokeWidth }: IconProps) {
  return (
    <svg {...strokeProps({ size, className, strokeWidth })}>
      <path d="M4 5.5V10h4.5" />
      <path d="M4.6 10A8 8 0 1 1 5 15.5" />
    </svg>
  );
}

export function IconGear({ size, className, strokeWidth }: IconProps) {
  return (
    <svg {...strokeProps({ size, className, strokeWidth })}>
      <circle cx="12" cy="12" r="3.1" />
      <path d="M19.4 13.5a7.7 7.7 0 0 0 0-3l1.6-1.2-1.8-3.1-1.9.7a7.6 7.6 0 0 0-2.6-1.5L14.3 3h-3.6l-.4 2.4a7.6 7.6 0 0 0-2.6 1.5l-1.9-.7-1.8 3.1 1.6 1.2a7.7 7.7 0 0 0 0 3l-1.6 1.2 1.8 3.1 1.9-.7a7.6 7.6 0 0 0 2.6 1.5l.4 2.4h3.6l.4-2.4a7.6 7.6 0 0 0 2.6-1.5l1.9.7 1.8-3.1-1.6-1.2z" />
    </svg>
  );
}

export function IconSearch({ size, className, strokeWidth }: IconProps) {
  return (
    <svg {...strokeProps({ size, className, strokeWidth })}>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M16 16l4.2 4.2" />
    </svg>
  );
}

export function IconX({ size, className, strokeWidth }: IconProps) {
  return (
    <svg {...strokeProps({ size, className, strokeWidth })}>
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

export function IconExternal({ size, className, strokeWidth }: IconProps) {
  return (
    <svg {...strokeProps({ size, className, strokeWidth })}>
      <path d="M13.5 5H19v5.5" />
      <path d="M19 5l-8 8" />
      <path d="M10.5 5.5H7A2 2 0 0 0 5 7.5v9.5a2 2 0 0 0 2 2h9.5a2 2 0 0 0 2-2v-3.5" />
    </svg>
  );
}

export function IconChevronDown({ size, className, strokeWidth }: IconProps) {
  return (
    <svg {...strokeProps({ size, className, strokeWidth })}>
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}

export function IconCheck({ size, className, strokeWidth }: IconProps) {
  return (
    <svg {...strokeProps({ size, className, strokeWidth })}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

export function IconPencil({ size, className, strokeWidth }: IconProps) {
  return (
    <svg {...strokeProps({ size, className, strokeWidth })}>
      <path d="M4 20l.9-4.2L16.4 4.3a1.8 1.8 0 0 1 2.5 0l.8.8a1.8 1.8 0 0 1 0 2.5L8.2 19.1 4 20z" />
      <path d="M14.8 6l3.2 3.2" />
    </svg>
  );
}

export function IconCopy({ size, className, strokeWidth }: IconProps) {
  return (
    <svg {...strokeProps({ size, className, strokeWidth })}>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15V6a2 2 0 0 1 2-2h8" />
    </svg>
  );
}

export function IconAlertCircle({ size, className, strokeWidth }: IconProps) {
  return (
    <svg {...strokeProps({ size, className, strokeWidth })}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5v5.2" />
      <path d="M12 16.2h.01" strokeWidth={2.4} />
    </svg>
  );
}

export function IconAlertTriangle({ size, className, strokeWidth }: IconProps) {
  return (
    <svg {...strokeProps({ size, className, strokeWidth })}>
      <path d="M12 4.2L2.9 19.3h18.2L12 4.2z" />
      <path d="M12 9.6v4.4" />
      <path d="M12 16.8h.01" strokeWidth={2.4} />
    </svg>
  );
}

export function IconWifiOff({ size, className, strokeWidth }: IconProps) {
  return (
    <svg {...strokeProps({ size, className, strokeWidth })}>
      <path d="M3 3l18 18" />
      <path d="M8.5 15.8a5 5 0 0 1 7 0" />
      <path d="M5.2 12.4a9.5 9.5 0 0 1 3-2.1" />
      <path d="M12.6 9.3a9.5 9.5 0 0 1 6.2 3.1" />
      <path d="M2.2 8.8a14 14 0 0 1 4.4-2.7" />
      <path d="M12.6 5.3a14 14 0 0 1 9.2 3.5" />
      <path d="M12 18.6h.01" strokeWidth={2.4} />
    </svg>
  );
}

export function IconInfo({ size, className, strokeWidth }: IconProps) {
  return (
    <svg {...strokeProps({ size, className, strokeWidth })}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v5" />
      <path d="M12 7.9h.01" strokeWidth={2.4} />
    </svg>
  );
}

export function IconSun({ size, className, strokeWidth }: IconProps) {
  return (
    <svg {...strokeProps({ size, className, strokeWidth })}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.8v2M12 19.2v2M2.8 12h2M19.2 12h2M5.5 5.5l1.4 1.4M17.1 17.1l1.4 1.4M18.5 5.5l-1.4 1.4M6.9 17.1l-1.4 1.4" />
    </svg>
  );
}

export function IconMoon({ size, className, strokeWidth }: IconProps) {
  return (
    <svg {...strokeProps({ size, className, strokeWidth })}>
      <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z" />
    </svg>
  );
}

export function IconMonitor({ size, className, strokeWidth }: IconProps) {
  return (
    <svg {...strokeProps({ size, className, strokeWidth })}>
      <rect x="3" y="4.5" width="18" height="12" rx="2" />
      <path d="M8.5 20h7M12 16.5V20" />
    </svg>
  );
}

export function IconTrash({ size, className, strokeWidth }: IconProps) {
  return (
    <svg {...strokeProps({ size, className, strokeWidth })}>
      <path d="M4.5 7h15" />
      <path d="M9.5 7V4.8h5V7" />
      <path d="M6.5 7l.8 12a1.5 1.5 0 0 0 1.5 1.4h6.4a1.5 1.5 0 0 0 1.5-1.4l.8-12" />
      <path d="M10.2 11v5.5M13.8 11v5.5" />
    </svg>
  );
}

export function IconStar({ size, className }: IconProps) {
  return (
    <svg
      width={size ?? 12}
      height={size ?? 12}
      viewBox="0 0 24 24"
      fill="currentColor"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <path d="M12 3.2l2.65 5.6 6.05.8-4.45 4.2 1.12 6.02L12 16.9l-5.37 2.92L7.75 13.8 3.3 9.6l6.05-.8L12 3.2z" />
    </svg>
  );
}

export function IconEye({ size, className, strokeWidth }: IconProps) {
  return (
    <svg {...strokeProps({ size, className, strokeWidth })}>
      <path d="M2.5 12S6 5.8 12 5.8 21.5 12 21.5 12 18 18.2 12 18.2 2.5 12 2.5 12z" />
      <circle cx="12" cy="12" r="2.8" />
    </svg>
  );
}

export function IconEyeOff({ size, className, strokeWidth }: IconProps) {
  return (
    <svg {...strokeProps({ size, className, strokeWidth })}>
      <path d="M3 3l18 18" />
      <path d="M10.6 6.1A9.8 9.8 0 0 1 12 6c6 0 9.5 6 9.5 6a16.6 16.6 0 0 1-3.1 3.7" />
      <path d="M6.4 6.9A16.4 16.4 0 0 0 2.5 12S6 18 12 18a9.6 9.6 0 0 0 4-.9" />
      <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
    </svg>
  );
}

/** GitHub 标志（实心） */
export function IconGitHub({ size = 16, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <path d="M12 2C6.48 2 2 6.58 2 12.26c0 4.53 2.87 8.37 6.84 9.73.5.1.68-.22.68-.49 0-.24-.01-1.04-.01-1.89-2.78.62-3.37-1.21-3.37-1.21-.45-1.18-1.11-1.5-1.11-1.5-.91-.63.07-.62.07-.62 1 .07 1.53 1.05 1.53 1.05.89 1.57 2.34 1.12 2.91.85.09-.66.35-1.12.63-1.38-2.22-.26-4.56-1.14-4.56-5.07 0-1.12.39-2.03 1.03-2.75-.1-.26-.45-1.3.1-2.71 0 0 .84-.28 2.75 1.05a9.28 9.28 0 0 1 5.01 0c1.91-1.33 2.75-1.05 2.75-1.05.55 1.41.2 2.45.1 2.71.64.72 1.03 1.63 1.03 2.75 0 3.94-2.34 4.8-4.57 5.06.36.32.68.94.68 1.9 0 1.38-.01 2.48-.01 2.82 0 .27.18.6.69.49A10.03 10.03 0 0 0 22 12.26C22 6.58 17.52 2 12 2z" />
    </svg>
  );
}
