import { useEffect, useState } from 'react';
import { useAuth, useSettings } from '@/hooks';
import { truncate } from '@/lib/format';
import { AUTH_PAT_ONLY } from '@/lib/platform';
import { IconExternal } from '@/assets/icons';
import { Spinner } from '@/components/Spinner';
import { useUi } from '@/components/UiContext';

const GITHUB_TOKENS_URL = 'https://github.com/settings/tokens';
const GITHUB_OAUTH_APPS_URL = 'https://github.com/settings/developers';
const DOCS_DEVICE_FLOW_URL =
  'https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps';

const SOURCE_LABELS: Record<'settings' | 'env' | 'none', string> = {
  settings: '自定义 Client ID',
  env: '构建内置 Client ID',
  none: '未配置',
};

/** 设置面板 · 授权（登录前/后都可用）：OAuth Client ID 覆盖、说明、重新授权入口 */
export function AuthSection({ onRequestLogout }: { onRequestLogout: () => void }) {
  const auth = useAuth();
  const settings = useSettings();
  const ui = useUi();
  const savedClientId = settings.settings.clientId;

  const [draft, setDraft] = useState(savedClientId);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraft(savedClientId);
  }, [savedClientId]);

  const isAuthed = auth.status === 'signed_in' || auth.status === 'offline_signed_in';
  const dirty = draft.trim() !== savedClientId.trim();
  const sourceLabel = SOURCE_LABELS[settings.clientIdSource];

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const next = draft.trim();
      await settings.updateSettings({ clientId: next });
      setDraft(next);
      ui.showToast(next === '' ? '已清除自定义 Client ID' : 'Client ID 已保存', 'success');
    } catch {
      ui.showToast('保存失败，请重试', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleClear = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await settings.updateSettings({ clientId: '' });
      setDraft('');
      ui.showToast('已清除自定义 Client ID', 'success');
    } catch {
      ui.showToast('保存失败，请重试', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="settings-section" id="settings-section-auth" aria-labelledby="settings-auth-title">
      <h3 className="settings-section-title" id="settings-auth-title">
        {AUTH_PAT_ONLY ? '授权（Token）' : '授权'}
      </h3>

      {AUTH_PAT_ONLY ? (
        <div className="setting-block">
          <p className="setting-hint">
            Windows 客户端只使用 GitHub Personal Access Token（授权码）登录，不使用 OAuth 设备码。Token 经系统加密后仅保存在本机，
            仅申请 <code className="mono">read:user</code> 权限，用于读取你的公开资料与已 Star 仓库的 Release。
          </p>
          <div className="auth-help-links">
            <button
              type="button"
              className="link-btn"
              onClick={() => void ui.openExternal(GITHUB_TOKENS_URL)}
            >
              打开 GitHub Token 设置
              <IconExternal size={12} />
            </button>
          </div>
        </div>
      ) : (
      <>
      <div className="setting-block">
        <label htmlFor="settings-client-id" className="field-label">
          OAuth Client ID
        </label>
        <input
          id="settings-client-id"
          className="input input--mono"
          data-testid="settings-client-id-input"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="留空则使用构建内置 Client ID"
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          disabled={saving}
        />
        <div className="client-id-actions">
          <button
            type="button"
            className="btn btn--primary btn--sm"
            data-testid="settings-client-id-save"
            disabled={saving || !dirty}
            aria-busy={saving || undefined}
            onClick={() => void handleSave()}
          >
            {saving ? (
              <>
                <Spinner size={12} />
                <span>保存中…</span>
              </>
            ) : (
              '保存'
            )}
          </button>
          <button
            type="button"
            className="btn btn--text btn--sm"
            data-testid="settings-client-id-clear"
            disabled={saving || (draft.trim() === '' && savedClientId === '')}
            onClick={() => void handleClear()}
          >
            清除
          </button>
          <span className="client-id-current">
            当前生效：<strong>{sourceLabel}</strong>
            {settings.effectiveClientId ? (
              <span className="mono client-id-value" title={settings.effectiveClientId}>
                {truncate(settings.effectiveClientId, 18)}
              </span>
            ) : null}
          </span>
        </div>
        {settings.clientIdSource === 'none' ? (
          <p className="setting-hint setting-hint--warn">
            尚未配置 Client ID：设备码登录需先配置并启用 Device Flow；也可在登录页改用 Personal Access Token。
          </p>
        ) : null}
      </div>

      <div className="auth-help">
        <p className="auth-help-title">如何配置 OAuth Client ID</p>
        <ol className="auth-steps">
          <li>
            在 GitHub 打开「Settings → Developer settings → OAuth Apps」，点击 <strong>New OAuth App</strong>{' '}
            新建应用（回调地址可留空）。
          </li>
          <li>
            进入该 OAuth App 设置，勾选 <strong>Enable Device Flow</strong> 并保存。
          </li>
          <li>
            复制页面上的 <strong>Client ID</strong> 填入上方并保存；starCheck 仅申请{' '}
            <code className="mono">read:user</code>，不会写入任何数据。
          </li>
        </ol>
        <div className="auth-help-links">
          <button
            type="button"
            className="link-btn"
            onClick={() => void ui.openExternal(GITHUB_OAUTH_APPS_URL)}
          >
            打开 GitHub OAuth Apps
            <IconExternal size={12} />
          </button>
          <button
            type="button"
            className="link-btn"
            onClick={() => void ui.openExternal(DOCS_DEVICE_FLOW_URL)}
          >
            Device Flow 官方说明
            <IconExternal size={12} />
          </button>
        </div>
      </div>

      </>
      )}

      {isAuthed ? (
        <button
          type="button"
          className="btn btn--secondary auth-reauth-btn"
          data-testid="reauth-button"
          onClick={onRequestLogout}
        >
          重新授权（退出并清除后重新登录）
        </button>
      ) : null}
    </section>
  );
}
