import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { runCli, type CliIo } from './cli.js'

let root = ''

function collect(): { io: CliIo; lines: string[] } {
  const lines: string[] = []
  return { lines, io: { out: (line) => lines.push(line), err: (line) => lines.push(`ERR ${line}`) } }
}

const entry = (over: Record<string, unknown>): Record<string, unknown> => ({
  repo: 'o/entry',
  name: 'entry',
  description: 'a plugin',
  keywords: [],
  stars: 10,
  lastCommit: '2026-12-01T00:00:00Z',
  license: 'MIT',
  archived: false,
  maturity: 50,
  variants: [],
  ...over,
})

async function writeIndex(cacheDir: string): Promise<void> {
  await mkdir(cacheDir, { recursive: true })
  const index = {
    schema: 1,
    generatedAt: '2026-12-08T00:00:00Z',
    counts: { entries: 2, variants: { plugin: 1, skill: 1, mcp: 0, preset: 0 } },
    entries: [
      entry({
        repo: 'a/alpha',
        name: 'alpha',
        description: 'git hooks helper',
        keywords: ['git', 'hooks'],
        stars: 50,
        maturity: 60,
        variants: [
          {
            type: 'plugin',
            installTarget: 'npm:alpha',
            registry: 'npm',
            source: { repo: 'a/alpha', ref: 'main', path: '.' },
          },
        ],
        links: { repo: 'https://github.com/a/alpha' },
      }),
      entry({
        repo: 'b/demo',
        name: 'demo',
        description: 'a demo skill',
        stars: 5,
        maturity: 40,
        variants: [
          {
            type: 'skill',
            installTarget: null,
            registry: null,
            source: { repo: 'b/demo', ref: 'main', path: 'skills/demo' },
          },
        ],
      }),
    ],
  }
  await writeFile(join(cacheDir, 'index.json'), JSON.stringify(index), 'utf8')
  await writeFile(
    join(cacheDir, 'meta.json'),
    JSON.stringify({ url: 'u', source: 'pages', etag: null, fetchedAt: Date.now(), generatedAt: index.generatedAt, entries: 2 }),
    'utf8',
  )
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'scout-cli-'))
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

describe('scout CLI', () => {
  it('prints help with the new commands', async () => {
    const { io, lines } = collect()
    expect(await runCli(['help'], io)).toBe(0)
    const text = lines.join('\n')
    expect(text).toContain('scout search')
    expect(text).toContain('scout plan')
    expect(text).toContain('scout stats')
    expect(text).toContain('scout verify')
  })

  it('rejects unknown commands with exit code 1', async () => {
    const { io } = collect()
    expect(await runCli(['frobnicate'], io)).toBe(1)
  })

  it('searches the local index and prints JSON', async () => {
    const cacheDir = join(root, 'cache')
    await writeIndex(cacheDir)
    const { io, lines } = collect()
    const code = await runCli(['search', 'git hooks', '--json', '--cache', cacheDir], io)
    expect(code).toBe(0)
    const parsed = JSON.parse(lines.join('\n')) as { ok: boolean; total: number; hits: Array<{ name: string }> }
    expect(parsed.ok).toBe(true)
    expect(parsed.total).toBe(2)
    expect(parsed.hits[0]?.name).toBe('alpha')
  })

  it('plans with ranking and prints candidates as text', async () => {
    const cacheDir = join(root, 'cache')
    await writeIndex(cacheDir)
    const { io, lines } = collect()
    const code = await runCli(['plan', 'git', '--cache', cacheDir], io)
    expect(code).toBe(0)
    const text = lines.join('\n')
    expect(text).toContain('alpha')
    expect(text).toContain('候选')
  })

  it('reports index stats with freshness', async () => {
    const cacheDir = join(root, 'cache')
    await writeIndex(cacheDir)
    const { io, lines } = collect()
    const code = await runCli(['stats', '--cache', cacheDir], io)
    expect(code).toBe(0)
    const text = lines.join('\n')
    expect(text).toContain('条目：2')
    expect(text).toContain('插件：1')
    expect(text).toContain('0 天')
  })

  it('verifies an installed skill from the real skills directory', async () => {
    const cacheDir = join(root, 'cache')
    const dshHome = join(root, 'dsh')
    await writeIndex(cacheDir)
    await mkdir(join(dshHome, 'skills', 'demo'), { recursive: true })
    await writeFile(join(dshHome, 'skills', 'demo', 'SKILL.md'), '---\nname: demo\ndescription: a demo skill\n---\n', 'utf8')
    const { io, lines } = collect()
    const code = await runCli(['verify', 'demo', '--json', '--cache', cacheDir, '--dsh-home', dshHome], io)
    expect(code).toBe(0)
    const parsed = JSON.parse(lines.join('\n')) as { ok: boolean; evidence: string[] }
    expect(parsed.ok).toBe(true)
    expect(parsed.evidence).toContain('skill dir present')
  })

  it('fails search cleanly when there is no index cache', async () => {
    const { io, lines } = collect()
    const code = await runCli(['search', 'git', '--cache', join(root, 'empty')], io)
    expect(code).toBe(1)
    expect(lines.join('\n')).toContain('scout_sync')
  })
})
