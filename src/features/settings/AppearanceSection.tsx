import { t, useSettings, type Locale, type UiKey } from '@/hooks';
import type { ThemePreference } from '@/lib/types';
import { IconCheck } from '@/assets/icons';

const THEME_OPTIONS: ReadonlyArray<{ value: ThemePreference; labelKey: UiKey }> = [
  { value: 'dark', labelKey: 'settings.themeDark' },
  { value: 'light', labelKey: 'settings.themeLight' },
  { value: 'nebula', labelKey: 'settings.themeNebula' },
  { value: 'aurora', labelKey: 'settings.themeAurora' },
  { value: 'solar', labelKey: 'settings.themeSolar' },
  { value: 'system', labelKey: 'settings.themeSystem' },
];

const LOCALE_OPTIONS: ReadonlyArray<{ value: Locale; labelKey: UiKey }> = [
  { value: 'zh-CN', labelKey: 'settings.localeZhCN' },
  { value: 'en-US', labelKey: 'settings.localeEnUS' },
];

/** 设置面板 · 外观：语言 + 6 套主题卡片，即点即生效并持久化 */
export function AppearanceSection() {
  const settings = useSettings();
  const currentTheme = settings.settings.theme;
  const currentLocale = settings.settings.locale;

  return (
    <section
      className="settings-section"
      id="settings-section-appearance"
      aria-labelledby="settings-appearance-title"
    >
      <h3 className="settings-section-title" id="settings-appearance-title">
        {t('settings.appearance')}
      </h3>

      <div className="appearance-block">
        <div className="appearance-subtitle">{t('settings.language')}</div>
        <div className="segmented segmented--locale" role="radiogroup" aria-label={t('settings.languageAria')}>
          {LOCALE_OPTIONS.map((option) => {
            const checked = currentLocale === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={checked}
                aria-pressed={checked}
                className={`segmented-item${checked ? ' is-active' : ''}`}
                data-testid={`locale-${option.value}`}
                onClick={() => {
                  if (!checked) void settings.updateSettings({ locale: option.value });
                }}
              >
                {t(option.labelKey)}
              </button>
            );
          })}
        </div>

        <div className="appearance-subtitle">{t('settings.themeAria')}</div>
        <div className="theme-grid" role="radiogroup" aria-label={t('settings.themeAria')}>
          {THEME_OPTIONS.map((option) => {
            const checked = currentTheme === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={checked}
                aria-pressed={checked}
                className={`theme-card${checked ? ' is-selected' : ''}`}
                data-testid={`theme-${option.value}`}
                onClick={() => {
                  if (!checked) void settings.updateSettings({ theme: option.value });
                }}
              >
                <span className="theme-card-swatch" data-palette={option.value} aria-hidden="true">
                  <span className="theme-swatch-color theme-swatch-color--bg" />
                  <span className="theme-swatch-color theme-swatch-color--surface" />
                  <span className="theme-swatch-color theme-swatch-color--accent" />
                </span>
                <span className="theme-card-label">{t(option.labelKey)}</span>
                {checked ? <IconCheck size={13} className="theme-card-check" /> : null}
              </button>
            );
          })}
        </div>
        <p className="setting-row-desc appearance-desc">{t('settings.themeDesc')}</p>
      </div>
    </section>
  );
}
