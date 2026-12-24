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
        <span className="boot-cn-name">观星台</span>
      </div>
      <div className="boot-status" role="status" aria-live="polite">
        <Spinner size={12} />
        <span>正在恢复会话…</span>
      </div>
    </div>
  );
}
