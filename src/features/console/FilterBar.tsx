import { useId } from 'react';
import { t } from '@/hooks';
import { CATEGORY_NAMES } from '@/lib/classify';
import { categoryLabel } from '@/lib/format';
import { IconChevronDown, IconSearch, IconX } from '@/assets/icons';

export type ChangeTypeFilter = 'all' | 'stable' | 'prerelease';
export type SortKey = 'updatedAt' | 'starredAt' | 'name' | 'stars';

export interface SortOption {
  value: SortKey;
  label: string;
}

export function getSortOptions(): readonly SortOption[] {
  return [
    { value: 'updatedAt', label: t('console.sortUpdatedAt') },
    { value: 'starredAt', label: t('console.sortStarredAt') },
    { value: 'name', label: t('console.sortName') },
    { value: 'stars', label: t('console.sortStars') },
  ];
}

function getChangeTypeOptions(): ReadonlyArray<{ value: ChangeTypeFilter; label: string }> {
  return [
    { value: 'all', label: t('common.all') },
    { value: 'stable', label: t('common.stable') },
    { value: 'prerelease', label: t('common.prerelease') },
  ];
}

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
  const sortOptions = getSortOptions();
  const changeTypeOptions = getChangeTypeOptions();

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
          placeholder={t('console.searchPlaceholder')}
          aria-label={t('console.searchAria')}
          data-testid="search-input"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
        />
        {query !== '' ? (
          <button
            type="button"
            className="filter-search-clear"
            aria-label={t('console.clearSearch')}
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
            {t('console.filterByCategory')}
          </label>
          <select
            id={categoryId}
            className="select"
            value={category}
            onChange={(event) => onCategoryChange(event.target.value)}
            data-testid="category-filter"
          >
            <option value="all">{t('console.allCategories')}</option>
            {CATEGORY_NAMES.map((name) => (
              <option key={name} value={name}>
                {categoryLabel(name)}
              </option>
            ))}
          </select>
          <IconChevronDown size={14} className="select-chevron" />
        </span>

        <div className="segmented" role="group" aria-label={t('console.filterByChangeType')}>
          {changeTypeOptions.map((option) => (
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
            {t('console.sortBy')}
          </label>
          <select
            id={sortId}
            className="select"
            value={sortKey}
            onChange={(event) => onSortKeyChange(event.target.value as SortKey)}
            data-testid="sort-select"
          >
            {sortOptions.map((option) => (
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
