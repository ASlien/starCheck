import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '@/App';
import { FilterBar } from '@/features/console/FilterBar';
import { MetricsBar } from '@/features/console/MetricsBar';
import { RepoTable } from '@/features/console/RepoTable';
import { setLocale } from '@/lib/format';
import { __resetHooksForTests } from '@/hooks/controller';
import { __resetStoreForTests } from '@/hooks/store';
import { appError, err, ok } from '@/lib/errors';
import { saveProfile, saveSession } from '@/lib/storage';
import type { RepoRow } from '@/lib/types';
import { createFakePlatform, jsonResponse, userJson, type FakePlatform } from '../helpers/fakes';

const openExternal = vi.fn();
const summary = { total: 8, stable: 3, prerelease: 2, noRelease: 3, failed: 1, needsAttention: 2 };
let useRealHooks = false;
let useRealUi = false;

vi.mock('@/hooks', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/hooks')>();
  return {
    ...actual,
    useRepoData: () => (useRealHooks ? actual.useRepoData() : { summary }),
  };
});

vi.mock('@/components/UiContext', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/UiContext')>();
  return {
    ...actual,
    useUi: () => (useRealUi ? actual.useUi() : { openExternal }),
  };
});

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
let fake: FakePlatform | null = null;

const ROW: RepoRow = {
  repoId: 1,
  fullName: 'acme/demo',
  owner: 'acme',
  name: 'demo',
  description: 'A demo repository',
  htmlUrl: 'https://github.com/acme/demo',
  language: 'TypeScript',
  topics: [],
  stargazersCount: 1280,
  archived: false,
  fork: false,
  isPrivate: false,
  starredAt: '2026-12-01T00:00:00Z',
  pushedAt: '2026-12-10T00:00:00Z',
  category: '前端与 UI',
  categorySource: 'auto',
  autoCategory: '前端与 UI',
  baselineVersion: 'v1.0.0',
  baselineSource: 'init',
  baselineStatus: 'behind',
  latestRelease: {
    releaseId: 11,
    tagName: 'v1.2.0',
    title: 'Release 1.2',
    htmlUrl: 'https://github.com/acme/demo/releases/tag/v1.2.0',
    publishedAt: '2026-12-24T00:15:00Z',
    createdAt: '2026-12-24T00:00:00Z',
    prerelease: false,
  },
  latestStable: null,
  latestPrerelease: null,
  releaseStatus: 'ok',
  releaseErrorCode: null,
  changeType: 'stable',
  updatedAtIso: '2026-12-24T00:15:00Z',
  updatedAtText: '2026-12-24 08:15',
  releaseUrl: 'https://github.com/acme/demo/releases/tag/v1.2.0',
};

function renderStatic(): void {
  root.render(
    <>
      <MetricsBar active="all" onSelect={vi.fn()} />
      <FilterBar
        query=""
        onQueryChange={vi.fn()}
        category="all"
        onCategoryChange={vi.fn()}
        changeType="all"
        onChangeTypeChange={vi.fn()}
        sortKey="updatedAt"
        onSortKeyChange={vi.fn()}
      />
      <RepoTable rows={[ROW]} updatingIds={[]} onEditCategory={vi.fn()} onEditBaseline={vi.fn()} />
    </>,
  );
}

async function flush(rounds = 10): Promise<void> {
  for (let i = 0; i < rounds; i += 1) {
    await act(async () => {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    });
  }
}

beforeEach(() => {
  useRealHooks = false;
  useRealUi = false;
  setLocale('zh-CN');
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  container.remove();
  setLocale('zh-CN');
  __resetHooksForTests();
  __resetStoreForTests();
  fake?.setFallback(null);
  fake = null;
  useRealHooks = false;
  useRealUi = false;
});

describe('console · 双语渲染与分类显示映射', () => {
  it('简体中文：指标条、筛选器与表格均为中文，分类显示与存储值一致', () => {
    act(renderStatic);
    expect(container.querySelector('[data-testid="metric-attention"]')?.textContent).toBe('有更新2');
    const option = container.querySelector<HTMLOptionElement>('[data-testid="category-filter"] option[value="前端与 UI"]');
    expect(option?.textContent).toBe('前端与 UI');
    expect(container.querySelector('[data-testid="repo-table"] thead')?.textContent).toContain('更新时间（北京时间）');
    expect(container.querySelector('[data-testid="category-editor"]')?.textContent).toContain('前端与 UI');
    expect(container.querySelector('[data-testid="category-editor"]')?.getAttribute('aria-label')).toContain('修改分类');
    expect(container.querySelector('.status--behind')?.textContent).toBe('有新版本');
  });

  it('English：界面文案全英文，分类显示映射英文而 option value 仍为中文 canonical', () => {
    act(renderStatic);
    expect(container.querySelector('[data-testid="metric-attention"]')?.textContent).toBe('有更新2');
    // 先渲染中文，再切换语言并触发重渲染，覆盖「运行时切换」而非「渲染前预置语言」
    setLocale('en-US');
    act(renderStatic);
    expect(container.querySelector('[data-testid="metric-all"]')?.textContent).toBe('Starred8');
    expect(container.querySelector('[data-testid="metric-attention"]')?.textContent).toBe('Updates2');
    expect(container.querySelector('[data-testid="change-filter-stable"]')?.textContent).toBe('Stable');
    expect(container.querySelector('[data-testid="sort-select"]')?.textContent).toContain('Recently updated');

    const option = container.querySelector<HTMLOptionElement>('[data-testid="category-filter"] option[value="前端与 UI"]');
    expect(option?.textContent).toBe('Frontend & UI');
    expect(container.querySelectorAll('[data-testid="category-filter"] option')).toHaveLength(10);

    const table = container.querySelector('[data-testid="repo-table"]');
    expect(table?.textContent).toContain('Updated (Beijing Time)');
    expect(table?.textContent).toContain('Frontend & UI');
    expect(table?.textContent).toContain('Update available');
    expect(table?.textContent).toContain('Stable');
    expect(table?.textContent).toContain('Download');
    expect(table?.textContent).not.toContain('暂无');
    expect(table?.textContent).not.toContain('修改分类');
    expect(container.querySelector('[data-testid="category-editor"]')?.getAttribute('aria-label'))
      .toBe('Edit category: currently Auto (Frontend & UI)');
    expect(container.querySelector('[data-testid="baseline-editor"]')?.getAttribute('aria-label'))
      .toBe('Edit baseline: current v1.0.0, status Update available');
    expect(container.querySelector('.updated-text')?.getAttribute('aria-label'))
      .toBe('Updated 2026-12-24 08:15 (Beijing Time)');
  });
});

