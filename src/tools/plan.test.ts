import { describe, expect, it } from 'vitest'
import { scoutFind } from './find.js'
import { pickVariants, scoutPlan, type PlanDeps } from './plan.js'
import type { Entry, Variant } from '../catalog/types.js'
import type { NativeFeature } from '../catalog/native.js'
import type { IndexMeta } from '../catalog/store.js'

function entry(
  repo: string,
  name: string,
  description: string,
  maturity = 50,
  keywords: string[] = [],
  stars = 100,
): Entry {
  return {
    repo,
    name,
    description,
    keywords,
    stars,
    lastCommit: '2026-12-09T00:00:00Z',
    license: 'MIT',
    archived: false,
    maturity,
    variants: [{ type: 'plugin', installTarget: `npm:${name}` }],
    links: { repo: `https://github.com/${repo}` },
  }
}

const entries: Entry[] = [
  entry('o/grep-plugin', 'dsh-grep', 'dsh grep search across workspace files', 80, ['grep', 'search']),
  entry('o/memory', 'dsh-memory', 'dsh long term memory for the agent', 60, ['memory']),
  entry('o/todo', 'dsh-todo', 'dsh todo list manager', 30, ['todo']),
  entry('o/noise', 'noise-tool', 'generic unrelated tool', 95, [], 999),
  entry('deepseek-ai/deepseek-harness', 'deepseek-harness', 'DeepSeek Harness host', 99, [], 99999),
]

const natives: NativeFeature[] = [
  { id: 'tool:web_search', kind: 'tool', title: 'web_search', summary: '搜网页、新闻、问答' },
  { id: 'tool:todo_write', kind: 'tool', title: 'todo_write', summary: '记录任务清单' },
]

function meta(overrides: Partial<IndexMeta> = {}): IndexMeta {
  return {
    url: 'https://letdshgreatagain.github.io/dsh-plugin-index/index.json',
    source: 'pages',
    etag: null,
    fetchedAt: Date.now(),
    generatedAt: new Date().toISOString(),
    entries: entries.length,
    ...overrides,
  }
}

function deps(overrides: Partial<PlanDeps> = {}): PlanDeps {
  return {
    loadIndex: async () => ({ entries }),
    loadMeta: async () => meta(),
    loadNative: async () => natives,
    ...overrides,
  }
}

