import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { errorMessage, t, useAuth, useSettings } from '@/hooks';
import { OrbitMark } from '@/assets/brand';
import { IconAlertCircle, IconChevronDown, IconExternal, IconGitHub, IconX } from '@/assets/icons';
import { Spinner } from '@/components/Spinner';
import { useUi } from '@/components/UiContext';
import { AUTH_PAT_ONLY } from '@/lib/platform';
import { DeviceCodePanel } from './DeviceCodePanel';
import { PatLoginForm } from './PatLoginForm';

type Attempt = 'oauth' | 'pat' | null;

const DOCS_DEVICE_FLOW_URL =
  'https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps';
const GITHUB_OAUTH_APPS_URL = 'https://github.com/settings/developers';

/**
 * 登录页（PRD §9.5 / §5.1 / §5.2）：
 * 品牌区 → 登录卡片（主路径设备码 / 备用 PAT / 内联 Client ID 配置）→ 卡片底注 → 页脚链接。
 * auth.status ∈ signed_out / device_pending / pat_verifying 时渲染。
 */
export function LoginScreen() {
  const auth = useAuth();
  const settings = useSettings();
  const ui = useUi();

  const [lastAttempt, setLastAttempt] = useState<Attempt>(null);
  const [configOpen, setConfigOpen] = useState(false);
  const [clientDraft, setClientDraft] = useState('');
  const [clientError, setClientError] = useState<string | null>(null);
  const [savingClient, setSavingClient] = useState(false);
  const [patOpen, setPatOpen] = useState(AUTH_PAT_ONLY);

  const hasClientId = settings.effectiveClientId.trim() !== '';
  const isPending = auth.status === 'device_pending';
  const isPatVerifying = auth.status === 'pat_verifying';

  const oauthError = lastAttempt === 'pat' ? null : auth.authError;

  // 后端若仍返回 NO_CLIENT_ID（环境变量/存储竞态），展开内联配置避免死路
  useEffect(() => {
    if (auth.authError?.code === 'NO_CLIENT_ID') {
      setClientDraft(settings.settings.clientId);
      setConfigOpen(true);
    }
  }, [auth.authError, settings.settings.clientId]);

  const handleOAuthClick = async () => {
    if (isPending || isPatVerifying) return;
    setLastAttempt('oauth');
    auth.clearAuthError();
    if (!hasClientId) {
      setClientDraft(settings.settings.clientId);
      setClientError(null);
      setConfigOpen(true);
      return;
    }
    setConfigOpen(false);
    await auth.startDeviceFlow();
  };

  const handleSaveClient = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (savingClient) return;
    const trimmed = clientDraft.trim();
    if (trimmed === '') {
      setClientError(t('auth.clientIdRequired'));
      return;
    }
    setSavingClient(true);
    setClientError(null);
    try {
      await settings.updateSettings({ clientId: trimmed });
      setConfigOpen(false);
      setLastAttempt('oauth');
      ui.showToast(t('auth.clientIdSaved'), 'success');
      await auth.startDeviceFlow();
    } finally {
      setSavingClient(false);
    }
  };

  const handleTogglePat = () => {
    if (patOpen) {
      setPatOpen(false);
      return;
    }
    setPatOpen(true);
    setLastAttempt(null);
    auth.clearAuthError();
    setConfigOpen(false);
    setClientError(null);
  };

  const handlePatBeforeSubmit = () => {
    setLastAttempt('pat');
    auth.clearAuthError();
  };

  const oauthLabel =
    oauthError?.code === 'AUTH_EXPIRED'
      ? t('auth.oauthRestartCode')
      : oauthError?.code === 'AUTH_DENIED'
        ? t('auth.oauthRestartLogin')
        : t('auth.oauthLogin');

  return (
    <div className="login-page" data-testid="login-page">
      <div className="login-bg" aria-hidden="true">
        <div className="login-stars" />
        <div className="login-rings">
          <span className="login-ring login-ring--outer" />
          <span className="login-ring login-ring--mid" />
          <span className="login-ring login-ring--inner" />
        </div>
      </div>

      <div className="login-content">
        <header className="login-brand">
          <div className="login-brand-mark" aria-hidden="true">
            <OrbitMark size={38} />
          </div>
          <h1 className="login-brand-title">starCheck</h1>
          <p className="login-brand-sub">{t('auth.brandSub')}</p>
        </header>

        {auth.expiredNotice ? (
          <div className="login-expired" role="alert" data-testid="expired-notice">
            <IconAlertCircle size={16} />
            <span className="login-expired-text">{t('auth.expiredNotice')}</span>
            <button
              type="button"
              className="btn-banner-icon"
              aria-label={t('auth.dismissExpired')}
              onClick={auth.dismissExpiredNotice}
            >
              <IconX size={14} />
            </button>
          </div>
        ) : null}

        {AUTH_PAT_ONLY ? (
          <section className="login-card" aria-label={t('common.login')} data-testid="login-card">
            <div className="login-card-head">
              <h2 className="login-card-title">{t('auth.patOnlyTitle')}</h2>
              <p className="login-card-desc">{t('auth.patOnlyDesc')}</p>
            </div>
            <PatLoginForm
              error={auth.authError}
              onBeforeSubmit={() => {
                setLastAttempt('pat');
                auth.clearAuthError();
              }}
            />
          </section>
        ) : (
        <section className="login-card" aria-label={t('common.login')} data-testid="login-card">
          {isPending ? (
            <>
              <div className="login-card-head">
                <h2 className="login-card-title">{t('auth.deviceTitle')}</h2>
                <p className="login-card-desc">{t('auth.deviceDesc')}</p>
              </div>
              <DeviceCodePanel />
            </>
          ) : (
            <>
              <div className="login-card-head">
                <h2 className="login-card-title">{t('auth.loginTitle')}</h2>
                <p className="login-card-desc">{t('auth.loginDesc')}</p>
              </div>

              {!isPatVerifying ? (
                <>
                  {oauthError ? (
                    <div className="login-alert" role="alert" data-testid="login-error">
                      <span className="login-alert-icon">
                        <IconAlertCircle size={16} />
                      </span>
                      <div className="login-alert-body">
                        <p className="login-alert-message">{errorMessage(oauthError)}</p>
                        {oauthError.code === 'DEVICE_FLOW_DISABLED' ? (
                          <p className="login-alert-hint">{t('auth.deviceFlowHint')}</p>
                        ) : null}
                        {oauthError.code === 'INVALID_CLIENT_ID' ? (
                          <p className="login-alert-hint">{t('auth.invalidClientHint')}</p>
                        ) : null}
                        {oauthError.code === 'NO_CLIENT_ID' || oauthError.code === 'INVALID_CLIENT_ID' || oauthError.code === 'DEVICE_FLOW_DISABLED' ? (
                          <div className="login-alert-actions">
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
                              onClick={() => {
                                setClientDraft(settings.settings.clientId);
                                setClientError(null);
                                setConfigOpen(true);
                              }}
                            >
                              {t('auth.editClientId')}
                            </button>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  ) : null}

                  {configOpen ? (
                    <div className="client-config" data-testid="client-config">
                      <p className="client-config-title">{t('auth.configTitle')}</p>
                      <p className="client-config-desc">{t('auth.configDesc')}</p>
                      <form className="client-config-form" onSubmit={(event) => void handleSaveClient(event)} noValidate>
                        <div>
                          <label htmlFor="login-client-id" className="field-label">
                            OAuth Client ID
                          </label>
                          <input
                            id="login-client-id"
                            className="input input--mono"
                            data-testid="client-id-input"
                            value={clientDraft}
                            onChange={(event) => {
                              setClientDraft(event.target.value);
                              if (clientError) setClientError(null);
                            }}
                            placeholder={t('auth.clientIdPlaceholder')}
                            autoComplete="off"
                            autoCapitalize="off"
                            spellCheck={false}
                            disabled={savingClient}
                            aria-invalid={clientError ? true : undefined}
                            aria-describedby={clientError ? 'login-client-error' : undefined}
                          />
                          {clientError ? (
                            <p id="login-client-error" className="field-error" role="alert">
                              {clientError}
                            </p>
                          ) : null}
                        </div>
                        <div className="client-config-actions">
                          <button
                            type="submit"
                            className="btn btn--primary"
                            data-testid="client-id-save"
                            disabled={savingClient || clientDraft.trim() === ''}
                            aria-busy={savingClient || undefined}
                          >
                            {savingClient ? (
                              <>
                                <Spinner size={12} />
                                <span>{t('common.saving')}</span>
                              </>
                            ) : (
                              t('auth.saveAndContinue')
                            )}
                          </button>
                          <button
                            type="button"
                            className="btn btn--text"
                            onClick={() => {
                              setConfigOpen(false);
                              setClientError(null);
                            }}
                            disabled={savingClient}
                          >
                            {t('auth.back')}
                          </button>
                        </div>
                      </form>
                      <ol className="client-config-steps">
                        <li>
                          {t('auth.configStep1', { link: t('auth.configStep1Link') })}
                        </li>
                        <li>
                          {t('auth.configStep2', { flag: 'Enable Device Flow' })}
                        </li>
                        <li>
                          {t('auth.configStep3', { field: 'Client ID' })}
                        </li>
                      </ol>
                      <div className="client-config-links">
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
                        <button type="button" className="link-btn" onClick={() => ui.openSettings('auth')}>
                          {t('auth.configureInSettings')}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="btn btn--primary login-oauth-btn"
                      data-testid="login-oauth-button"
                      onClick={() => void handleOAuthClick()}
                    >
                      <IconGitHub size={17} />
                      <span>{oauthLabel}</span>
                    </button>
                  )}
                </>
              ) : null}

              <div className="login-alt">
                <button
                  type="button"
                  className="disclosure-btn"
                  aria-expanded={patOpen || isPatVerifying}
                  aria-controls="pat-panel"
                  onClick={handleTogglePat}
                >
                  <IconChevronDown
                    size={14}
                    className={`disclosure-chevron${patOpen || isPatVerifying ? ' is-open' : ''}`}
                  />
                  <span>
                    {patOpen || isPatVerifying ? t('auth.patToggleOpen') : t('auth.patToggleClosed')}
                  </span>
                </button>
                {patOpen || isPatVerifying ? (
                  <div id="pat-panel">
                    <PatLoginForm
                      error={lastAttempt === 'pat' ? auth.authError : null}
                      onBeforeSubmit={handlePatBeforeSubmit}
                    />
                  </div>
                ) : null}
              </div>
            </>
          )}
        </section>
        )}

        <p className="login-note">{t('auth.note')}</p>

        <nav className="login-footer" aria-label={t('auth.footerAria')}>
          {AUTH_PAT_ONLY ? (
            <button
              type="button"
              className="link-btn"
              onClick={() => void ui.openExternal('https://github.com/settings/tokens')}
            >
              {t('auth.generatePat')}
            </button>
          ) : (
            <button type="button" className="link-btn" onClick={() => ui.openSettings('auth')}>
              {t('auth.configOAuthFooter')}
            </button>
          )}
          <button type="button" className="link-btn" onClick={() => ui.openSettings('appearance')}>
            {t('common.appearance')}
          </button>
          <button type="button" className="link-btn" onClick={() => ui.openSettings('about')}>
            {t('common.about')}
          </button>
        </nav>
      </div>
    </div>
  );
}
