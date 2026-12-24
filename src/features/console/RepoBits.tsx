import { useUi } from '@/components/UiContext';
import { IconExternal, IconStar } from '@/assets/icons';
import {
  BASELINE_STATUS_LABELS,
  CHANGE_TYPE_LABELS,
  formatCount,
  NO_RELEASE_TEXT,
  NO_VALUE,
  RELEASE_STATUS_TEXT,
} from '@/lib/format';
import type { BaselineStatus, ChangeType, RepoRow } from '@/lib/types';
import { ReleaseNotesHover } from './ReleaseNotesHover';

/** 变更类型徽章（色点 + 文本双编码，PRD §6.2） */
export function ChangeBadge({ changeType }: { changeType: ChangeType }) {
  return (
    <span className={`badge badge--${changeType}`}>
      {changeType !== 'none' ? <span className="badge-dot" aria-hidden="true" /> : null}
      <span>{CHANGE_TYPE_LABELS[changeType]}</span>
    </span>
  );
}

/** 基线状态（色点 + 文本；behind=有新版本是唯一计入「有更新」的状态） */
export function BaselineStatusLine({ status }: { status: BaselineStatus }) {
  return (
    <span className={`status-line status--${status}`}>
      <span className="status-dot" aria-hidden="true" />
      <span>{BASELINE_STATUS_LABELS[status]}</span>
    </span>
  );
}

/** 分类芯片：手动分类带小圆点并加粗（aria-label 由触发按钮给出） */
export function CategoryChip({ category, manual }: { category: string; manual: boolean }) {
  return (
    <span
      className={`chip${manual ? ' chip--manual' : ''}`}
      data-manual={manual ? 'true' : 'false'}
      title={manual ? '手动分类' : '自动分类'}
    >
      {manual ? <span className="chip-dot" aria-hidden="true" /> : null}
      <span className="chip-label">{category}</span>
    </span>
  );
}

const RELEASE_ERROR_TEXT: Record<string, string> = {
  NETWORK_ERROR: '网络连接失败',
  TIMEOUT: '请求超时',
  SERVER_ERROR: 'GitHub 服务暂时不可用',
  FORBIDDEN: 'GitHub 拒绝了该请求',
  RATE_LIMITED: 'GitHub API 请求已达上限',
  SECONDARY_RATE_LIMITED: '请求过于频繁',
  INVALID_RESPONSE: 'GitHub 返回了无法识别的数据',
  UNKNOWN: '未知错误',
};

function releaseErrorText(code: RepoRow['releaseErrorCode']): string {
  const label = code ? (RELEASE_ERROR_TEXT[code] ?? '未知错误') : '未知错误';
  return `获取失败：${label}。将在下次同步时重试。`;
}

/** 最新 Release 值（表格与卡片共用）：tag 主值（测试版琥珀色）+ 标题副值 / 暂无 / 获取失败 / 骨架 */
export function ReleaseCellValue({ row }: { row: RepoRow }) {
  if (row.releaseStatus === 'pending') {
    return (
      <span className="release-cell" aria-label="正在获取最新 Release">
        <span className="skeleton skeleton--tag" />
        <span className="skeleton skeleton--title" />
      </span>
    );
  }
  if (row.releaseStatus === 'error') {
    return (
      <span className="release-cell" title={releaseErrorText(row.releaseErrorCode)}>
        <span className="release-tag release-tag--error">{RELEASE_STATUS_TEXT.error}</span>
        <span className="release-title">将在下次同步重试</span>
      </span>
    );
  }
  if (row.releaseStatus === 'none' || !row.latestRelease) {
    return (
      <span
        className="release-cell"
        title="暂无 Release；若该仓库仅有测试版，可在设置中开启「包含测试版」后重新同步"
      >
        <span className="release-tag release-tag--muted">{RELEASE_STATUS_TEXT.none}</span>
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
      title={row.updatedAtIso ? '北京时间（UTC+8）' : undefined}
      aria-label={row.updatedAtIso ? `更新时间 ${row.updatedAtText}（北京时间）` : undefined}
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
  const label = variant === 'table' ? '下载' : '下载 Release';

  let disabledText: string = NO_RELEASE_TEXT;
  if (row.releaseStatus === 'pending') disabledText = RELEASE_STATUS_TEXT.pending;
  else if (row.releaseStatus === 'error') disabledText = NO_RELEASE_TEXT;

  const title = disabled
    ? row.releaseStatus === 'error'
      ? '本次获取 Release 失败，暂无可用下载链接'
      : row.releaseStatus === 'pending'
        ? '正在获取最新 Release'
        : '暂无 Release'
    : '在系统浏览器中打开最新 Release 下载页';

  const className =
    variant === 'table' ? `link-ext-btn${disabled ? ' is-disabled' : ''}` : `card-link-btn${disabled ? ' is-disabled' : ''}`;

  return (
    <button
      type="button"
      className={className}
      disabled={disabled}
      title={title}
      aria-label={disabled ? undefined : '在系统浏览器中打开最新 Release 下载页'}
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
      <span className="repo-meta-item repo-stars" title={`${formatCount(row.stargazersCount)} 个 Star`}>
        <IconStar size={11} />
        <span className="mono">{formatCount(row.stargazersCount)}</span>
      </span>
    </div>
  );
}
