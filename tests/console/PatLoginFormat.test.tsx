import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PatLoginForm } from '@/features/auth/PatLoginForm';
import { setLocale } from '@/lib/format';

const signInWithPat = vi.fn();
const clearAuthError = vi.fn();

vi.mock('@/hooks', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/hooks')>();
  return {
    ...actual,
    useAuth: () => ({ status: 'signed_out', signInWithPat, clearAuthError }),
  };
});

vi.mock('@/components/UiContext', () => ({
  useUi: () => ({ openExternal: vi.fn(), showToast: vi.fn() }),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  signInWithPat.mockClear();
  clearAuthError.mockClear();
  setLocale('zh-CN');
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  setLocale('zh-CN');
});

function setInputValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('console.PatLoginForm · 本地格式校验（D4）', () => {
  it('非法格式在 UI 层给出具体双语提示，不调用 signInWithPat，也不覆盖通用 errors.VALIDATION_ERROR', () => {
    act(() => root.render(<PatLoginForm error={null} onBeforeSubmit={vi.fn()} />));
    const input = container.querySelector('[data-testid="pat-input"]') as HTMLInputElement;
    const form = container.querySelector('form') as HTMLFormElement;

    act(() => setInputValue(input, 'fake-invalid-token'));
    act(() => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(container.querySelector('[data-testid="pat-error"]')?.textContent).toBe('Token 格式不正确，请检查后重试');
    expect(signInWithPat).not.toHaveBeenCalled();

    setLocale('en-US');
    act(() => root.render(<PatLoginForm error={null} onBeforeSubmit={vi.fn()} />));
    expect(container.querySelector('[data-testid="pat-error"]')?.textContent)
      .toBe('Invalid token format. Check it and try again.');

    act(() => setInputValue(input, 'ghp_' + 'A1b2'.repeat(9)));
    expect(container.querySelector('[data-testid="pat-error"]')).toBeNull();
    act(() => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(signInWithPat).toHaveBeenCalledWith('ghp_' + 'A1b2'.repeat(9));
  });
});
