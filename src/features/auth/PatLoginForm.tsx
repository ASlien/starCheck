import { useId, useState } from 'react';
import type { FormEvent } from 'react';
import { errorMessage, t, useAuth } from '@/hooks';
import type { AuthController } from '@/hooks';
import { IconExternal, IconEye, IconEyeOff } from '@/assets/icons';
import { Spinner } from '@/components/Spinner';
import { useUi } from '@/components/UiContext';

export interface PatLoginFormProps {
  /** 仅当最近一次尝试为 PAT 时传入 auth.authError */
  error: AuthController['authError'];
  /** 提交前回调：父组件用于记录尝试来源并清除上一次错误 */
  onBeforeSubmit: () => void;
}

/** 备用登录：Personal Access Token（密码框可切换显示）。 */
export function PatLoginForm({ error, onBeforeSubmit }: PatLoginFormProps) {
  const auth = useAuth();
  const ui = useUi();
  const [pat, setPat] = useState('');
  const [showPat, setShowPat] = useState(false);
  const [formatInvalid, setFormatInvalid] = useState(false);
  const inputId = useId();
  const errorId = useId();
  const verifying = auth.status === 'pat_verifying';
  const canSubmit = !verifying && pat.trim() !== '';

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSubmit) return;
    // 与 lib/auth PAT_RE 同规则；在 UI 层先给出具体格式提示，不覆盖 errorMessage 通用契约
    if (!/^[A-Za-z0-9_]{20,255}$/.test(pat.trim())) {
      setFormatInvalid(true);
      return;
    }
    setFormatInvalid(false);
    onBeforeSubmit();
    await auth.signInWithPat(pat);
  };

  return (
    <form className="pat-panel" onSubmit={(event) => void handleSubmit(event)} noValidate>
      <div>
        <label htmlFor={inputId} className="field-label">
          Personal Access Token
        </label>
        <div className="pat-input-wrap">
          <input
            id={inputId}
            className="input input--mono"
            data-testid="pat-input"
            type={showPat ? 'text' : 'password'}
            value={pat}
            onChange={(event) => {
              setPat(event.target.value);
              if (formatInvalid) setFormatInvalid(false);
              if (error) auth.clearAuthError();
            }}
            placeholder={t('auth.patPlaceholder')}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            disabled={verifying}
            aria-invalid={error || formatInvalid ? true : undefined}
            aria-describedby={error || formatInvalid ? errorId : undefined}
          />
          <button
            type="button"
            className="icon-btn pat-toggle"
            aria-label={showPat ? t('auth.hideToken') : t('auth.showToken')}
            aria-pressed={showPat}
            onClick={() => setShowPat((prev) => !prev)}
            disabled={verifying}
          >
            {showPat ? <IconEyeOff size={16} /> : <IconEye size={16} />}
          </button>
        </div>
        {error || formatInvalid ? (
          <p id={errorId} className="field-error" role="alert" data-testid="pat-error">
            {error ? errorMessage(error) : t('common.auth.invalidPatFormat')}
          </p>
        ) : null}
      </div>
      <p className="pat-hint">
        {t('auth.patHintPrefix')}
        <code>read:user</code>
        {t('auth.patHintSuffix')}
        <button
          type="button"
          className="link-btn"
          onClick={() => void ui.openExternal('https://github.com/settings/tokens')}
        >
          {t('auth.generateToken')}
          <IconExternal size={11} />
        </button>
      </p>
      <button
        type="submit"
        className="btn btn--secondary pat-submit"
        data-testid="pat-submit"
        disabled={!canSubmit}
        aria-busy={verifying || undefined}
      >
        {verifying ? (
          <>
            <Spinner size={13} />
            <span>{t('auth.verifying')}</span>
          </>
        ) : (
          t('auth.signInWithToken')
        )}
      </button>
    </form>
  );
}
