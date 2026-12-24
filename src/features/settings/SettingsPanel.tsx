import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '@/hooks';
import { IconX } from '@/assets/icons';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { useFocusTrap, useOverlayLayer, useScrollLock } from '@/components/overlay';
import { useMediaQuery } from '@/components/useMediaQuery';
import { useUi } from '@/components/UiContext';
import { AUTH_PAT_ONLY } from '@/lib/platform';
import { AccountSection } from './AccountSection';
import { AuthSection } from './AuthSection';
import { SyncSection } from './SyncSection';
import { AppearanceSection } from './AppearanceSection';
import { AboutSection } from './AboutSection';

/**
 * 设置面板（PRD §9.5）：
 * 桌面右侧抽屉 420px 全高；移动全屏底部 sheet（顶圆角 18、92vh、从底部滑入）。
 * 分区：账号（仅登录后）/ 授权 / 同步（仅登录后）/ 外观 / 关于。
 * 遮罩点击关闭；Esc / Android 返回键关闭最顶层（确认弹窗打开时先关确认弹窗）。
 */
export function SettingsPanel() {
  const auth = useAuth();
  const ui = useUi();
  const isMobile = useMediaQuery('(max-width: 639px)');
  const { settingsOpen, settingsSection, closeSettings } = ui;

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const isAuthed = auth.status === 'signed_in' || auth.status === 'offline_signed_in';
  const panelRef = useRef<HTMLElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const wasAuthedRef = useRef(isAuthed);

  useOverlayLayer(settingsOpen, closeSettings);
  useFocusTrap(settingsOpen, panelRef, closeBtnRef);
  useScrollLock(settingsOpen);

  // 会话过期 / 退出导致登出：自动收起面板与确认弹窗
  useEffect(() => {
    if (wasAuthedRef.current && !isAuthed) {
      setConfirmOpen(false);
      closeSettings();
    }
    wasAuthedRef.current = isAuthed;
  }, [isAuthed, closeSettings]);

  // 由登录页指定分区打开时滚动到对应分区
  useEffect(() => {
    if (!settingsOpen || !settingsSection) return;
    const timer = window.setTimeout(() => {
      const el = document.getElementById(`settings-section-${settingsSection}`);
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ block: 'start' });
      }
    }, 40);
    return () => window.clearTimeout(timer);
  }, [settingsOpen, settingsSection]);

  const handleConfirmSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await auth.signOut();
      setConfirmOpen(false);
      closeSettings();
      ui.showToast('已退出登录并清除本机账号数据', 'success');
    } finally {
      setSigningOut(false);
    }
  };

  if (typeof document === 'undefined') return null;

  const login = auth.profile?.login ?? auth.session?.login ?? '';

  const drawer = (
    <div
      className="overlay settings-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) closeSettings();
      }}
    >
      <aside
        ref={panelRef}
        className={`settings-panel${isMobile ? ' settings-panel--sheet' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        tabIndex={-1}
        data-testid="settings-panel"
      >
        {isMobile ? <div className="sheet-handle" aria-hidden="true" /> : null}
        <div className="settings-header">
          <h2 id="settings-title" className="settings-title">
            设置
          </h2>
          <button
            ref={closeBtnRef}
            type="button"
            className="icon-btn settings-close"
            aria-label="关闭设置"
            data-testid="settings-close"
            onClick={closeSettings}
          >
            <IconX size={19} />
          </button>
        </div>
        <div className="settings-body">
          {isAuthed ? <AccountSection onRequestLogout={() => setConfirmOpen(true)} /> : null}
          <AuthSection onRequestLogout={() => setConfirmOpen(true)} />
          {isAuthed ? <SyncSection /> : null}
          <AppearanceSection />
          <AboutSection />
        </div>
      </aside>
    </div>
  );

  return (
    <>
      {settingsOpen ? createPortal(drawer, document.body) : null}
      <ConfirmDialog
        open={confirmOpen}
        title="退出登录并清除数据？"
        description={
          <>
            将退出 <strong className="mono">@{login}</strong>{' '}
            并清除本机保存的仓库列表、版本基线与分类修改、登录凭据。设备级设置（主题、同步间隔、包含测试版{AUTH_PAT_ONLY ? '' : '、Client ID'}）会保留。
          </>
        }
        confirmLabel="退出并清除"
        cancelLabel="取消"
        busyLabel="退出中…"
        tone="danger"
        testId="logout-confirm"
        onCancel={() => setConfirmOpen(false)}
        onConfirm={handleConfirmSignOut}
      />
    </>
  );
}
