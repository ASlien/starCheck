import { useId } from 'react';
import { CATEGORY_NAMES } from '@/lib/classify';
import { IconChevronDown, IconSearch, IconX } from '@/assets/icons';

export type ChangeTypeFilter = 'all' | 'stable' | 'prerelease';
export type SortKey = 'updatedAt' | 'starredAt' | 'name' | 'stars';

export interface SortOption {
  value: SortKey;
  label: string;
}

export const SORT_OPTIONS: readonly SortOption[] = [
  { value: 'updatedAt', label: '最近更新' },
  { value: 'starredAt', label: '最近 Star' },
  { value: 'name', label: '名称 A→Z' },
  { value: 'stars', label: 'Star 数最多' },
];

const CHANGE_TYPE_OPTIONS: ReadonlyArray<{ value: ChangeTypeFilter; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'stable', label: '正式版' },
  { value: 'prerelease', label: '测试版' },
];

export interface FilterBarProps {
  query: string;
  onQueryChange: (value: string) => void;
  category: string;
  onCategoryChange: (value: string) => void;
  changeType: ChangeTypeFilter;
  onChangeTypeChange: (value: ChangeTypeFilter) => void;
  sortKey: SortKey;
  onSortKeyChange: (value: SortKey) => void;
}

/**
 * 筛选工具条（PRD §9.5）：搜索（150ms 防抖由父层处理）+ 分类下拉（全部分类 + 9 类）+
 * 分段控件（全部 / 正式版 / 测试版）+ 排序下拉。筛选/排序为会话内状态。
 */
export function FilterBar({
  query,
  onQueryChange,
  category,
  onCategoryChange,
  changeType,
  onChangeTypeChange,
  sortKey,
  onSortKeyChange,
}: FilterBarProps) {
  const categoryId = useId();
  const sortId = useId();

  return (
    <div className="filterbar" data-testid="filter-bar">
      <div className="filter-search" role="search">
        <span className="filter-search-icon" aria-hidden="true">
          <IconSearch size={15} />
        </span>
        <input
          className="input"
          type="text"
          inputMode="search"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder="搜索仓库名、描述、topic、语言…"
          aria-label="搜索仓库名、描述、topic、语言"
          data-testid="search-input"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
        />
        {query !== '' ? (
          <button
            type="button"
            className="filter-search-clear"
            aria-label="清除搜索关键词"
            data-testid="search-clear"
            onClick={() => onQueryChange('')}
          >
            <IconX size={14} />
          </button>
        ) : null}
      </div>

      <div className="filter-controls">
        <span className="select-wrap">
          <label htmlFor={categoryId} className="sr-only">
            按分类筛选
          </label>
          <select
            id={categoryId}
            className="select"
            value={category}
            onChange={(event) => onCategoryChange(event.target.value)}
            data-testid="category-filter"
          >
            <option value="all">全部分类</option>
            {CATEGORY_NAMES.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
          <IconChevronDown size={14} className="select-chevron" />
        </span>

        <div className="segmented" role="group" aria-label="按变更类型筛选">
          {CHANGE_TYPE_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              className="segmented-item"
              aria-pressed={changeType === option.value}
              data-testid={`change-filter-${option.value}`}
              onClick={() => onChangeTypeChange(option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>

        <span className="select-wrap">
          <label htmlFor={sortId} className="sr-only">
            排序方式
          </label>
          <select
            id={sortId}
            className="select"
            value={sortKey}
            onChange={(event) => onSortKeyChange(event.target.value as SortKey)}
            data-testid="sort-select"
          >
            {SORT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <IconChevronDown size={14} className="select-chevron" />
        </span>
      </div>
    </div>
  );
}
