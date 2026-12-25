import { t, type LibI18nKey, type UiKey } from '@/hooks';
import { useUi } from '@/components/UiContext';
import { IconExternal, IconStar } from '@/assets/icons';
import { categoryLabel, formatCount, NO_VALUE } from '@/lib/format';
import type { BaselineStatus, ChangeType, RepoRow } from '@/lib/types';
import { ReleaseNotesHover } from './ReleaseNotesHover';

const CHANGE_TYPE_KEYS: Record<ChangeType, LibI18nKey> = {
  stable: 'label.changeType.stable',
  prerelease: 'label.changeType.prerelease',
  none: 'label.changeType.none',
};

const BASELINE_STATUS_KEYS: Record<BaselineStatus, LibI18nKey> = {
  equal: 'label.baselineStatus.equal',
  behind: 'label.baselineStatus.behind',
  ahead: 'label.baselineStatus.ahead',
  incomparable: 'label.baselineStatus.incomparable',
  unset: 'label.baselineStatus.unset',
};

const RELEASE_ERROR_KEYS: Record<string, string> = {
  NETWORK_ERROR: 'console.errorNetworkError',
  TIMEOUT: 'console.errorTimeout',
  SERVER_ERROR: 'console.errorServerError',
  FORBIDDEN: 'console.errorForbidden',
  RATE_LIMITED: 'console.errorRateLimited',
  SECONDARY_RATE_LIMITED: 'console.errorSecondaryRateLimited',
  INVALID_RESPONSE: 'console.errorInvalidResponse',
  UNKNOWN: 'console.errorUnknown',
};

/** 变更类型徽章（色点 + 文本双编码，PRD §6.2） */
export function ChangeBadge({ changeType }: { changeType: ChangeType }) {
  return (
    <span className={`badge badge--${changeType}`}>
      {changeType !== 'none' ? <span className="badge-dot" aria-hidden="true" /> : null}
      <span>{t(CHANGE_TYPE_KEYS[changeType])}</span>
    </span>
  );
}

/** 基线状态文案（供单元格与 aria-label 共用，避免重复硬编码） */
export function baselineStatusLabel(status: BaselineStatus): string {
  return t(BASELINE_STATUS_KEYS[status]);
}

/** 基线状态（色点 + 文本；behind=有新版本是唯一计入「有更新」的状态） */
export function BaselineStatusLine({ status }: { status: BaselineStatus }) {
  return (
    <span className={`status-line status--${status}`}>
      <span className="status-dot" aria-hidden="true" />
      <span>{baselineStatusLabel(status)}</span>
    </span>
  );
}

/** 分类芯片：手动分类带小圆点并加粗（aria-label 由触发按钮给出） */
export function CategoryChip({ category, manual }: { category: string; manual: boolean }) {
  return (
    <span
      className={`chip${manual ? ' chip--manual' : ''}`}
      data-manual={manual ? 'true' : 'false'}
      title={manual ? t('tooltip.categoryManual') : t('tooltip.categoryAuto')}
    >
      {manual ? <span className="chip-dot" aria-hidden="true" /> : null}
      <span className="chip-label">{categoryLabel(category)}</span>
    </span>
  );
}

function releaseErrorText(code: RepoRow['releaseErrorCode']): string {
  const key = code ? RELEASE_ERROR_KEYS[code] : undefined;
  const label = key ? t(key as UiKey) : t('console.errorUnknown');
  return t('console.releaseFetchFailed', { label });
}

/** 最新 Release 值（表格与卡片共用）：tag 主值（测试版琥珀色）+ 标题副值 / 暂无 / 获取失败 / 骨架 */
export function ReleaseCellValue({ row }: { row: RepoRow }) {
  if (row.releaseStatus === 'pending') {
    return (
      <span className="release-cell" aria-label={t('console.pendingReleaseAria')}>
        <span className="skeleton skeleton--tag" />
        <span className="skeleton skeleton--title" />
      </span>
    );
  }
  if (row.releaseStatus === 'error') {
    return (
      <span className="release-cell" title={releaseErrorText(row.releaseErrorCode)}>
        <span className="release-tag release-tag--error">{t('common.releaseStatus.error')}</span>
        <span className="release-title">{t('console.retryNextSync')}</span>
      </span>
    );
  }
  if (row.releaseStatus === 'none' || !row.latestRelease) {
    return (
      <span className="release-cell" title={t('console.noReleaseHint')}>
        <span className="release-tag release-tag--muted">{t('common.noRelease')}</span>
      </span>
    );
  }
  const latest = row.latestRelease;
  const fullTitle = latest.title ? `${latest.tagName} · ${latest.title}` : latest.tagName;
  return (
    <span className="release-cell" aria-label={fullTitle}>
      <ReleaseNotesHover version={latest.tagName} snapshot={latest}>
        <span className={`release-tag${latest.prerelease ? ' release-tag--pre' : ''}`}>{latest.tagName}</span>
      </ReleaseNotesHover>
      {latest.title ? <span className="release-title">{latest.title}</span> : null}
    </span>
  );
}

