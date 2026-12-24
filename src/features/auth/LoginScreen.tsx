import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { useAuth, useSettings } from '@/hooks';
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
      setClientError('请输入 OAuth App 的 Client ID');
      return;
    }
    setSavingClient(true);
    setClientError(null);
    try {
      await settings.updateSettings({ clientId: trimmed });
      setConfigOpen(false);
      setLastAttempt('oauth');
      ui.showToast('Client ID 已保存', 'success');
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
      ? '重新获取授权码'
      : oauthError?.code === 'AUTH_DENIED'
        ? '重新发起授权登录'
        : '使用 GitHub 授权登录';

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
          <p className="login-brand-sub">星标发布观测台 · GitHub Star 仓库发布追踪</p>
        </header>

        {auth.expiredNotice ? (
          <div className="login-expired" role="alert" data-testid="expired-notice">
            <IconAlertCircle size={16} />
            <span className="login-expired-text">登录已过期（Token 已失效或被撤销），请重新登录</span>
            <button
              type="button"
              className="btn-banner-icon"
              aria-label="关闭过期提示"
              onClick={auth.dismissExpiredNotice}
            >
              <IconX size={14} />
            </button>
          </div>
        ) : null}

        {AUTH_PAT_ONLY ? (
          <section className="login-card" aria-label="登录" data-testid="login-card">
            <div className="login-card-head">
              <h2 className="login-card-title">使用 Token 登录 starCheck</h2>
              <p className="login-card-desc">
                输入你的 GitHub Personal Access Token（授权码），仅用于读取公开资料与已 Star 仓库的 Release。
              </p>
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
        <section className="login-card" aria-label="登录" data-testid="login-card">
          {isPending ? (
            <>
              <div className="login-card-head">
                <h2 className="login-card-title">GitHub 设备授权</h2>
                <p className="login-card-desc">
                  在 GitHub 输入授权码并批准访问；starCheck 只以只读方式读取你的公开信息与已 Star 仓库。
                </p>
              </div>
              <DeviceCodePanel />
            </>
          ) : (
            <>
              <div className="login-card-head">
                <h2 className="login-card-title">登录 starCheck</h2>
                <p className="login-card-desc">使用 GitHub 账号登录，同步你已 Star 仓库的最新 Release。</p>
              </div>

              {!isPatVerifying ? (
                <>
                  {oauthError ? (
                    <div className="login-alert" role="alert" data-testid="login-error">
                      <span className="login-alert-icon">
                        <IconAlertCircle size={16} />
                      </span>
                      <div className="login-alert-body">
                        <p className="login-alert-message">{oauthError.message}</p>
                        {oauthError.code === 'DEVICE_FLOW_DISABLED' ? (
                          <p className="login-alert-hint">
                            请打开该 OAuth App 的设置，勾选「Enable Device Flow」并保存后重试。
                          </p>
                        ) : null}
                        {oauthError.code === 'INVALID_CLIENT_ID' ? (
                          <p className="login-alert-hint">
                            请确认 Client ID 与 OAuth App 页面上的 Client ID 完全一致（不要填成 Client Secret）。
                          </p>
                        ) : null}
                        {oauthError.code === 'NO_CLIENT_ID' || oauthError.code === 'INVALID_CLIENT_ID' || oauthError.code === 'DEVICE_FLOW_DISABLED' ? (
                          <div className="login-alert-actions">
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
                              onClick={() => {
                                setClientDraft(settings.settings.clientId);
                                setClientError(null);
                                setConfigOpen(true);
                              }}
                            >
                              修改 Client ID
                            </button>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  ) : null}

                  {configOpen ? (
                    <div className="client-config" data-testid="client-config">
                      <p className="client-config-title">请先配置 OAuth App Client ID</p>
                      <p className="client-config-desc">
                        设备码登录需要一个启用了 Device Flow 的 OAuth App Client ID。按下面步骤创建后填入即可继续，也可以改用 Personal Access Token。
                      </p>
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
                            placeholder="例如 Iv1.0123456789abcdef"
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
                                <span>保存中…</span>
                              </>
                            ) : (
                              '保存并继续'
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
                            返回
                          </button>
                        </div>
                      </form>
                      <ol className="client-config-steps">
                        <li>
                          在 GitHub 打开「Settings → Developer settings → OAuth Apps」，点击{' '}
                          <strong>New OAuth App</strong> 新建应用（回调地址可留空）。
                        </li>
                        <li>
                          进入该 OAuth App 的设置，勾选 <strong>Enable Device Flow</strong> 并保存。
                        </li>
                        <li>
                          复制页面上的 <strong>Client ID</strong> 填入上方并保存，随后会自动发起设备授权。
                        </li>
                      </ol>
                      <div className="client-config-links">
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
                        <button type="button" className="link-btn" onClick={() => ui.openSettings('auth')}>
                          在设置面板中配置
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
                  <span>{patOpen || isPatVerifying ? '收起 Personal Access Token' : '改用 Personal Access Token（备用）'}</span>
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

        <p className="login-note">
          仅读取你的 GitHub 公开资料、已 Star 的仓库及其 Releases，不会修改你的任何数据。
        </p>

        <nav className="login-footer" aria-label="环境与设置">
          {AUTH_PAT_ONLY ? (
            <button
              type="button"
              className="link-btn"
              onClick={() => void ui.openExternal('https://github.com/settings/tokens')}
            >
              生成 Personal Access Token
            </button>
          ) : (
            <button type="button" className="link-btn" onClick={() => ui.openSettings('auth')}>
              配置 OAuth Client ID
            </button>
          )}
          <button type="button" className="link-btn" onClick={() => ui.openSettings('appearance')}>
            外观
          </button>
          <button type="button" className="link-btn" onClick={() => ui.openSettings('about')}>
            关于
          </button>
        </nav>
      </div>
    </div>
  );
}
