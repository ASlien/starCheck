import { useId } from 'react';
import type { IconProps } from './icons';

/**
 * 品牌标识：01「轨道星徽」全彩定稿（星云紫轨道 + 金黄五角星），
 * 与 resources/icon.svg / build/icon.png 视觉一致；仅作品牌识别，不承载数据语义。
 * 渐变 id 使用 React useId() 生成每实例唯一前缀，避免顶栏/关于/启动页/登录页同页多实例
 * 出现重复 id 导致 url(#...) 解析冲突或变黑；清洗冒号以保证 url(#...) 稳定解析。
 */
export function OrbitMark({ size = 20, className }: IconProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const bgId = `sc-brand-bg-${uid}`;
  const orbitId = `sc-brand-orbit-${uid}`;
  const goldId = `sc-brand-gold-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 512 512"
      fill="none"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <radialGradient id={bgId} cx="50%" cy="36%" r="72%">
          <stop offset="0" stopColor="#13263D" />
          <stop offset="1" stopColor="#070B14" />
        </radialGradient>
        <linearGradient id={orbitId} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#7E56D8" />
          <stop offset="0.5" stopColor="#B98CFF" />
          <stop offset="1" stopColor="#D4B6FF" />
        </linearGradient>
        <linearGradient id={goldId} x1="0.15" y1="0" x2="0.85" y2="1">
          <stop offset="0" stopColor="#FFF0A8" />
          <stop offset="0.5" stopColor="#FFC21A" />
          <stop offset="1" stopColor="#F5A400" />
        </linearGradient>
      </defs>
      <rect width="512" height="512" rx="112" fill={`url(#${bgId})`} />
      <rect x="8" y="8" width="496" height="496" rx="104" fill="none" stroke="#2A2146" strokeWidth="8" />
      <ellipse
        cx="256"
        cy="256"
        rx="184"
        ry="76"
        transform="rotate(-28 256 256)"
        fill="none"
        stroke={`url(#${orbitId})`}
        strokeWidth="20"
        opacity="0.9"
      />
      <path
        d="M 256.0 102.0 L 291.27 207.46 L 402.46 208.41 L 313.06 274.54 L 346.52 380.59 L 256.0 316.0 L 165.48 380.59 L 198.94 274.54 L 109.54 208.41 L 220.73 207.46 Z"
        fill={`url(#${goldId})`}
        stroke="#070B14"
        strokeWidth="12"
        strokeLinejoin="round"
      />
      <circle cx="418" cy="169" r="27" fill="#E9EEF9" stroke="#B98CFF" strokeWidth="10" />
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