/** 基线版本号（悬停显示该基线版本对应的更新记录） */
export function BaselineValue({ row }: { row: RepoRow }) {
  const value = (
    <span className={`baseline-value${row.baselineVersion ? '' : ' is-empty'}`}>
      {row.baselineVersion ?? NO_VALUE}
    </span>
  );
  if (!row.baselineVersion) return value;
  return (
    <ReleaseNotesHover
      version={row.baselineVersion}
      snapshot={row.baselineRelease}
      fallbackNotes={row.baselineNotes}
    >
      {value}
    </ReleaseNotesHover>
  );
}

/** 更新时间单元格 */
export function UpdatedText({ row }: { row: RepoRow }) {
  return (
    <span
      className={`updated-text${row.updatedAtIso ? '' : ' is-empty'}`}
      title={row.updatedAtIso ? t('console.updatedTitle') : undefined}
      aria-label={row.updatedAtIso ? t('console.updatedAria', { time: row.updatedAtText }) : undefined}
    >
      {row.updatedAtText}
    </span>
  );
}

export interface ReleaseLinkButtonProps {
  row: RepoRow;
  variant: 'table' | 'card';
}

/**
 * Release 链接（INTERFACE §8.1 硬约定）：
 * 桌面表格文本按钮「下载 ↗」；卡片整宽按钮「下载 Release」；
 * 点击直接 openExternalUrl(row.releaseUrl)，无中间页/确认弹层；releaseUrl 为 null 时禁用。
 */
export function ReleaseLinkButton({ row, variant }: ReleaseLinkButtonProps) {
  const ui = useUi();
  const url = row.releaseUrl;
  const disabled = !url;
  const label = variant === 'table' ? t('common.download') : t('common.downloadRelease');

  let disabledText: string = t('common.noRelease');
  if (row.releaseStatus === 'pending') disabledText = t('common.releaseStatus.pending');
  else if (row.releaseStatus === 'error') disabledText = t('common.noRelease');

  const title = disabled
    ? row.releaseStatus === 'error'
      ? t('tooltip.downloadDisabledError')
      : row.releaseStatus === 'pending'
        ? t('console.pendingReleaseAria')
        : t('tooltip.downloadDisabledNoRelease')
    : t('tooltip.openReleaseAria');

  const className =
    variant === 'table' ? `link-ext-btn${disabled ? ' is-disabled' : ''}` : `card-link-btn${disabled ? ' is-disabled' : ''}`;

  return (
    <button
      type="button"
      className={className}
      disabled={disabled}
      title={title}
      aria-label={disabled ? undefined : t('tooltip.openReleaseAria')}
      onClick={() => {
        if (url) void ui.openExternal(url);
      }}
    >
      {disabled ? (
        <span>{disabledText}</span>
      ) : (
        <>
          <span>{label}</span>
          <IconExternal size={variant === 'table' ? 13 : 15} />
        </>
      )}
    </button>
  );
}

/** owner · 语言 · Star 数 元信息行（表格与卡片共用内容，布局类不同） */
export function RepoMetaLine({ row, wrap = false }: { row: RepoRow; wrap?: boolean }) {
  return (
    <div className={wrap ? 'card-meta' : 'repo-meta-line'}>
      <span className="repo-owner">@{row.owner}</span>
      {row.language ? (
        <span className="repo-meta-item">
          <span className="lang-dot" aria-hidden="true" />
          {row.language}
        </span>
      ) : null}
      <span className="repo-meta-item repo-stars" title={t('console.starsTooltip', { count: formatCount(row.stargazersCount) })}>
        <IconStar size={11} />
        <span className="mono">{formatCount(row.stargazersCount)}</span>
      </span>
    </div>
  );
}