describe('scoutPlan', () => {
  it('returns ranked candidates with the verdict contract', async () => {
    const result = await scoutPlan({ query: '我想让 dsh 能搜工作区里的文件' }, deps())
    if (!result.ok) throw new Error(result.guidance)
    expect(result.candidates.length).toBeGreaterThan(0)
    expect(result.candidates.length).toBeLessThanOrEqual(12)
    expect(result.candidates[0]?.repo).toBe('o/grep-plugin')
    expect(result.verdictContract).toContain('"verdict"')
    expect(result.candidates[0]?.variants[0]).toEqual({ type: 'plugin', installTarget: 'npm:dsh-grep' })
    expect(result.hint).toBeUndefined()
  })

  it('surfaces native hints for a query the built-ins already cover', async () => {
    const result = await scoutPlan({ query: '搜网页' }, deps())
    if (!result.ok) throw new Error(result.guidance)
    expect(result.nativeHints.map((n) => n.id)).toContain('tool:web_search')
  })

  it('returns guidance instead of throwing when the index is missing', async () => {
    const result = await scoutPlan({ query: 'x' }, deps({ loadIndex: async () => null }))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.guidance).toContain('scout_sync')
  })

  it('flags a stale index with a refresh hint', async () => {
    const old = Date.now() - 30 * 86_400_000
    const result = await scoutPlan({ query: 'memory' }, deps({ loadMeta: async () => meta({ fetchedAt: old }) }))
    if (!result.ok) throw new Error(result.guidance)
    expect(result.staleDays).toBeGreaterThanOrEqual(29)
    expect(result.refreshHint).toContain('更新')
  })

  it('does not hint a refresh for a fresh index', async () => {
    const fresh = Date.now() - 1 * 86_400_000
    const result = await scoutPlan({ query: 'memory' }, deps({ loadMeta: async () => meta({ fetchedAt: fresh }) }))
    if (!result.ok) throw new Error(result.guidance)
    expect(result.staleDays).toBe(1)
    expect(result.refreshHint).toBeUndefined()
  })

  it('honours refreshMode never and always', async () => {
    const old = Date.now() - 30 * 86_400_000
    const staleMeta = async () => meta({ fetchedAt: old })
    const never = await scoutPlan({ query: 'memory' }, deps({ loadMeta: staleMeta, refreshMode: 'never' }))
    const always = await scoutPlan({ query: 'memory' }, deps({ loadMeta: staleMeta, refreshMode: 'always' }))
    if (!never.ok || !always.ok) throw new Error('unexpected')
    expect(never.refreshHint).toBeUndefined()
    expect(always.refreshHint).toContain('[现在更新]')
  })

  it('returns a clarifying hint when nothing matches', async () => {
    const result = await scoutPlan({ query: '区块链挖矿' }, deps())
    if (!result.ok) throw new Error(result.guidance)
    expect(result.candidates).toEqual([])
    expect(result.hint).toBeTruthy()
  })

  it('includes the profile summary only when a profile exists', async () => {
    const withProfile = await scoutPlan(
      { query: 'search' },
      deps({ profile: () => ({ stacks: ['python'], languages: ['typescript'] }) }),
    )
    const without = await scoutPlan({ query: 'search' }, deps())
    if (!withProfile.ok || !without.ok) throw new Error('unexpected')
    expect(withProfile.profileSummary).toContain('python')
    expect(without.profileSummary).toBeNull()
  })

  it('treats an empty query as popular mode, filtering non-DSH noise and the host repo', async () => {
    const result = await scoutPlan({}, deps())
    if (!result.ok) throw new Error(result.guidance)
    expect(result.popular).toBe(true)
    expect(result.candidates.map((candidate) => candidate.repo)).toEqual([
      'o/grep-plugin',
      'o/memory',
      'o/todo',
    ])
    expect(result.hint).toContain('热门模式')
  })

  it('keeps one install target per variant type and prefers npm', () => {
    const variants: Variant[] = [
      { type: 'plugin', installTarget: 'git+https://github.com/x/y#path:dist/a', registry: 'git', source: { repo: 'x/y', ref: 'main', path: 'dist/a' } },
      { type: 'plugin', installTarget: 'git+https://github.com/x/y#path:dist/b', registry: 'git', source: { repo: 'x/y', ref: 'main', path: 'dist/b' } },
      { type: 'plugin', installTarget: 'npm:x-y', registry: 'npm', source: { repo: 'x/y', ref: 'main', path: '.' } },
      { type: 'skill', installTarget: null, registry: null, source: { repo: 'x/y', ref: 'main', path: 'skills/s' } },
      { type: 'skill', installTarget: null, registry: null, source: { repo: 'x/y', ref: 'main', path: 'skills/s2' } },
    ]
    expect(pickVariants(variants)).toEqual([
      { type: 'plugin', installTarget: 'npm:x-y' },
      { type: 'skill', installTarget: null },
    ])
  })
})

describe('scoutFind', () => {
  const findDeps = { loadIndex: async () => ({ entries }) }

  it('returns raw bm25 hits without reranking', async () => {
    const result = await scoutFind({ query: 'memory' }, findDeps)
    if (!result.ok) throw new Error(result.guidance)
    expect(result.hits[0]?.repo).toBe('o/memory')
    expect(result.hits[0]?.score).toBeGreaterThan(0)
  })

  it('reports a hint on zero hits and guidance without an index', async () => {
    const zero = await scoutFind({ query: 'quantum' }, findDeps)
    if (!zero.ok) throw new Error(zero.guidance)
    expect(zero.hits).toEqual([])
    expect(zero.hint).toBeTruthy()

    const missing = await scoutFind({ query: 'x' }, { loadIndex: async () => null })
    expect(missing.ok).toBe(false)
  })
})
