import { useId, useState } from 'react';
import type { FormEvent } from 'react';
import { useAuth } from '@/hooks';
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
  const inputId = useId();
  const errorId = useId();
  const verifying = auth.status === 'pat_verifying';
  const canSubmit = !verifying && pat.trim() !== '';

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSubmit) return;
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
              if (error) auth.clearAuthError();
            }}
            placeholder="ghp_… 或 github_pat_…"
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            disabled={verifying}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
          />
          <button
            type="button"
            className="icon-btn pat-toggle"
            aria-label={showPat ? '隐藏 Token' : '显示 Token'}
            aria-pressed={showPat}
            onClick={() => setShowPat((prev) => !prev)}
            disabled={verifying}
          >
            {showPat ? <IconEyeOff size={16} /> : <IconEye size={16} />}
          </button>
        </div>
        {error ? (
          <p id={errorId} className="field-error" role="alert" data-testid="pat-error">
            {error.message}
          </p>
        ) : null}
      </div>
      <p className="pat-hint">
        推荐使用 classic token，仅需 <code>read:user</code>；公开仓库信息无需任何 scope 也可读取。
        <button
          type="button"
          className="link-btn"
          onClick={() => void ui.openExternal('https://github.com/settings/tokens')}
        >
          生成 Token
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
            <span>校验中…</span>
          </>
        ) : (
          '使用 Token 登录'
        )}
      </button>
    </form>
  );
}
