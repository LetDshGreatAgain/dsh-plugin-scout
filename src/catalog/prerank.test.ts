import { describe, expect, it } from 'vitest'
import { matchesTerm, prerank } from './prerank.js'
import type { Entry } from './types.js'

function entry(repo: string, name: string, description: string, maturity: number, keywords: string[] = []): Entry {
  return {
    repo,
    name,
    description,
    keywords,
    stars: 10,
    lastCommit: '2026-12-09T00:00:00Z',
    license: 'MIT',
    archived: false,
    maturity,
    variants: [],
  }
}

describe('prerank', () => {
  it('orders equal bm25 candidates by maturity', () => {
    const ranked = prerank(
      [
        { entry: entry('o/low', 'low', 'x', 10), bm25: 1 },
        { entry: entry('o/high', 'high', 'x', 80), bm25: 1 },
        { entry: entry('o/mid', 'mid', 'x', 40), bm25: 1 },
      ],
      { limit: 12 },
    )
    expect(ranked.map((r) => r.entry.repo)).toEqual(['o/high', 'o/mid', 'o/low'])
  })

  it('boosts entries matching the profile', () => {
    const ranked = prerank(
      [
        { entry: entry('o/plain', 'plain', 'a generic helper', 50), bm25: 1 },
        { entry: entry('o/py', 'py-helper', 'works with python dataframes', 50), bm25: 1 },
      ],
      { profile: { stacks: ['python'] }, limit: 12 },
    )
    expect(ranked[0]?.entry.repo).toBe('o/py')
    expect(ranked[0]?.profileHits).toBeGreaterThan(0)
  })

  it('excludes names listed in avoid', () => {
    const ranked = prerank(
      [
        { entry: entry('o/keep', 'keep', 'x', 50), bm25: 1 },
        { entry: entry('o/banned', 'banned-plugin', 'x', 90), bm25: 1 },
      ],
      { profile: { avoid: ['banned'] }, limit: 12 },
    )
    expect(ranked.map((r) => r.entry.repo)).toEqual(['o/keep'])
  })

  it('breaks ties by repo name for stable output', () => {
    const ranked = prerank(
      [
        { entry: entry('o/zeta', 'zeta', 'x', 50), bm25: 1 },
        { entry: entry('o/alpha', 'alpha', 'x', 50), bm25: 1 },
      ],
      { limit: 12 },
    )
    expect(ranked.map((r) => r.entry.repo)).toEqual(['o/alpha', 'o/zeta'])
  })

  it('honours the limit', () => {
    const many = Array.from({ length: 20 }, (_, i) => ({
      entry: entry(`o/p${i}`, `p${i}`, 'x', 50),
      bm25: 1,
    }))
    expect(prerank(many, { limit: 5 })).toHaveLength(5)
  })

  it('matches ASCII profile terms on word boundaries, not substrings', () => {
    const ranked = prerank(
      [
        { entry: entry('o/google', 'google-tools', 'cloud sdk', 50), bm25: 1 },
        { entry: entry('o/mongo', 'mongo-sync', 'database helper', 50), bm25: 1 },
        { entry: entry('o/go', 'go-helper', 'cli toolkit', 50), bm25: 1 },
      ],
      { profile: { languages: ['go'] }, limit: 12 },
    )
    expect(ranked.map((r) => r.entry.repo)).toEqual(['o/go', 'o/google', 'o/mongo'])
    expect(ranked[0]?.profileHits).toBe(1)
    expect(ranked[1]?.profileHits).toBe(0)
  })

  it('matches CJK profile terms as substrings', () => {
    const ranked = prerank(
      [
        { entry: entry('o/game', 'game-kit', '游戏开发辅助插件', 50), bm25: 1 },
        { entry: entry('o/web', 'web-kit', '前端脚手架', 50), bm25: 1 },
      ],
      { profile: { tasks: ['游戏开发'] }, limit: 12 },
    )
    expect(ranked[0]?.entry.repo).toBe('o/game')
    expect(ranked[0]?.profileHits).toBe(1)
  })

  it('exposes matchesTerm for reuse by CLI and install paths', () => {
    expect(matchesTerm('go-helper cli toolkit', 'go')).toBe(true)
    expect(matchesTerm('google-tools cloud sdk', 'go')).toBe(false)
    expect(matchesTerm('游戏开发辅助插件', '游戏开发')).toBe(true)
    expect(matchesTerm('x', 'ts')).toBe(false)
  })
})
