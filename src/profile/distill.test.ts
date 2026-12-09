import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { zstdCompressSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { distill } from './distill.js'
import { readProfile, learn } from './store.js'

let dir = ''
let root = ''
let profilePath = ''

function frame(event: unknown): Buffer {
  return zstdCompressSync(Buffer.from(JSON.stringify(event)))
}

function log(...events: unknown[]): Buffer {
  return Buffer.concat(events.map(frame))
}

async function writeSession(id: string, text: string, title: string, time: number): Promise<void> {
  const folder = join(root, '--workspace--', id)
  await mkdir(folder, { recursive: true })
  const events = [
    { type: 'session', version: 4, time, data: { id, cwd: 'D:/work' } },
    { type: 'session/title', time: time + 1, data: { title } },
    { type: 'agent/inbox/spliced', time: time + 2, data: { inserted: [{ source: { kind: 'user' }, content: [{ type: 'text', text }] }] } },
    { type: 'turn/end', time: time + 3 },
  ]
  await writeFile(join(folder, 'session.v4.jsonl.zstd'), log(...events), 'utf8')
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'scout-distill-'))
  root = join(dir, 'sessions')
  profilePath = join(dir, 'profile.json')
  await writeSession('s1', '用 Python 写一个爬虫，再部署到服务器。', 'Python 爬虫', 1_700_000_000_000)
  await writeSession('s2', '这个 Python 抓取脚本的测试也要补上。', 'Python 抓取脚本测试', 1_700_000_100_000)
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('profile distill', () => {
  it('accepts terms that clear both thresholds and rejects the rest', async () => {
    await writeSession('s3', '我平时用 Vue 写页面。', 'Vue 页面', 1_700_000_200_000)
    const result = await distill({ root, profilePath, now: 1_700_000_300_000 })
    const keys = result.accepted.map((hit) => `${hit.field}:${hit.term}`)
    expect(keys).toContain('languages:python')
    expect(keys).toContain('tasks:爬虫/抓取')
    expect(keys).not.toContain('stacks:vue')
    expect(result.added).toContain('python')
    expect(result.written).toBe(true)
  })

  it('does not write in dry-run mode', async () => {
    const result = await distill({ root, profilePath, dryRun: true, now: 1_700_000_300_000 })
    expect(result.accepted.length).toBeGreaterThan(0)
    expect(result.written).toBe(false)
    await expect(readFile(profilePath, 'utf8')).rejects.toThrow()
  })

  it('filters negated sentences and older sessions', async () => {
    await writeSession('s4', '不要用 Rust，没必要。', '不用 Rust', 1_700_000_200_000)
    await writeSession('old', '用 Go 写服务端。', 'Go 服务', 1_690_000_000_000)
    const result = await distill({ root, profilePath, sinceDays: 1, now: 1_700_000_300_000, dryRun: true })
    expect(result.used).toBe(3)
    const terms = result.accepted.map((hit) => hit.term)
    expect(terms).toContain('python')
    expect(terms).not.toContain('rust')
    expect(terms).not.toContain('go')
  })

  it('keeps evidence from an earlier distill and caps terms', async () => {
    const first = await distill({ root, profilePath, now: 1_700_000_300_000 })
    expect(first.profile.evidence?.['languages:python']?.sessions).toBe(2)

    await writeSession('s5', 'Python Python Python', 'Python 又来了', 1_700_000_250_000)
    const second = await distill({ root, profilePath, now: 1_700_000_400_000 })
    expect(second.profile.evidence?.['languages:python']?.count).toBeGreaterThan(
      first.profile.evidence?.['languages:python']?.count ?? 0,
    )
    expect(second.added).not.toContain('python')
    expect(second.profile.languages.filter((term) => term === 'python')).toHaveLength(1)

    const stored = await readProfile(profilePath)
    expect(stored.evidence?.['languages:python']?.origin).toBe('distill')
  })

  it('keeps manual evidence when distilling again', async () => {
    await learn({ stacks: ['python'] }, profilePath)
    const result = await distill({ root, profilePath, now: 1_700_000_300_000 })
    expect(result.profile.stacks).toContain('python')
    expect(result.profile.evidence?.['languages:python']?.origin).toBe('distill')
  })
})
