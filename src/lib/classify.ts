/**
 * 自动分类规则（INTERFACE §6.5，确定性、代码常量化、纯函数）。
 * 顺序：① 只用 topics（原始 topic 全等或切分 token 全等）按优先级匹配全部规则 →
 * ② 只用 name 切分 token 按优先级匹配全部规则 → ③ language 查表 → ④ 未分类。
 */
import type { StarredRepo } from './types';

export const CATEGORY_NAMES = [
  '学习与资源',
  'AI 与应用',
  '移动与跨端',
  '前端与 UI',
  '后端与云原生',
  '数据与算法',
  '开发工具',
  '安全与网络',
  '未分类',
] as const; // 顺序即匹配优先级；最后一项为兜底

export type CategoryName = (typeof CATEGORY_NAMES)[number];

export interface CategoryRule {
  category: CategoryName;
  keywords: readonly string[];
}

/** CATEGORY_RULES 不含 '未分类'；顺序 = 匹配优先级。 */
export const CATEGORY_RULES: readonly CategoryRule[] = [
  {
    category: '学习与资源',
    keywords: [
      'awesome',
      'awesome-list',
      'tutorial',
      'tutorials',
      'course',
      'courses',
      'book',
      'books',
      'interview',
      'interviews',
      'roadmap',
      'learning-notes',
      'examples',
      'example',
      'cheatsheet',
      'cheatsheets',
      'notes',
      'guide',
      'guides',
      'resources',
      'study',
      'leetcode',
    ],
  },
  {
    category: 'AI 与应用',
    keywords: [
      'ai',
      'llm',
      'llms',
      'gpt',
      'chatgpt',
      'agent',
      'agents',
      'ml',
      'machine-learning',
      'deep-learning',
      'pytorch',
      'tensorflow',
      'langchain',
      'rag',
      'openai',
      'claude',
      'gemini',
      'llama',
      'stable-diffusion',
      'diffusion',
      'transformer',
      'transformers',
      'embedding',
      'embeddings',
      'vector-database',
      'chatbot',
      'mcp',
      'llmops',
      'inference',
      'fine-tuning',
      'copilot',
      'prompt-engineering',
      'prompts',
      'nlp',
      'computer-vision',
      'generative-ai',
    ],
  },
  {
    category: '移动与跨端',
    keywords: [
      'android',
      'ios',
      'flutter',
      'react-native',
      'swiftui',
      'kotlin',
      'mobile',
      'miniprogram',
      'wechat',
      'wechat-miniprogram',
      'harmonyos',
      'capacitor',
      'cordova',
      'ionic',
      'jetpack-compose',
      'expo',
    ],
  },
  {
    category: '前端与 UI',
    keywords: [
      'react',
      'reactjs',
      'vue',
      'vuejs',
      'vue3',
      'angular',
      'svelte',
      'sveltekit',
      'nextjs',
      'next.js',
      'nuxt',
      'nuxtjs',
      'remix',
      'astro',
      'tailwind',
      'tailwindcss',
      'css',
      'scss',
      'sass',
      'html',
      'frontend',
      'front-end',
      'ui',
      'ux',
      'design-system',
      'component-library',
      'storybook',
      'vite',
      'webpack',
      'electron',
      'redux',
      'zustand',
      'jquery',
      'bootstrap',
    ],
  },
  {
    category: '后端与云原生',
    keywords: [
      'backend',
      'back-end',
      'server',
      'api',
      'rest-api',
      'graphql',
      'microservice',
      'microservices',
      'docker',
      'kubernetes',
      'k8s',
      'cloud-native',
      'serverless',
      'nginx',
      'redis',
      'devops',
      'ci-cd',
      'self-hosted',
      'kafka',
      'rabbitmq',
      'message-queue',
      'distributed-systems',
      'spring-boot',
      'django',
      'flask',
      'fastapi',
      'nodejs',
      'node',
      'grpc',
      'express',
    ],
  },
  {
    category: '数据与算法',
    keywords: [
      'data',
      'database',
      'databases',
      'sql',
      'nosql',
      'analytics',
      'visualization',
      'etl',
      'spark',
      'pandas',
      'jupyter',
      'statistics',
      'algorithm',
      'algorithms',
      'bigdata',
      'data-science',
      'data-analysis',
      'data-visualization',
      'data-engineering',
      'bi',
      'airflow',
      'dbt',
      'clickhouse',
      'elasticsearch',
    ],
  },
  {
    category: '开发工具',
    keywords: [
      'cli',
      'terminal',
      'devtools',
      'developer-tools',
      'ide',
      'editor',
      'vim',
      'neovim',
      'vscode',
      'git',
      'sdk',
      'debugger',
      'debugging',
      'lint',
      'linter',
      'eslint',
      'prettier',
      'compiler',
      'build-tools',
      'package-manager',
      'dotfiles',
      'shell',
      'bash',
      'zsh',
      'tmux',
      'formatter',
    ],
  },
  {
    category: '安全与网络',
    keywords: [
      'security',
      'cybersecurity',
      'pentest',
      'penetration-testing',
      'hacking',
      'crypto',
      'cryptography',
      'encryption',
      'vpn',
      'proxy',
      'firewall',
      'network',
      'networking',
      'privacy',
      'osint',
      'malware',
      'reverse-engineering',
    ],
  },
];

