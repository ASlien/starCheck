import { useEffect, useRef, useState } from 'react';
import { useRepoData } from '@/hooks';
import { FloatingPanel } from '@/components/FloatingPanel';
import { Spinner } from '@/components/Spinner';
import { useUi } from '@/components/UiContext';
import { IconRotateCcw } from '@/assets/icons';
import type { EditorProps } from './CategoryEditor';

/**
 * 基线版本输入校验（PRD §5.6）：
 * 去首尾空白后 ≤64 字符；允许字母/数字/`. _ - + /`；空字符串等价于「重置为最新」。
 */
export function validateBaselineInput(raw: string): string | null {
  const v = raw.trim();
  if (v === '') return null;
  if (v.length > 64) return '版本号不能超过 64 个字符';
  if (/[^A-Za-z0-9._\-+/]/.test(v)) return '版本号只能包含字母、数字与 . _ - + /';
  return null;
}

/**
 * 基线编辑器（PRD §5.6）：
 * 说明 → 等宽输入（初值 = 当前基线）→ 校验红字 → 底部按钮组（重置为最新 / 取消 / 保存）。
 * 保存失败保留输入并在浮层内红字提示；行内数据不乐观更新（回滚由 reload 保证）。
 */
export function BaselineEditor({ row, anchorEl, sheet, onClose }: EditorProps) {
  const repoData = useRepoData();
  const ui = useUi();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [value, setValue] = useState(row.baselineVersion ?? '');
  const [touched, setTouched] = useState(false);
  const [pending, setPending] = useState<'save' | 'reset' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const rowBusy = repoData.metaUpdatingRepoIds.includes(row.repoId);
  const busy = pending !== null || rowBusy;
  const trimmed = value.trim();
  const validation = validateBaselineInput(trimmed);
  const showValidation = touched && validation !== null;

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    if (typeof el.select === 'function') el.select();
  }, []);

  const handleSave = async () => {
    if (busy) return;
    setTouched(true);
    if (validation) return;
    setError(null);
    setPending('save');
    try {
      const ok = await repoData.setBaseline(row.repoId, trimmed);
      if (ok) {
        ui.showToast(trimmed === '' ? '已重置为最新版本' : `基线版本已保存为 ${trimmed}`, 'success');
        onClose();
      } else {
        setError('保存失败，请重试');
      }
    } finally {
      setPending(null);
    }
  };

  const handleReset = async () => {
    if (busy) return;
    setError(null);
    setTouched(false);
    setPending('reset');
    try {
      const ok = await repoData.resetBaseline(row.repoId);
      if (ok) {
        ui.showToast('基线已重置为最新版本', 'success');
        onClose();
      } else {
        setError('保存失败，请重试');
      }
    } finally {
      setPending(null);
    }
  };

  return (
    <FloatingPanel
      anchorEl={anchorEl}
      sheet={sheet}
      title="修改基线版本"
      testId={sheet ? 'baseline-sheet' : 'baseline-popover'}
      busy={busy}
      initialFocusRef={inputRef}
      onClose={onClose}
    >
      <form
        className="baseline-form"
        onSubmit={(event) => {
          event.preventDefault();
          void handleSave();
        }}
        noValidate
      >
        <div className="editor-head">
          <span className="editor-title">基线版本</span>
          {row.latestRelease ? (
            <span className="editor-note mono" title={`最新 Release：${row.latestRelease.tagName}`}>
              最新 {row.latestRelease.tagName}
            </span>
          ) : (
            <span className="editor-note">暂无 Release</span>
          )}
        </div>
        <p className="editor-desc">填写你当前使用的版本号，将与最新 Release 比较。</p>
        <label htmlFor="baseline-input" className="sr-only">
          基线版本号
        </label>
        <input
          ref={inputRef}
          id="baseline-input"
          type="text"
          className="input input--mono baseline-input"
          data-testid="baseline-input"
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
            if (!touched) setTouched(true);
            if (error) setError(null);
          }}
          placeholder="如 v1.2.0"
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          disabled={busy}
          aria-invalid={showValidation || undefined}
          aria-describedby={showValidation ? 'baseline-error' : undefined}
        />
        {showValidation ? (
          <p id="baseline-error" className="field-error" role="alert" data-testid="baseline-error">
            {validation}
          </p>
        ) : null}
        {error ? (
          <p className="field-error" role="alert" data-testid="baseline-save-error">
            {error}
          </p>
        ) : null}
        <div className="editor-actions">
          <button
            type="button"
            className="btn btn--text editor-reset"
            data-testid="baseline-reset"
            disabled={busy}
            onClick={() => void handleReset()}
          >
            {pending === 'reset' ? (
              <>
                <Spinner size={12} />
                <span>重置中…</span>
              </>
            ) : (
              <>
                <IconRotateCcw size={13} />
                <span>重置为最新</span>
              </>
            )}
          </button>
          <div className="editor-actions-right">
            <button type="button" className="btn btn--secondary" disabled={busy} onClick={onClose}>
              取消
            </button>
            <button
              type="submit"
              className="btn btn--primary"
              data-testid="baseline-save"
              disabled={busy || showValidation}
              aria-busy={pending === 'save' || undefined}
              title={trimmed === '' ? '空值等价于重置为最新' : undefined}
            >
              {pending === 'save' ? (
                <>
                  <Spinner size={12} />
                  <span>保存中…</span>
                </>
              ) : (
                '保存'
              )}
            </button>
          </div>
        </div>
      </form>
    </FloatingPanel>
  );
}
