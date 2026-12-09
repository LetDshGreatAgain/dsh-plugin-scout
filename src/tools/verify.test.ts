import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Entry } from '../catalog/types.js'
import { findEntry } from './install.js'
import { hasFrontmatter, scoutVerify } from './verify.js'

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
        source: { repo: 'radicalviva/dsh-memory', ref: 'main', path: 'SKILL.md' },
      },
    ],
    links: {},
    ...overrides,
  }
}

async function tempHome(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'scout-verify-'))
}

function deps(entries: Entry[], home: string, plugins: string[] = []) {
  return {
    loadEntry: async (name: string) => findEntry(entries, name),
    dshHome: home,
    listPlugins: () => plugins,
  }
}

const GOOD = '---\nname: dsh-memory\ndescription: 长期记忆\n---\n正文\n'

describe('scoutVerify', () => {
  it('passes for an installed skill with valid frontmatter', async () => {
    const home = await tempHome()
    const dir = join(home, 'skills', 'dsh-memory')
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'SKILL.md'), GOOD, 'utf8')
    const result = await scoutVerify({ name: 'dsh-memory' }, deps([entry()], home))
    expect(result.ok).toBe(true)
    expect(result.evidence).toContain('skill dir present')
    expect(result.evidence).toContain('frontmatter has name and description')
    await rm(home, { recursive: true, force: true })
  })

  it('fails and asks for a reinstall when frontmatter is missing', async () => {
    const home = await tempHome()
    const dir = join(home, 'skills', 'dsh-memory')
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'SKILL.md'), '没有 frontmatter 的文档', 'utf8')
    const result = await scoutVerify({ name: 'dsh-memory' }, deps([entry()], home))
    expect(result.ok).toBe(false)
    expect(result.remediation).toContain('删掉')
    await rm(home, { recursive: true, force: true })
  })

  it('fails when a bundle is absent from the installed plugin list', async () => {
    const bundle = entry({
      name: 'dsh-search',
      variants: [
        {
          type: 'plugin',
          installTarget: 'npm:dsh-search',
          registry: 'npm',
          npmName: 'dsh-search',
          source: { repo: 'radicalviva/dsh-search', ref: null, path: '.' },
        },
      ],
    })
    const home = await tempHome()
    const result = await scoutVerify({ name: 'dsh-search' }, deps([bundle], home, ['other-plugin']))
    expect(result.ok).toBe(false)
    expect(result.remediation).toContain('重启')
    await rm(home, { recursive: true, force: true })
  })

  it('passes a bundle found by npm name', async () => {
    const bundle = entry({
      name: 'dsh-search',
      variants: [
        {
          type: 'plugin',
          installTarget: 'npm:dsh-search',
          registry: 'npm',
          npmName: 'dsh-search',
          source: { repo: 'radicalviva/dsh-search', ref: null, path: '.' },
        },
      ],
    })
    const home = await tempHome()
    const result = await scoutVerify({ name: 'dsh-search' }, deps([bundle], home, ['dsh-search']))
    expect(result.ok).toBe(true)
    await rm(home, { recursive: true, force: true })
  })

  it('detects frontmatter syntax', () => {
    expect(hasFrontmatter(GOOD)).toBe(true)
    expect(hasFrontmatter('---\nname: x\n---\nmissing description')).toBe(false)
    expect(hasFrontmatter('plain text')).toBe(false)
  })
})
