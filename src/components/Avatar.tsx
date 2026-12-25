import { useEffect, useState } from 'react';
import { avatarInitial } from '@/lib/format';
import { t } from '@/hooks';

export interface AvatarProps {
  src?: string | null;
  login: string;
  size?: number;
  className?: string;
}

/** 用户头像：加载失败回退为 login 首字母圆形占位（N15）。 */
export function Avatar({ src, login, size = 28, className }: AvatarProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const useImage = typeof src === 'string' && src.trim() !== '' && !failed;
  const initial = avatarInitial(login);

  return (
    <span
      className={`avatar${className ? ` ${className}` : ''}`}
      style={{ width: size, height: size }}
    >
      {useImage ? (
        <img
          className="avatar-img"
          src={src ?? ''}
          alt={t('tooltip.avatarAlt', { login })}
          width={size}
          height={size}
          draggable={false}
          onError={() => setFailed(true)}
        />
      ) : (
        <span className="avatar-initial" style={{ fontSize: Math.round(size * 0.44) }} aria-hidden="true">
          {initial}
        </span>
      )}
    </span>
  );
}
