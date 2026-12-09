import { describe, expect, it } from 'vitest'
import { buildIndexDocs, expandTerms, search, tokenize } from './bm25.js'
import type { Entry } from './types.js'

function entry(repo: string, name: string, description: string, keywords: string[] = []): Entry {
  return {
    repo,
    name,
    description,
    keywords,
    stars: 10,
    lastCommit: '2026-12-09T00:00:00Z',
    license: 'MIT',
    archived: false,
    maturity: 50,
    variants: [],
  }
}

const corpus: Entry[] = [
  entry('acme/web-search', 'dsh-web-search', '搜索网页并抓取正文', ['web', 'search']),
  entry('acme/wallpaper', 'dsh-wallpaper-engine', '把壁纸引擎搬进界面', ['wallpaper']),
  entry('acme/memory', 'dsh-memory', '长期记忆与检索', ['memory']),
  entry('acme/tts', 'dsh-tts', '把文字读出来', ['voice']),
  entry('acme/git', 'dsh-git-guardrails', '拦截危险的 git 命令', ['git']),
  entry('acme/translate', 'dsh-translate', '翻译选中文本', ['translate']),
  entry('acme/obsidian', 'dsh-obsidian', '同步笔记库', ['notes']),
  entry('acme/skills', 'skills-collection', '一堆可复用技能', ['skill']),
]

describe('bm25', () => {
  const docs = buildIndexDocs(corpus)

  it('ranks the web-search plugin first for "web search"', () => {
    const hits = search(docs, 'web search', 5)
    expect(hits.length).toBeGreaterThan(0)
    expect(hits[0]?.id).toBe('acme/web-search')
  })

  it('returns nothing for an empty query', () => {
    expect(search(docs, '', 5)).toEqual([])
    expect(search(docs, '   ', 5)).toEqual([])
  })

  it('returns nothing for an unknown term', () => {
    expect(search(docs, 'quantum-bogus', 5)).toEqual([])
  })

  it('keeps order stable when a query term repeats', () => {
    const once = search(docs, 'search', 8).map((h) => h.id)
    const twice = search(docs, 'search search', 8).map((h) => h.id)
    expect(twice).toEqual(once)
  })

  it('splits CJK into single characters so 中文查询也能命中', () => {
    const hits = search(docs, '记忆', 5)
    expect(hits[0]?.id).toBe('acme/memory')
  })
})

describe('expandTerms', () => {
  it('maps 中文口头语到索引里的英文词', () => {
    expect(expandTerms('记忆')).toContain('memory')
    expect(expandTerms('邮件')).toContain('email')
    expect(expandTerms('游戏 开发')).toContain('game')
  })

  it('maps 英文缩写到全称', () => {
    expect(expandTerms('pdf')).toContain('document')
    expect(expandTerms('PPT')).toContain('pptx')
  })

  it('dedupes and keeps the original tokens', () => {
    const terms = expandTerms('memory 记忆')
    expect(terms.filter((t) => t === 'memory')).toHaveLength(1)
    expect(terms).toContain('记忆')
  })
})

describe('tokenize 复数还原', () => {
  const cases: Array<[string, string, string]> = [
    ['plugins', 'plugin', 'plugins'],
    ['hooks', 'hook', 'hooks'],
    ['stories', 'story', 'stories'],
  ]
  for (const [input, singular, original] of cases) {
    it(`tokenizes ${input} into ${original} + ${singular}`, () => {
      const tokens = tokenize(input)
      expect(tokens).toContain(original)
      expect(tokens).toContain(singular)
    })
  }

  it('leaves -ss words and short words alone', () => {
    expect(tokenize('class')).toEqual(['class'])
    expect(tokenize('css')).toEqual(['css'])
    expect(tokenize('ts')).toEqual(['ts'])
  })
})
