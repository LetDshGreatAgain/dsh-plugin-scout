import { describe, expect, it } from 'vitest'
import { buildIndexDocs, search } from './bm25.js'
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
