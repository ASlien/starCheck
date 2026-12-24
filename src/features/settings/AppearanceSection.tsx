import { useSettings } from '@/hooks';
import type { ThemePreference } from '@/lib/types';
import { IconMonitor, IconMoon, IconSun } from '@/assets/icons';

const THEME_OPTIONS: ReadonlyArray<{ value: ThemePreference; label: string }> = [
  { value: 'dark', label: '深色' },
  { value: 'light', label: '浅色' },
  { value: 'system', label: '跟随系统' },
];

const THEME_ICONS = {
  dark: IconMoon,
  light: IconSun,
  system: IconMonitor,
} as const;

/** 设置面板 · 外观：深色 / 浅色 / 跟随系统，即点即生效并持久化 */
export function AppearanceSection() {
  const settings = useSettings();
  const current = settings.settings.theme;

  return (
    <section
      className="settings-section"
      id="settings-section-appearance"
      aria-labelledby="settings-appearance-title"
    >
      <h3 className="settings-section-title" id="settings-appearance-title">
        外观
      </h3>
      <div className="appearance-block">
        <div className="segmented segmented--appearance" role="radiogroup" aria-label="界面主题">
          {THEME_OPTIONS.map((option) => {
            const Icon = THEME_ICONS[option.value];
            const checked = current === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={checked}
                className="segmented-item"
                data-testid={`theme-${option.value}`}
                onClick={() => {
                  if (!checked) void settings.updateSettings({ theme: option.value });
                }}
              >
                <Icon size={14} />
                <span>{option.label}</span>
              </button>
            );
          })}
        </div>
        <p className="setting-row-desc appearance-desc">
          即时生效并保存在本机；「跟随系统」会随操作系统的深色 / 浅色外观自动切换。
        </p>
      </div>
    </section>
  );
}
