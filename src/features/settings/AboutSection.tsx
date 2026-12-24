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
        关于
      </h3>

      <div className="about-brand">
        <span className="about-mark" aria-hidden="true">
          <OrbitMark size={34} />
        </span>
        <div className="about-brand-text">
          <div className="about-name">starCheck · 观星台</div>
          <div className="about-version mono" data-testid="app-version">
            v{APP_VERSION}
          </div>
        </div>
      </div>

      <p className="about-desc">
        观星台：查看你已 Star 的仓库发布了哪些新版本，区分正式版与测试版，并与你的基线版本对账。
      </p>

      <dl className="about-list">
        <div className="about-row">
          <dt>开源许可</dt>
          <dd>MIT License</dd>
        </div>
        <div className="about-row">
          <dt>代码仓库</dt>
          <dd>
            <button type="button" className="link-btn" onClick={() => void ui.openExternal(REPO_URL)}>
              ASlien/starCheck
              <IconExternal size={12} />
            </button>
          </dd>
        </div>
        <div className="about-row">
          <dt>数据存储</dt>
          <dd>仓库缓存、基线、分类与登录凭据仅保存在本机，不上传任何服务器。</dd>
        </div>
        <div className="about-row">
          <dt>网络访问</dt>
          <dd>仅访问 GitHub 白名单只读端点（当前用户、已 Star 仓库与 Releases）；不搜索、不写入。</dd>
        </div>
      </dl>
    </section>
  );
}
