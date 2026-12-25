import { useEffect, useState } from 'react';
import { t, useAuth, useSettings } from '@/hooks';
import { truncate } from '@/lib/format';
import { AUTH_PAT_ONLY } from '@/lib/platform';
import { IconExternal } from '@/assets/icons';
import { Spinner } from '@/components/Spinner';
import { useUi } from '@/components/UiContext';

const GITHUB_TOKENS_URL = 'https://github.com/settings/tokens';
const GITHUB_OAUTH_APPS_URL = 'https://github.com/settings/developers';
const DOCS_DEVICE_FLOW_URL =
  'https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps';

const SOURCE_KEYS: Record<'settings' | 'env' | 'none', 'settings.sourceSettings' | 'settings.sourceEnv' | 'settings.sourceNone'> = {
  settings: 'settings.sourceSettings',
  env: 'settings.sourceEnv',
  none: 'settings.sourceNone',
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
  const sourceLabel = t(SOURCE_KEYS[settings.clientIdSource]);

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const next = draft.trim();
      await settings.updateSettings({ clientId: next });
      setDraft(next);
      ui.showToast(next === '' ? t('settings.clientIdCleared') : t('auth.clientIdSaved'), 'success');
    } catch {
      ui.showToast(t('console.saveFailed'), 'error');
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
      ui.showToast(t('settings.clientIdCleared'), 'success');
    } catch {
      ui.showToast(t('console.saveFailed'), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="settings-section" id="settings-section-auth" aria-labelledby="settings-auth-title">
      <h3 className="settings-section-title" id="settings-auth-title">
        {AUTH_PAT_ONLY ? t('settings.authToken') : t('settings.auth')}
      </h3>

      {AUTH_PAT_ONLY ? (
        <div className="setting-block">
          <p className="setting-hint">
            {t('settings.authPatOnlyHint', { scope: 'read:user' })}
          </p>
          <div className="auth-help-links">
            <button
              type="button"
              className="link-btn"
              onClick={() => void ui.openExternal(GITHUB_TOKENS_URL)}
            >
              {t('settings.openTokenSettings')}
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
          placeholder={t('settings.clientIdPlaceholder')}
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
                <span>{t('common.saving')}</span>
              </>
            ) : (
              t('common.save')
            )}
          </button>
          <button
            type="button"
            className="btn btn--text btn--sm"
            data-testid="settings-client-id-clear"
            disabled={saving || (draft.trim() === '' && savedClientId === '')}
            onClick={() => void handleClear()}
          >
            {t('settings.clear')}
          </button>
          <span className="client-id-current">
            {t('settings.currentEffective')}<strong>{sourceLabel}</strong>
            {settings.effectiveClientId ? (
              <span className="mono client-id-value" title={settings.effectiveClientId}>
                {truncate(settings.effectiveClientId, 18)}
              </span>
            ) : null}
          </span>
        </div>
        {settings.clientIdSource === 'none' ? (
          <p className="setting-hint setting-hint--warn">
            {t('settings.noClientIdHint')}
          </p>
        ) : null}
      </div>

      <div className="auth-help">
        <p className="auth-help-title">{t('settings.howToConfigOAuth')}</p>
        <ol className="auth-steps">
          <li>
            {t('settings.oauthStep1', { link: t('settings.oauthStep1Link') })}
          </li>
          <li>
            {t('settings.oauthStep2', { flag: 'Enable Device Flow' })}
          </li>
          <li>
            {t('settings.oauthStep3', { field: 'Client ID', scope: 'read:user' })}
          </li>
        </ol>
        <div className="auth-help-links">
          <button
            type="button"
            className="link-btn"
            onClick={() => void ui.openExternal(GITHUB_OAUTH_APPS_URL)}
          >
            {t('auth.openOAuthApps')}
            <IconExternal size={12} />
          </button>
          <button
            type="button"
            className="link-btn"
            onClick={() => void ui.openExternal(DOCS_DEVICE_FLOW_URL)}
          >
            {t('auth.docsDeviceFlow')}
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
          {t('settings.reauth')}
        </button>
      ) : null}
    </section>
  );
}
