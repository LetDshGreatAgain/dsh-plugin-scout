import type { ProfileTerms } from './store.js'

export type TermField = keyof ProfileTerms

export interface LexiconEntry {
  field: TermField
  term: string
  pattern: RegExp
}

/** ASCII 词：两侧不能是字母数字，避免 go 命中 good、test 命中 latest。 */
function word(...words: string[]): RegExp {
  const alternation = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')
  return new RegExp(`(?<![a-z0-9])(?:${alternation})(?![a-z0-9])`, 'i')
}

/** 中文/符号词：直接包含匹配。 */
function zh(...words: string[]): RegExp {
  const alternation = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')
  return new RegExp(alternation, 'i')
}

/** 保守词表：只收常见技术栈/语言/任务，宁可少推也不乱推。 */
export const LEXICON: LexiconEntry[] = [
  // languages
  { field: 'languages', term: 'python', pattern: word('python', 'py') },
  { field: 'languages', term: 'typescript', pattern: word('typescript', 'ts') },
  { field: 'languages', term: 'javascript', pattern: word('javascript', 'js') },
  { field: 'languages', term: 'rust', pattern: word('rust') },
  { field: 'languages', term: 'go', pattern: word('golang', 'go') },
  { field: 'languages', term: 'java', pattern: word('java') },
  { field: 'languages', term: 'kotlin', pattern: word('kotlin') },
  { field: 'languages', term: 'swift', pattern: word('swift') },
  { field: 'languages', term: 'c++', pattern: zh('c\\+\\+') },
  { field: 'languages', term: 'c#', pattern: zh('c#') },
  { field: 'languages', term: 'php', pattern: word('php') },
  { field: 'languages', term: 'sql', pattern: word('sql') },
  { field: 'languages', term: 'powershell', pattern: word('powershell', 'pwsh') },
  { field: 'languages', term: 'lua', pattern: word('lua') },

  // stacks
  { field: 'stacks', term: 'vue', pattern: word('vue') },
  { field: 'stacks', term: 'react', pattern: word('react') },
  { field: 'stacks', term: 'next.js', pattern: word('nextjs', 'next.js') },
  { field: 'stacks', term: 'node.js', pattern: word('nodejs', 'node.js') },
  { field: 'stacks', term: 'electron', pattern: word('electron') },
  { field: 'stacks', term: 'docker', pattern: word('docker') },
  { field: 'stacks', term: 'kubernetes', pattern: word('kubernetes', 'k8s') },
  { field: 'stacks', term: 'postgresql', pattern: word('postgresql', 'postgres') },
  { field: 'stacks', term: 'sqlite', pattern: word('sqlite') },
  { field: 'stacks', term: 'redis', pattern: word('redis') },
  { field: 'stacks', term: 'vite', pattern: word('vite') },
  { field: 'stacks', term: 'vitest', pattern: word('vitest') },
  { field: 'stacks', term: 'fastapi', pattern: word('fastapi') },
  { field: 'stacks', term: 'django', pattern: word('django') },
  { field: 'stacks', term: 'unity', pattern: word('unity') },
  { field: 'stacks', term: 'deepseek harness / dsh', pattern: zh('deepseek\\s*harness', 'dsh') },
  { field: 'stacks', term: 'github actions', pattern: zh('github actions') },

  // tasks
  { field: 'tasks', term: '爬虫/抓取', pattern: zh('爬虫', '抓取', 'scraping', 'scraper') },
  { field: 'tasks', term: '数据分析', pattern: zh('数据分析', '数据清洗', '统计分析') },
  { field: 'tasks', term: '量化', pattern: zh('量化', '回测') },
  { field: 'tasks', term: '文档写作', pattern: zh('文档', '写作', '说明书') },
  { field: 'tasks', term: '部署/运维', pattern: zh('部署', '上线', '运维', '发布') },
  { field: 'tasks', term: '测试', pattern: zh('测试', '单测') },
  { field: 'tasks', term: '视频/音频', pattern: zh('视频', '音频', '字幕', '剪辑') },
  { field: 'tasks', term: '游戏开发', pattern: zh('游戏', 'unity', 'mod') },
  { field: 'tasks', term: '插件/skill 开发', pattern: zh('插件', 'skill', 'mcp') },
  { field: 'tasks', term: '自动化脚本', pattern: zh('自动化', '批量') },
  { field: 'tasks', term: '重构/调试', pattern: zh('重构', '调试', '排查') },
  { field: 'tasks', term: '代码审查', pattern: zh('代码审查', 'review') },
  { field: 'tasks', term: '翻译', pattern: zh('翻译') },
]

/** 否定句式：同句内出现则整句不算命中（「不要用 Python」不推 Python）。 */
export const NEGATION = /(不用|不需要|不要|别用|不想|讨厌|避免|拒绝|勿|avoid|don'?t use)/i

const SENTENCE_SPLIT = /[。！？!?；;\n]/u

/** 按句切分文本，过滤否定句。 */
export function affirmativeSentences(text: string): string[] {
  return text
    .split(SENTENCE_SPLIT)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 0 && !NEGATION.test(sentence))
}

/** 一句话里命中的词条（同句同词条只算一次）。 */
export function matchTerms(sentence: string): LexiconEntry[] {
  const hits: LexiconEntry[] = []
  for (const entry of LEXICON) {
    if (entry.pattern.test(sentence)) hits.push(entry)
  }
  return hits
}
