import { describe, expect, it } from 'vitest';
import {
  DEFAULT_UPDATE_PROXY,
  DEFAULT_UPDATE_ROUTE,
  PROXY_FALLBACK_LABEL,
  UPDATE_PROXY_PRESETS,
  UPDATE_ROUTE_OPTIONS,
  buildProxyDownloadUrl,
  normalizeProxyPrefix,
  proxyHostLabel,
} from '@/lib/update-route';

/**
 * v1.1.4：下载线路纯逻辑（normalizeProxyPrefix / buildProxyDownloadUrl / proxyHostLabel）。
 * 零依赖、零网络；与 electron/main.cjs 的同名规则保持一致的对外行为。
 */

const GH_URL = 'https://github.com/ASlien/starCheck/releases/download/v1.4.0/starCheck-1.4.0-win-x64-setup.exe';

describe('update-route 常量', () => {
  it('默认值与内置预设（不包含已退役的 ghfast.top）', () => {
    expect(UPDATE_ROUTE_OPTIONS).toEqual(['auto', 'direct', 'proxy']);
    expect(DEFAULT_UPDATE_ROUTE).toBe('auto');
    expect(DEFAULT_UPDATE_PROXY).toBe('https://gh-proxy.com/');
    expect(UPDATE_PROXY_PRESETS).toEqual(['https://gh-proxy.com/', 'https://gh-proxy.org/']);
    expect(UPDATE_PROXY_PRESETS.join(' ')).not.toContain('ghfast');
    expect(PROXY_FALLBACK_LABEL).toBe('proxy');
    // 每个预设自身都能通过归一化（保持原样）
    for (const preset of UPDATE_PROXY_PRESETS) expect(normalizeProxyPrefix(preset)).toBe(preset);
  });
});

describe('update-route.normalizeProxyPrefix', () => {
  it('自动补尾部斜杠、保留路径、去首尾空白', () => {
    expect(normalizeProxyPrefix('https://gh-proxy.com')).toBe('https://gh-proxy.com/');
    expect(normalizeProxyPrefix('  https://gh-proxy.com/  ')).toBe('https://gh-proxy.com/');
    expect(normalizeProxyPrefix('https://proxy.example.com/gh')).toBe('https://proxy.example.com/gh/');
    expect(normalizeProxyPrefix('https://proxy.example.com/gh/')).toBe('https://proxy.example.com/gh/');
    expect(normalizeProxyPrefix('https://proxy.example.com:8443/gh')).toBe('https://proxy.example.com:8443/gh/');
  });

  it('非 https / 带凭证 / 带 query 或 hash / 空 host / 超长 / 非字符串 → null', () => {
    const bad: unknown[] = [
      'http://gh-proxy.com/',
      'ftp://gh-proxy.com/',
      'gh-proxy.com',
      'https://user:pass@gh-proxy.com/',
      'https://gh-proxy.com/?a=1',
      'https://gh-proxy.com/#frag',
      'https:///only-path',
      'https://',
      '',
      '   ',
      `https://gh-proxy.com/${'a'.repeat(300)}`,
      null,
      undefined,
      42,
      {},
      ['https://gh-proxy.com/'],
    ];
    for (const raw of bad) {
      expect(normalizeProxyPrefix(raw), String(raw)).toBeNull();
    }
  });
});

describe('update-route.buildProxyDownloadUrl', () => {
  it('合法前缀 + starCheck 下载地址 → 前缀直拼（不做 URL 重编码）', () => {
    expect(buildProxyDownloadUrl(GH_URL, 'https://gh-proxy.com/')).toBe(`https://gh-proxy.com/${GH_URL}`);
    expect(buildProxyDownloadUrl(GH_URL, 'https://gh-proxy.com')).toBe(`https://gh-proxy.com/${GH_URL}`);
    expect(buildProxyDownloadUrl(GH_URL, 'https://proxy.example.com/gh')).toBe(`https://proxy.example.com/gh/${GH_URL}`);
  });

  it('路径大小写不敏感', () => {
    const lower = 'https://github.com/aslien/starcheck/releases/download/v1.4.0/starCheck-1.4.0-win-x64-setup.exe';
    expect(buildProxyDownloadUrl(lower, 'https://gh-proxy.com/')).toBe(`https://gh-proxy.com/${lower}`);
  });

  it('非 starCheck 路径 / 非 github.com / 非 https / 非法前缀 → null', () => {
    const badUrls = [
      'https://github.com/other/repo/releases/download/v1.4.0/x.exe',
      'https://github.com/ASlien/starCheck/releases/download/',
      'https://github.com/ASlien/starCheck/releases/latest',
      'https://objects.githubusercontent.com/ASlien/starCheck/releases/download/v1.4.0/x.exe',
      'http://github.com/ASlien/starCheck/releases/download/v1.4.0/x.exe',
      'https://user:pass@github.com/ASlien/starCheck/releases/download/v1.4.0/x.exe',
      'https://evil.example/x.exe',
      '',
    ];
    for (const url of badUrls) {
      expect(buildProxyDownloadUrl(url, 'https://gh-proxy.com/'), url).toBeNull();
    }
    for (const prefix of ['http://gh-proxy.com/', 'https://gh-proxy.com/?a=1', '', 'nope']) {
      expect(buildProxyDownloadUrl(GH_URL, prefix), prefix).toBeNull();
    }
  });
});

describe('update-route.proxyHostLabel', () => {
  it('返回 hostname；非法前缀回退 proxy', () => {
    expect(proxyHostLabel('https://gh-proxy.com/')).toBe('gh-proxy.com');
    expect(proxyHostLabel('https://gh-proxy.org/')).toBe('gh-proxy.org');
    expect(proxyHostLabel('https://proxy.example.com/gh/')).toBe('proxy.example.com');
    expect(proxyHostLabel('http://gh-proxy.com/')).toBe('proxy');
    expect(proxyHostLabel('')).toBe('proxy');
    expect(proxyHostLabel('not a url')).toBe('proxy');
  });
});
