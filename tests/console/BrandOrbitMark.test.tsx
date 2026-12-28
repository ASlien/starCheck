import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { OrbitMark } from '@/assets/brand';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const STAR_PATH =
  'M 256.0 102.0 L 291.27 207.46 L 402.46 208.41 L 313.06 274.54 L 346.52 380.59 L 256.0 316.0 L 165.48 380.59 L 198.94 274.54 L 109.54 208.41 L 220.73 207.46 Z';

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('console.OrbitMark · 01 轨道星徽品牌统一', () => {
  it('渲染全彩 01 定稿：深空渐变底、内描边、紫环、金黄五角星与卫星点，保留签名与可访问性属性', () => {
    act(() =>
      root.render(<OrbitMark size={20} className="topbar-brand-mark" />),
    );
    const svg = container.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('width')).toBe('20');
    expect(svg?.getAttribute('height')).toBe('20');
    expect(svg?.getAttribute('viewBox')).toBe('0 0 512 512');
    expect(svg?.getAttribute('class')).toBe('topbar-brand-mark');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.getAttribute('focusable')).toBe('false');

    const html = svg?.outerHTML ?? '';
    expect(html).toContain('#13263D');
    expect(html).toContain('#070B14');
    expect(html).toContain('#2A2146');
    expect(html).toContain('#7E56D8');
    expect(html).toContain('#B98CFF');
    expect(html).toContain('#D4B6FF');
    expect(html).toContain('#FFF0A8');
    expect(html).toContain('#FFC21A');
    expect(html).toContain('#F5A400');
    expect(html).toContain('rx="112"');
    expect(html).toContain('x="8" y="8" width="496" height="496" rx="104"');
    expect(html).toContain('cx="256" cy="256" rx="184" ry="76" transform="rotate(-28 256 256)"');
    expect(html).toContain(STAR_PATH);
    expect(html).toContain('cx="418" cy="169" r="27"');
    expect(svg?.querySelectorAll('defs linearGradient')).toHaveLength(2);
    expect(svg?.querySelectorAll('defs radialGradient')).toHaveLength(1);
  });

  it('同页 4 处同时渲染时渐变 id 全局唯一，且每个 url(#...) 均能在同 SVG defs 内解析', () => {
    act(() =>
      root.render(
        <>
          <OrbitMark size={20} />
          <OrbitMark size={34} />
          <OrbitMark size={38} />
          <OrbitMark size={42} />
        </>,
      ),
    );
    const svgs = Array.from(container.querySelectorAll('svg'));
    expect(svgs).toHaveLength(4);
    const allIds = Array.from(container.querySelectorAll('[id]')).map((node) => node.id);
    expect(new Set(allIds).size).toBe(allIds.length);
    expect(allIds).toHaveLength(12); // 3 渐变 × 4 实例

    for (const svg of svgs) {
      const localIds = new Set(Array.from(svg.querySelectorAll('defs [id]')).map((node) => node.id));
      expect(localIds.size).toBe(3);
      const refs = Array.from(svg.outerHTML.matchAll(/url\(#([^)]+)\)/g)).map((m) => m[1] ?? '');
      expect(refs).toHaveLength(3);
      for (const ref of refs) expect(localIds.has(ref)).toBe(true);
    }
  });

  it('顶栏 / 关于 / 启动页 / 登录页四处统一引用 OrbitMark，EmptyOrbit 仍供空态使用', () => {
    const read = (p: string) => readFileSync(resolve(process.cwd(), p), 'utf8');
    expect(read('src/features/console/TopBar.tsx')).toContain('<OrbitMark size={20}');
    expect(read('src/features/settings/AboutSection.tsx')).toContain('<OrbitMark size={34}');
    expect(read('src/features/auth/BootScreen.tsx')).toContain('<OrbitMark size={42}');
    expect(read('src/features/auth/LoginScreen.tsx')).toContain('<OrbitMark size={38}');
    expect(read('src/features/console/EmptyStates.tsx')).toContain('<EmptyOrbit');
    expect(read('src/assets/brand.tsx')).toContain('EmptyOrbit');
  });
});