describe('console · D1 语言即时切换（live-toggle）', () => {
  it('updateSettings({locale}) 后整棵 App 子树即时双语切换，无需刷新或 remount', async () => {
    useRealHooks = true;
    useRealUi = true;
    __resetHooksForTests();
    __resetStoreForTests();
    fake = createFakePlatform();
    fake.setFallback((req) =>
      req.url === 'https://api.github.com/user'
        ? ok(jsonResponse(200, userJson({ login: 'alice', id: 42, name: 'Alice' })))
        : err(appError('UNKNOWN', { message: `unexpected: ${req.url}` })),
    );
    await saveSession({
      token: 'gho_live_toggle_test_token_not_real_00000000',
      tokenType: 'pat',
      scope: null,
      obtainedAt: '2026-12-01T00:00:00.000Z',
      login: 'alice',
      githubUserId: 42,
    });
    await saveProfile({
      login: 'alice',
      githubUserId: 42,
      name: 'Alice',
      avatarUrl: 'https://avatars.githubusercontent.com/u/42?v=4',
      htmlUrl: 'https://github.com/alice',
    });

    await act(async () => {
      root.render(<App />);
    });
    await flush();

    // 初始中文
    expect(container.querySelector('[data-testid="console-page"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="topbar"] .topbar-sub')?.textContent).toBe('观星台');
    expect(container.querySelector('[data-testid="metric-attention"]')?.textContent).toBe('有更新0');
    expect(container.querySelector('[data-testid="category-filter"]')?.textContent).toContain('全部分类');

    // 打开设置面板，记录 DOM 节点以验证不 remount
    act(() => {
      (container.querySelector('[data-testid="settings-button"]') as HTMLButtonElement).click();
    });
    const settingsPanel = document.querySelector('[data-testid="settings-panel"]');
    expect(settingsPanel?.querySelector('#settings-title')?.textContent).toBe('设置');
    expect(settingsPanel?.querySelector('#settings-section-about .settings-section-title')?.textContent).toBe('关于');
    expect(settingsPanel?.querySelector('#settings-section-account .settings-section-title')?.textContent).toBe('账号');

    // 点英文：整棵子树（含未订阅 useSettings 的 TopBar/MetricsBar/FilterBar/SettingsPanel 标题与 About/Account）即时切换
    await act(async () => {
      await (settingsPanel?.querySelector('[data-testid="locale-en-US"]') as HTMLButtonElement).click();
    });
    expect(document.querySelector('[data-testid="settings-panel"]')).toBe(settingsPanel);
    // 顶栏中文名固定为「观星台」，不随 locale 切换；document.title 仍走双语逻辑
    expect(container.querySelector('[data-testid="topbar"] .topbar-sub')?.textContent).toBe('观星台');
    expect(container.querySelector('[data-testid="topbar"]')?.textContent).not.toContain('Star Observatory');
    expect(document.title).toBe('starCheck · Star Observatory');
    expect(container.querySelector('[data-testid="metric-attention"]')?.textContent).toBe('Updates0');
    expect(container.querySelector('[data-testid="category-filter"]')?.textContent).toContain('All categories');
    expect(settingsPanel?.querySelector('#settings-title')?.textContent).toBe('Settings');
    expect(settingsPanel?.querySelector('#settings-section-about .settings-section-title')?.textContent).toBe('About');
    expect(settingsPanel?.querySelector('#settings-section-account .settings-section-title')?.textContent).toBe('Account');
    expect(settingsPanel?.querySelector('[data-testid="locale-en-US"]')?.getAttribute('aria-checked')).toBe('true');

    // 切回中文：同样即时恢复，不刷新
    await act(async () => {
      await (settingsPanel?.querySelector('[data-testid="locale-zh-CN"]') as HTMLButtonElement).click();
    });
    expect(document.querySelector('[data-testid="settings-panel"]')).toBe(settingsPanel);
    expect(container.querySelector('[data-testid="topbar"] .topbar-sub')?.textContent).toBe('观星台');
    expect(document.title).toBe('starCheck · 观星台');
    expect(container.querySelector('[data-testid="metric-attention"]')?.textContent).toBe('有更新0');
    expect(container.querySelector('[data-testid="category-filter"]')?.textContent).toContain('全部分类');
    expect(settingsPanel?.querySelector('#settings-title')?.textContent).toBe('设置');
    expect(settingsPanel?.querySelector('#settings-section-about .settings-section-title')?.textContent).toBe('关于');
    expect(settingsPanel?.querySelector('#settings-section-account .settings-section-title')?.textContent).toBe('账号');
  });
});
