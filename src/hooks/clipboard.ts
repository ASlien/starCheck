import { getPlatform } from '@/lib/platform';

/**
 * 全应用唯一剪贴板写入口（INTERFACE §8.1）：设备码面板「复制授权码」专用。
 * text 为 null/undefined/'' → 立即返回 false，不发任何调用；否则 platform.copyText：ok → true；err → false。
 */
export async function copyText(text: string | null | undefined): Promise<boolean> {
  if (typeof text !== 'string' || text === '') return false;
  try {
    const r = await getPlatform().copyText(text);
    return r.ok === true;
  } catch {
    return false;
  }
}
