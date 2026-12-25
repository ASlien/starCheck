import { t } from '@/hooks';
import { APP_VERSION } from '@/lib/format';
import { OrbitMark } from '@/assets/brand';
import { IconExternal } from '@/assets/icons';
import { useUi } from '@/components/UiContext';

const REPO_URL = 'https://github.com/ASlien/starCheck';

/** 设置面板 · 关于 */
export function AboutSection() {
  const ui = useUi();

  return (
    <section className="settings-section" id="settings-section-about" aria-labelledby="settings-about-title">
      <h3 className="settings-section-title" id="settings-about-title">
        {t('about.title')}
      </h3>

      <div className="about-brand">
        <span className="about-mark" aria-hidden="true">
          <OrbitMark size={34} />
        </span>
        <div className="about-brand-text">
          <div className="about-name">{t('about.brand')}</div>
          <div className="about-version mono" data-testid="app-version">
            v{APP_VERSION}
          </div>
        </div>
      </div>

      <p className="about-desc">{t('about.desc')}</p>

      <dl className="about-list">
        <div className="about-row">
          <dt>{t('about.license')}</dt>
          <dd>MIT License</dd>
        </div>
        <div className="about-row">
          <dt>{t('about.repo')}</dt>
          <dd>
            <button type="button" className="link-btn" onClick={() => void ui.openExternal(REPO_URL)}>
              ASlien/starCheck
              <IconExternal size={12} />
            </button>
          </dd>
        </div>
        <div className="about-row">
          <dt>{t('about.storage')}</dt>
          <dd>{t('about.storageDesc')}</dd>
        </div>
        <div className="about-row">
          <dt>{t('about.network')}</dt>
          <dd>{t('about.networkDesc')}</dd>
        </div>
      </dl>
    </section>
  );
}
