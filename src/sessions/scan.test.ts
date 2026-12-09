import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { zstdCompressSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { findSessionLogs, scanSessions, signalsFromEvents } from './scan.js'

let dir = ''

function frame(event: unknown): Buffer {
  return zstdCompressSync(Buffer.from(JSON.stringify(event)))
}

function log(...events: unknown[]): Buffer {
  return Buffer.concat(events.map(frame))
}

async function writeSession(workspace: string, id: string, events: unknown[]): Promise<void> {
  const folder = join(dir, workspace, id)
  await mkdir(folder, { recursive: true })
  await writeFile(join(folder, 'session.v4.jsonl.zstd'), log(...events), 'utf8')
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'scout-scan-'))
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('session scan', () => {
  it('extracts title, user texts, cwd and turn count', () => {
    const signal = signalsFromEvents([
      { type: 'session', version: 4, time: 100, data: { id: 's1', cwd: 'D:/work' } },
      { type: 'session/title', time: 101, data: { title: 'Python 爬虫' } },
      {
        type: 'agent/inbox/spliced',
        time: 102,
        data: {
          inserted: [
            { source: { kind: 'user' }, content: [{ type: 'text', text: '用 Python 写个抓取脚本' }] },
            { source: { kind: 'agent' }, content: [{ type: 'text', text: '不该被采集' }] },
          ],
        },
      },
      { type: 'turn/end', time: 103, data: { turn: 1 } },
    ])
    expect(signal).not.toBeNull()
    expect(signal?.id).toBe('s1')
    expect(signal?.cwd).toBe('D:/work')
    expect(signal?.title).toBe('Python 爬虫')
    expect(signal?.userTexts).toEqual(['用 Python 写个抓取脚本'])
    expect(signal?.turns).toBe(1)
    expect(signal?.lastTime).toBe(103)
  })

  it('ignores logs whose header is not version 4', () => {
    expect(signalsFromEvents([{ type: 'session', version: 3 }])).toBeNull()
  })

  it('finds nested logs, applies since and exclude', async () => {
    await writeSession('--a--', 's1', [
      { type: 'session', version: 4, time: 1_700_000_000_000, data: { id: 's1' } },
      { type: 'turn/end', time: 1_700_000_000_000 },
    ])
    await writeSession('--b--', 's2', [
      { type: 'session', version: 4, time: 1_700_000_500_000, data: { id: 's2' } },
    ])

    const found = await findSessionLogs(dir)
    expect(found).toHaveLength(2)

    const recent = await scanSessions({ root: dir, since: 1_700_000_000_001 })
    expect(recent.sessions.map((session) => session.id)).toEqual(['s2'])

    const excluded = await scanSessions({ root: dir, exclude: ['--a--'] })
    expect(excluded.sessions.map((session) => session.id)).toEqual(['s2'])
    expect(excluded.skipped).toBe(1)
  })
})
