import { getPlatform } from '@/lib/platform';

/**
 * 全应用唯一外链出口（INTERFACE §8.1 / §13）。
 * url 为 null/undefined/'' → 立即返回 false，不发任何调用；否则 platform.openExternal：
 * ok → true；err（UNSAFE_URL / PLATFORM_ERROR）→ false（不抛异常）。
 */
export async function openExternalUrl(url: string | null | undefined): Promise<boolean> {
  if (typeof url !== 'string' || url === '') return false;
  try {
    const r = await getPlatform().openExternal(url);
    return r.ok === true;
  } catch {
    return false;
  }
}
