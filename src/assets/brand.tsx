import type { IconProps } from './icons';

/**
 * 品牌标识：轨道环 + 星核（starCheck，小写 s 大写 C）。
 * 仅作低对比装饰与品牌识别，不承载数据语义。
 */
export function OrbitMark({ size = 20, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="12" cy="12" r="9.25" stroke="currentColor" strokeOpacity="0.28" strokeWidth="1" />
      <ellipse
        cx="12"
        cy="12"
        rx="9.25"
        ry="4"
        stroke="currentColor"
        strokeOpacity="0.55"
        strokeWidth="1"
        transform="rotate(-24 12 12)"
      />
      <path
        d="M12 7.3l1.32 3.12 3.3.76-3.3.76L12 15.06l-1.32-3.12-3.3-.76 3.3-.76L12 7.3z"
        fill="currentColor"
      />
    </svg>
  );
}

/** 空状态 / 错误状态的轨道星图 */
export function EmptyOrbit({ size = 112, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      fill="none"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="60" cy="60" r="54" stroke="currentColor" strokeOpacity="0.2" strokeWidth="1" strokeDasharray="2 6" />
      <circle cx="60" cy="60" r="38" stroke="currentColor" strokeOpacity="0.28" strokeWidth="1" />
      <ellipse
        cx="60"
        cy="60"
        rx="54"
        ry="20"
        stroke="currentColor"
        strokeOpacity="0.42"
        strokeWidth="1"
        transform="rotate(-24 60 60)"
      />
      <path
        d="M60 42l4.4 10.4L75 54l-8.2 7 2.3 11.2L60 66.5l-9.1 5.7L53.2 61 45 54l10.6-1.6L60 42z"
        stroke="currentColor"
        strokeOpacity="0.75"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <circle cx="104" cy="42" r="2" fill="currentColor" fillOpacity="0.6" />
      <circle cx="22" cy="76" r="1.5" fill="currentColor" fillOpacity="0.45" />
      <circle cx="82" cy="96" r="1.2" fill="currentColor" fillOpacity="0.4" />
    </svg>
  );
}
