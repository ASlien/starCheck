import { describe, expect, it } from 'vitest';
import {
  CATEGORY_NAMES,
  CATEGORY_RULES,
  LANGUAGE_FALLBACK,
  classifyRepo,
  isCategoryName,
  type CategoryName,
} from '@/lib/classify';

const repo = (topics: string[], language: string | null, name: string) => ({ topics, language, name });

describe('classify.classifyRepo（契约样例）', () => {
  it('话题命中优先于语言兜底', () => {
    expect(classifyRepo(repo(['awesome', 'react'], 'JavaScript', 'x'))).toBe('学习与资源');
  });

  it('machine-learning 不落入学习与资源', () => {
    expect(classifyRepo(repo(['machine-learning'], 'Python', 'm'))).toBe('AI 与应用');
  });

  it('react-native 归移动与跨端（先于前端）', () => {
    expect(classifyRepo(repo(['react-native'], 'TypeScript', 'app'))).toBe('移动与跨端');
  });

  it('react + docker → 前端与 UI（前端优先于后端）', () => {
    expect(classifyRepo(repo(['react', 'docker'], 'TypeScript', 'x'))).toBe('前端与 UI');
  });

  it('无 topics 的 Go 仓库按语言归后端与云原生', () => {
    expect(classifyRepo(repo([], 'Go', 'gin'))).toBe('后端与云原生');
  });

  it('design-system topic（语言缺失）→ 前端与 UI', () => {
    expect(classifyRepo(repo(['design-system'], null, 'ui-kit'))).toBe('前端与 UI');
  });

  it('均无命中 → 未分类', () => {
    expect(classifyRepo(repo([], null, 'acme-tool'))).toBe('未分类');
  });

  it('name token 命中先于 language 兜底', () => {
    expect(classifyRepo(repo([], 'Rust', 'awesome-rust'))).toBe('学习与资源');
  });
});

describe('classify 规则表与常量', () => {
  it('CATEGORY_NAMES 为 9 个预置分类，顺序固定', () => {
    expect(CATEGORY_NAMES).toEqual([
      '学习与资源',
      'AI 与应用',
      '移动与跨端',
      '前端与 UI',
      '后端与云原生',
      '数据与算法',
      '开发工具',
      '安全与网络',
      '未分类',
    ]);
  });

  it('CATEGORY_RULES 不含“未分类”，且顺序与 CATEGORY_NAMES 前 8 项一致', () => {
    expect(CATEGORY_RULES.length).toBe(8);
    expect(CATEGORY_RULES.map((r) => r.category)).toEqual(CATEGORY_NAMES.slice(0, 8));
    for (const r of CATEGORY_RULES) {
      expect(r.keywords.length).toBeGreaterThan(10);
      for (const kw of r.keywords) {
        expect(kw).toBe(kw.toLowerCase());
        expect(kw.trim()).toBe(kw);
        expect(kw.length).toBeGreaterThan(0);
      }
    }
  });

  it('每个规则的关键词（作为 topic）都能归入该分类', () => {
    for (const rule of CATEGORY_RULES) {
      for (const kw of rule.keywords) {
        const got = classifyRepo(repo([kw], null, 'x'));
        expect(got, `topic=${kw}`).toBe(rule.category);
      }
    }
  });

  it('LANGUAGE_FALLBACK 的值全部是合法分类', () => {
    for (const lang of Object.keys(LANGUAGE_FALLBACK)) {
      const cat = LANGUAGE_FALLBACK[lang] as CategoryName;
      expect(CATEGORY_NAMES).toContain(cat);
    }
    expect(LANGUAGE_FALLBACK.TypeScript).toBe('前端与 UI');
    expect(LANGUAGE_FALLBACK.Python).toBe('AI 与应用');
    expect(LANGUAGE_FALLBACK['Jupyter Notebook']).toBe('数据与算法');
    expect(LANGUAGE_FALLBACK.Kotlin).toBe('移动与跨端');
    expect(LANGUAGE_FALLBACK.Makefile).toBe('开发工具');
    expect(LANGUAGE_FALLBACK.Dockerfile).toBe('后端与云原生');
  });

  it('每个 language 兜底项都能生效', () => {
    for (const lang of Object.keys(LANGUAGE_FALLBACK)) {
      const got = classifyRepo(repo([], lang, 'zzz'));
      expect(got, `language=${lang}`).toBe(LANGUAGE_FALLBACK[lang]);
    }
  });

  it('isCategoryName', () => {
    expect(isCategoryName('未分类')).toBe(true);
    expect(isCategoryName('前端与 UI')).toBe(true);
    expect(isCategoryName('前端')).toBe(false);
    expect(isCategoryName('')).toBe(false);
  });

  it('空/非法输入不抛异常', () => {
    expect(classifyRepo({ topics: [], language: null, name: '' })).toBe('未分类');
    expect(classifyRepo({ topics: ['  ', 'REACT'], language: null, name: 'x' })).toBe('前端与 UI');
    expect(classifyRepo({ topics: [], language: '  ', name: 'x' })).toBe('未分类');
  });
});
