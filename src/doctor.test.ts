import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { runDoctor } from './doctor.js'
import { saveIndex, writeMeta } from './catalog/store.js'
import type { IndexFile } from './catalog/types.js'

const DAY = 86_400_000

function indexFile(): IndexFile {
  return {
    schema: 1,
    generatedAt: new Date().toISOString(),
    counts: { entries: 1, variants: { plugin: 1, skill: 0, mcp: 0, preset: 0 } },
    native: [],
    entries: [
      {
        repo: 'acme/demo',
        name: 'dsh-demo',
        description: 'demo',
        keywords: [],
        stars: 1,
        lastCommit: new Date().toISOString(),
        license: 'MIT',
        archived: false,
        maturity: 50,
        variants: [],
      },
    ],
  }
}

let root: string

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'scout-doctor-'))
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

function check(report: Awaited<ReturnType<typeof runDoctor>>, name: string) {
  return report.checks.find((entry) => entry.name === name)
}

describe('runDoctor', () => {
  it('fails with a sync hint when there is no index', async () => {
    const report = await runDoctor({ cacheDir: join(root, 'cache'), dshHome: root, env: {} })
    expect(report.ok).toBe(false)
    expect(check(report, 'index')?.status).toBe('fail')
    expect(check(report, 'index')?.fix).toContain('sync')
  })

  it('passes with a fresh index and no profile', async () => {
    const cacheDir = join(root, 'cache')
    await saveIndex(cacheDir, indexFile(), {
      url: 'https://example.com/index.json',
      source: 'pages',
      etag: null,
      fetchedAt: Date.now(),
      generatedAt: new Date().toISOString(),
      entries: 1,
    })
    const report = await runDoctor({ cacheDir, dshHome: root, env: {} })
    expect(report.ok).toBe(true)
    expect(check(report, 'index')?.status).toBe('ok')
    expect(check(report, 'profile')?.status).toBe('ok')
  })

  it('warns when the index is older than 3 days', async () => {
    const cacheDir = join(root, 'cache')
    await saveIndex(cacheDir, indexFile(), {
      url: 'https://example.com/index.json',
      source: 'pages',
      etag: null,
      fetchedAt: Date.now() - 10 * DAY,
      generatedAt: new Date().toISOString(),
      entries: 1,
    })
    const report = await runDoctor({ cacheDir, dshHome: root, env: {} })
    expect(check(report, 'index')?.status).toBe('warn')
    expect(check(report, 'index')?.detail).toContain('10 天')
  })

  it('warns on an unparsable profile file', async () => {
    const cacheDir = join(root, 'cache')
    const profile = join(root, 'profile.json')
    await mkdir(root, { recursive: true })
    await writeFile(profile, '{oops', 'utf8')
    const report = await runDoctor({ cacheDir, profile, dshHome: root, env: {} })
    expect(check(report, 'profile')?.status).toBe('warn')
  })

  it('reports a custom CA when present', async () => {
    const cacheDir = join(root, 'cache')
    await mkdir(cacheDir, { recursive: true })
    await writeFile(join(cacheDir, 'ca.pem'), 'x', 'utf8')
    const report = await runDoctor({ cacheDir, dshHome: root, env: {} })
    expect(check(report, 'tls')?.status).toBe('ok')
    expect(check(report, 'tls')?.detail).toContain('ca.pem')
  })

  it('accepts proxy env vars as a TLS hint', async () => {
    const report = await runDoctor({
      cacheDir: join(root, 'cache'),
      dshHome: root,
      env: { HTTPS_PROXY: 'http://127.0.0.1:7890' },
    })
    expect(check(report, 'tls')?.status).toBe('warn')
    expect(check(report, 'tls')?.detail).toContain('代理')
  })

  it('treats a bare direct connection as fine', async () => {
    const report = await runDoctor({ cacheDir: join(root, 'cache'), dshHome: root, env: {} })
    expect(check(report, 'tls')?.status).toBe('ok')
  })

  it('fails on an unsupported node version', async () => {
    const report = await runDoctor({ cacheDir: join(root, 'cache'), dshHome: root, env: {}, nodeVersion: '18.19.0' })
    expect(check(report, 'node')?.status).toBe('fail')
    expect(report.ok).toBe(false)
  })

  it('requires node 22.15 for the zstd session-log API', async () => {
    const old = await runDoctor({ cacheDir: join(root, 'cache'), dshHome: root, env: {}, nodeVersion: '22.10.0' })
    expect(check(old, 'node')?.status).toBe('fail')

    const ok = await runDoctor({ cacheDir: join(root, 'cache'), dshHome: root, env: {}, nodeVersion: '22.15.0' })
    expect(check(ok, 'node')?.status).toBe('ok')

    const newer = await runDoctor({ cacheDir: join(root, 'cache'), dshHome: root, env: {}, nodeVersion: '24.1.0' })
    expect(check(newer, 'node')?.status).toBe('ok')
  })

  it('keeps meta written after saveIndex readable', async () => {
    const cacheDir = join(root, 'cache')
    await saveIndex(cacheDir, indexFile(), {
      url: 'https://example.com/index.json',
      source: 'pages',
      etag: 'abc',
      fetchedAt: Date.now(),
      generatedAt: new Date().toISOString(),
      entries: 1,
    })
    await writeMeta(cacheDir, {
      url: 'https://example.com/index.json',
      source: 'pages',
      etag: 'abc',
      fetchedAt: Date.now(),
      generatedAt: new Date().toISOString(),
      entries: 1,
    })
    const report = await runDoctor({ cacheDir, dshHome: root, env: {} })
    expect(report.ok).toBe(true)
  })
})
