import { useEffect, useState } from 'react';
import { copyText, t, useAuth } from '@/hooks';
import { formatCountdown } from '@/lib/format';
import { IconAlertCircle, IconCopy, IconExternal } from '@/assets/icons';
import { Spinner } from '@/components/Spinner';
import { useUi } from '@/components/UiContext';

/**
 * 设备码授权面板（登录页内的状态，PRD §9.5）：
 * 大号等宽 user_code（整框可复制）+「复制授权码」（copyText）+「打开 GitHub 授权页」+
 * 等待状态 + mm:ss 倒计时 + 过期本地提示 + 取消。
 */
export function DeviceCodePanel() {
  const auth = useAuth();
  const ui = useUi();
  const code = auth.deviceCode;
  const expiresAt = auth.deviceExpiresAt;
  const expiresMs = typeof expiresAt === 'string' ? Date.parse(expiresAt) : Number.NaN;
  const hasExpiry = Number.isFinite(expiresMs);

  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [expiresAt]);

  if (!code) return null;

  const remaining = hasExpiry ? Math.max(0, Math.floor((expiresMs - nowMs) / 1000)) : 0;
  const expiredLocally = hasExpiry && remaining <= 0;

  const handleCopy = async () => {
    const ok = await copyText(code.userCode);
    if (ok) ui.showToast(t('auth.codeCopied'), 'success');
    else ui.showToast(t('auth.copyFailed'), 'error');
  };

  const handleRestart = async () => {
    auth.cancelDeviceFlow();
    auth.clearAuthError();
    await auth.startDeviceFlow();
  };

  return (
    <div className="device-panel" data-testid="device-panel">
      <p className="device-label">{t('auth.enterCode')}</p>
      <button
        type="button"
        className="device-code-btn"
        data-testid="device-code"
        title={t('auth.copyCodeTitle')}
        aria-label={t('auth.copyCodeAria', { code: code.userCode })}
        onClick={() => void handleCopy()}
      >
        <span className="device-code-text">{code.userCode}</span>
      </button>
      <div className="device-copy-row">
        <button type="button" className="btn btn--secondary device-copy" onClick={() => void handleCopy()}>
          <IconCopy size={15} />
          <span>{t('auth.copyCode')}</span>
        </button>
      </div>
      <button
        type="button"
        className="btn btn--primary device-open"
        data-testid="open-verification-button"
        onClick={() => void auth.openVerificationPage()}
      >
        <span>{t('auth.openVerification')}</span>
        <IconExternal size={15} />
      </button>
      <div className="device-status">
        {expiredLocally ? (
          <span className="device-status-expired">
            <IconAlertCircle size={13} />
            <span>{t('auth.codeExpired')}</span>
          </span>
        ) : (
          <span className="device-status-waiting">
            <Spinner size={12} />
            <span>{t('auth.waiting')}</span>
          </span>
        )}
        {hasExpiry ? (
          <span
            className={`device-countdown${expiredLocally ? ' is-expired' : ''}`}
            aria-label={t('auth.expiresInAria', { seconds: remaining })}
          >
            {t('auth.expiresIn', { time: formatCountdown(remaining) })}
          </span>
        ) : null}
      </div>
      <div className="device-footer">
        {expiredLocally ? (
          <button type="button" className="btn btn--text" onClick={() => void handleRestart()}>
            {t('auth.restartCode')}
          </button>
        ) : null}
        <button type="button" className="btn btn--text" data-testid="cancel-device-flow" onClick={auth.cancelDeviceFlow}>
          {t('common.cancel')}
        </button>
      </div>
      <p className="device-hint">{t('auth.deviceHint')}</p>
    </div>
  );
}
