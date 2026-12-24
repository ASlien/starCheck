import type { CSSProperties } from 'react';

export interface SpinnerProps {
  size?: number;
  className?: string;
}

/** 旋转指示器：颜色继承 currentColor；reduced-motion 下转为静态提示。 */
export function Spinner({ size = 14, className }: SpinnerProps) {
  const style: CSSProperties = {
    width: size,
    height: size,
    borderWidth: size <= 12 ? 1.5 : 2,
  };
  return <span className={`spinner${className ? ` ${className}` : ''}`} style={style} aria-hidden="true" />;
}
