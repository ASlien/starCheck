import { t } from '@/hooks';
import { OrbitMark } from '@/assets/brand';
import { Spinner } from '@/components/Spinner';

/** 启动屏（bootstrapping）：品牌标识 + 轨道加载，≤1.5s（PRD §8.4）。 */
export function BootScreen() {
  return (
    <div className="boot-screen" data-testid="boot-screen">
      <div className="boot-orbit" aria-hidden="true">
        <OrbitMark size={42} className="boot-mark" />
      </div>
      <div className="boot-wordmark" aria-hidden="true">
        starCheck
        <span className="boot-cn-name">{t('auth.brandCnName')}</span>
      </div>
      <div className="boot-status" role="status" aria-live="polite">
        <Spinner size={12} />
        <span>{t('auth.bootRestoring')}</span>
      </div>
    </div>
  );
}
