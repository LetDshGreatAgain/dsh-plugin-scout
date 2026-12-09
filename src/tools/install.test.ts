import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Entry } from '../catalog/types.js'
import { findEntry, scoutInstall } from './install.js'

const SKILL_BODY = '---\nname: dsh-memory\ndescription: 长期记忆\n---\n正文\n'

function entry(overrides: Partial<Entry> = {}): Entry {
  return {
    repo: 'radicalviva/dsh-memory',
    name: 'dsh-memory',
    description: '长期记忆',
    keywords: ['memory'],
    stars: 100,
    lastCommit: '2026-12-01T00:00:00Z',
    license: 'MIT',
    archived: false,
    maturity: 70,
    variants: [
      {
        type: 'skill',
        installTarget: null,
        registry: null,
        source: { repo: 'radicalviva/dsh-memory', ref: 'main', path: 'skills/memory/SKILL.md' },
      },
    ],
    links: { repo: 'https://github.com/radicalviva/dsh-memory' },
    ...overrides,
  }
}

let home = ''

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'scout-home-'))
})

afterEach(async () => {
  const { rm } = await import('node:fs/promises')
  await rm(home, { recursive: true, force: true })
})

function deps(overrides: { entries?: Entry[]; fetchImpl?: typeof fetch } = {}) {
  const entries = overrides.entries ?? [entry()]
  return {
    loadEntry: async (name: string) => findEntry(entries, name),
    dshHome: home,
    fetchImpl: overrides.fetchImpl,
  }
}

describe('scoutInstall', () => {
  it('installs a skill by writing SKILL.md from the raw source', async () => {
    const fetchImpl = (async () =>
      new Response(SKILL_BODY, { status: 200 })) as unknown as typeof fetch
    const result = await scoutInstall({ name: 'dsh-memory' }, deps({ fetchImpl }))
    expect(result.installed).toBe(true)
    expect(result.path).toBe(join(home, 'skills', 'dsh-memory'))
    const written = await readFile(join(home, 'skills', 'dsh-memory', 'SKILL.md'), 'utf8')
    expect(written).toBe(SKILL_BODY)
    expect(result.verifyHint).toContain('scout_verify')
  })

  it('refuses to overwrite an existing skill directory', async () => {
    await mkdir(join(home, 'skills', 'dsh-memory'), { recursive: true })
    const result = await scoutInstall({ name: 'dsh-memory' }, deps())
    expect(result).toEqual(
      expect.objectContaining({ installed: false, reason: 'conflict' }),
    )
  })

  it('delegates bundles to plugin_manager instead of installing', async () => {
    const bundle = entry({
      name: 'dsh-memory',
      variants: [
        {
          type: 'plugin',
          installTarget: 'npm:dsh-memory',
          registry: 'npm',
          source: { repo: 'radicalviva/dsh-memory', ref: null, path: '.' },
        },
      ],
    })
    const result = await scoutInstall({ name: 'dsh-memory' }, deps({ entries: [bundle] }))
    expect(result.installed).toBe(false)
    expect(result.action).toBe('delegate')
    expect(result.plan).toEqual({
      tool: 'plugin_manager',
      args: { action: 'install_bundle', target: 'npm:dsh-memory' },
    })
  })

  it('reports fetch failures without writing anything', async () => {
    const fetchImpl = (async () => new Response('nope', { status: 500 })) as unknown as typeof fetch
    const result = await scoutInstall({ name: 'dsh-memory' }, deps({ fetchImpl }))
    expect(result).toEqual(expect.objectContaining({ installed: false, reason: 'fetch_failed' }))
    await expect(readFile(join(home, 'skills', 'dsh-memory', 'SKILL.md'), 'utf8')).rejects.toThrow()
  })

  it('returns not_found for unknown names', async () => {
    const result = await scoutInstall({ name: 'nope' }, deps())
    expect(result).toEqual(expect.objectContaining({ installed: false, reason: 'not_found' }))
  })
})
