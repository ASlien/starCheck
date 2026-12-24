import { useEffect, useState } from 'react';
import { copyText, useAuth } from '@/hooks';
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
    if (ok) ui.showToast('授权码已复制', 'success');
    else ui.showToast('复制失败，请手动选择授权码复制', 'error');
  };

  const handleRestart = async () => {
    auth.cancelDeviceFlow();
    auth.clearAuthError();
    await auth.startDeviceFlow();
  };

  return (
    <div className="device-panel" data-testid="device-panel">
      <p className="device-label">在 GitHub 输入以下授权码</p>
      <button
        type="button"
        className="device-code-btn"
        data-testid="device-code"
        title="点击复制授权码"
        aria-label={`授权码 ${code.userCode}，点击复制`}
        onClick={() => void handleCopy()}
      >
        <span className="device-code-text">{code.userCode}</span>
      </button>
      <div className="device-copy-row">
        <button type="button" className="btn btn--secondary device-copy" onClick={() => void handleCopy()}>
          <IconCopy size={15} />
          <span>复制授权码</span>
        </button>
      </div>
      <button
        type="button"
        className="btn btn--primary device-open"
        data-testid="open-verification-button"
        onClick={() => void auth.openVerificationPage()}
      >
        <span>打开 GitHub 授权页</span>
        <IconExternal size={15} />
      </button>
      <div className="device-status">
        {expiredLocally ? (
          <span className="device-status-expired">
            <IconAlertCircle size={13} />
            <span>授权码已过期，请重新获取</span>
          </span>
        ) : (
          <span className="device-status-waiting">
            <Spinner size={12} />
            <span>等待授权确认…</span>
          </span>
        )}
        {hasExpiry ? (
          <span
            className={`device-countdown${expiredLocally ? ' is-expired' : ''}`}
            aria-label={`授权码 ${remaining} 秒后失效`}
          >
            {formatCountdown(remaining)} 后失效
          </span>
        ) : null}
      </div>
      <div className="device-footer">
        {expiredLocally ? (
          <button type="button" className="btn btn--text" onClick={() => void handleRestart()}>
            重新获取授权码
          </button>
        ) : null}
        <button type="button" className="btn btn--text" data-testid="cancel-device-flow" onClick={auth.cancelDeviceFlow}>
          取消
        </button>
      </div>
      <p className="device-hint">授权页由系统浏览器打开；授权完成后会自动进入控制台，无需手动刷新。</p>
    </div>
  );
}
