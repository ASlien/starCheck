import { t, useAuth, type LibI18nKey } from '@/hooks';
import { displayName } from '@/lib/format';
import { Avatar } from '@/components/Avatar';
import { IconTrash } from '@/assets/icons';

const AUTH_METHOD_KEYS: Record<'oauth' | 'pat', LibI18nKey> = {
  oauth: 'common.authMethod.oauth',
  pat: 'common.authMethod.pat',
};

/** 设置面板 · 账号（仅登录后显示）：头像/名称/@login/登录方式胶囊/退出并清除 */
export function AccountSection({ onRequestLogout }: { onRequestLogout: () => void }) {
  const auth = useAuth();
  const profile = auth.profile;
  const session = auth.session;
  if (!profile || !session) return null;

  const name = displayName(profile);
  const method = t(AUTH_METHOD_KEYS[session.tokenType]);

  return (
    <section className="settings-section" id="settings-section-account" aria-labelledby="settings-account-title">
      <h3 className="settings-section-title" id="settings-account-title">
        {t('settings.account')}
      </h3>
      <div className="account-card">
        <Avatar src={profile.avatarUrl} login={profile.login} size={40} />
        <div className="account-info">
          <div className="account-name" title={name}>
            {name}
          </div>
          <div className="account-login mono" title={`@${profile.login}`}>
            @{profile.login}
          </div>
          <div className="account-meta">
            <span className="pill pill--accent" data-testid="account-method">
              {method}
            </span>
            {session.tokenType === 'oauth' && session.scope ? (
              <span className="account-scope mono">scope: {session.scope}</span>
            ) : null}
          </div>
        </div>
      </div>
      <button
        type="button"
        className="btn btn--danger-outline account-logout-btn"
        data-testid="logout-button"
        onClick={onRequestLogout}
      >
        <IconTrash size={15} />
        <span>{t('settings.logoutButton')}</span>
      </button>
    </section>
  );
}