/** language 兜底表：键为 GitHub 语言名精确值。 */
export const LANGUAGE_FALLBACK: Readonly<Record<string, CategoryName>> = {
  TypeScript: '前端与 UI',
  JavaScript: '前端与 UI',
  Vue: '前端与 UI',
  Svelte: '前端与 UI',
  Astro: '前端与 UI',
  HTML: '前端与 UI',
  CSS: '前端与 UI',
  SCSS: '前端与 UI',
  Less: '前端与 UI',
  Python: 'AI 与应用',
  'Jupyter Notebook': '数据与算法',
  Go: '后端与云原生',
  Rust: '后端与云原生',
  Java: '后端与云原生',
  C: '后端与云原生',
  'C++': '后端与云原生',
  'C#': '后端与云原生',
  PHP: '后端与云原生',
  Ruby: '后端与云原生',
  Elixir: '后端与云原生',
  Erlang: '后端与云原生',
  Shell: '后端与云原生',
  Dockerfile: '后端与云原生',
  HCL: '后端与云原生',
  Zig: '后端与云原生',
  Lua: '后端与云原生',
  Kotlin: '移动与跨端',
  Swift: '移动与跨端',
  Dart: '移动与跨端',
  'Objective-C': '移动与跨端',
  'Objective-C++': '移动与跨端',
  PowerShell: '开发工具',
  'Vim Script': '开发工具',
  Batchfile: '开发工具',
  Makefile: '开发工具',
};

export type ClassifyInput = Pick<StarredRepo, 'topics' | 'language' | 'name'>;

const split = (s: string): string[] =>
  s
    .toLowerCase()
    .trim()
    .split(/[-_./\s]+/)
    .filter(Boolean);

export function classifyRepo(repo: ClassifyInput): CategoryName {
  const topicList = Array.isArray(repo.topics) ? repo.topics : [];
  const rawTopics = topicList
    .map((t) => (typeof t === 'string' ? t.trim().toLowerCase() : ''))
    .filter((t) => t !== '');
  const topicTokens = new Set<string>();
  for (const t of rawTopics) {
    for (const tok of split(t)) topicTokens.add(tok);
  }
  const nameTokens = new Set<string>(split(typeof repo.name === 'string' ? repo.name : ''));

  // ① 只用 topics（原始 topic 全等或切分后的 token 全等）
  for (const rule of CATEGORY_RULES) {
    if (rule.keywords.some((kw) => rawTopics.includes(kw) || topicTokens.has(kw))) return rule.category;
  }
  // ② 只用 name 切分 token
  for (const rule of CATEGORY_RULES) {
    if (rule.keywords.some((kw) => nameTokens.has(kw))) return rule.category;
  }
  // ③ language 兜底
  const lang = typeof repo.language === 'string' ? repo.language.trim() : '';
  if (lang !== '' && Object.prototype.hasOwnProperty.call(LANGUAGE_FALLBACK, lang)) {
    return LANGUAGE_FALLBACK[lang] as CategoryName;
  }
  return '未分类';
}

export function isCategoryName(value: string): value is CategoryName {
  return (CATEGORY_NAMES as readonly string[]).includes(value);
}
