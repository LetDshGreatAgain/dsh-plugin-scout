import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { indexPath, loadIndex, readMeta, saveIndex } from './store.js'
import { SOURCE_URLS, syncIndex } from './sync.js'
import type { IndexFile } from './types.js'

const dirs: string[] = []
async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'scout-sync-'))
  dirs.push(dir)
  return dir
}
afterEach(async () => {
  dirs.length = 0
})

function makeIndex(tag: string): IndexFile {
  return {
    schema: 1,
    generatedAt: '2026-12-09T00:00:00Z',
    counts: { entries: 1, variants: { plugin: 1, skill: 0, mcp: 0, preset: 0 } },
    entries: [
      {
        repo: `owner/${tag}`,
        name: tag,
        description: 'demo',
        keywords: ['dsh'],
        stars: 1,
        lastCommit: '2026-12-09T00:00:00Z',
        license: 'MIT',
        archived: false,
        maturity: 10,
        variants: [],
      },
    ],
  }
}

describe('syncIndex', () => {
  it('writes index and meta on first 200', async () => {
    const cacheDir = await tempDir()
    const index = makeIndex('alpha')
    const fetchImpl = (async () =>
      new Response(JSON.stringify(index), {
        status: 200,
        headers: { etag: '"v1"' },
      })) as unknown as typeof fetch

    const result = await syncIndex({ cacheDir, url: 'https://example.test/index.json', now: 1_000, fetchImpl })

    expect(result.ok).toBe(true)
    expect(result.notModified).toBe(false)
    expect(result.staleDays).toBe(0)
    const saved = await loadIndex(cacheDir)
    expect(saved?.entries[0]?.repo).toBe('owner/alpha')
    const meta = await readMeta(cacheDir)
    expect(meta?.etag).toBe('"v1"')
    expect(meta?.fetchedAt).toBe(1_000)
  })

  it('sends If-None-Match and keeps the file on 304', async () => {
    const cacheDir = await tempDir()
    await saveIndex(cacheDir, makeIndex('alpha'), {
      url: 'https://example.test/index.json',
      source: 'pages',
      etag: '"v1"',
      fetchedAt: 500,
      generatedAt: '2026-12-09T00:00:00Z',
      entries: 1,
    })
    const before = await readFile(indexPath(cacheDir), 'utf8')

    let seenHeader: string | null = null
    const fetchImpl = (async (_url: string | URL | Request, init?: RequestInit) => {
      seenHeader = new Headers(init?.headers).get('if-none-match')
      return new Response(null, { status: 304 })
    }) as unknown as typeof fetch

    const result = await syncIndex({ cacheDir, url: 'https://example.test/index.json', now: 9_000, fetchImpl })

    expect(seenHeader).toBe('"v1"')
    expect(result.ok).toBe(true)
    expect(result.notModified).toBe(true)
    expect(await readFile(indexPath(cacheDir), 'utf8')).toBe(before)
    const meta = await readMeta(cacheDir)
    expect(meta?.fetchedAt).toBe(9_000)
  })

  it('returns staleDays and keeps the old cache on timeout', async () => {
    const cacheDir = await tempDir()
    const eightDaysAgo = 8 * 86_400_000
    await saveIndex(cacheDir, makeIndex('alpha'), {
      url: 'https://example.test/index.json',
      source: 'pages',
      etag: '"v1"',
      fetchedAt: 1_000,
      generatedAt: '2026-12-09T00:00:00Z',
      entries: 1,
    })
    const fetchImpl = ((_url: string | URL | Request, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))
      })) as unknown as typeof fetch

    const result = await syncIndex({
      cacheDir,
      url: 'https://example.test/index.json',
      now: 1_000 + eightDaysAgo,
      timeoutMs: 20,
      fetchImpl,
    })

    expect(result.ok).toBe(false)
    expect(result.staleDays).toBe(8)
    expect((await loadIndex(cacheDir))?.entries.length).toBe(1)
    expect((await readMeta(cacheDir))?.etag).toBe('"v1"')
  })

  it('falls back to pages when the npm source fails', async () => {
    const cacheDir = await tempDir()
    const calls: string[] = []
    const fetchImpl = (async (url: string | URL | Request) => {
      const href = String(url)
      calls.push(href)
      if (href.includes('unpkg')) throw new Error('offline')
      return new Response(JSON.stringify(makeIndex('beta')), { status: 200 })
    }) as unknown as typeof fetch

    const result = await syncIndex({ cacheDir, source: 'npm', now: 1_000, fetchImpl })

    expect(result.ok).toBe(true)
    expect(result.source).toBe('pages')
    expect(calls[0]).toContain('unpkg')
    expect(calls.at(-1)).toBe(SOURCE_URLS.pages)
    expect((await loadIndex(cacheDir))?.entries[0]?.repo).toBe('owner/beta')
  })

  it('reports failure without touching the cache when everything fails', async () => {
    const cacheDir = await tempDir()
    await saveIndex(cacheDir, makeIndex('alpha'), {
      url: 'https://example.test/index.json',
      source: 'pages',
      etag: null,
      fetchedAt: 0,
      generatedAt: '2026-12-09T00:00:00Z',
      entries: 1,
    })
    const fetchImpl = (async () => {
      throw new Error('network down')
    }) as unknown as typeof fetch

    const result = await syncIndex({ cacheDir, now: 3 * 86_400_000, fetchImpl })

    expect(result.ok).toBe(false)
    expect(result.staleDays).toBe(3)
    expect((await loadIndex(cacheDir))?.entries[0]?.repo).toBe('owner/alpha')
  })

  it('treats a malformed payload as a failure', async () => {
    const cacheDir = await tempDir()
    const fetchImpl = (async () => new Response('{"schema":2}', { status: 200 })) as unknown as typeof fetch
    const result = await syncIndex({ cacheDir, url: 'https://example.test/index.json', now: 1, fetchImpl })
    expect(result.ok).toBe(false)
    expect(await loadIndex(cacheDir)).toBeNull()
  })
})
