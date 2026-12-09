import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MAX_TERMS, clear, emptyProfile, learn, readProfile, setDisabled, summary, writeProfile } from './store.js'

let dir = ''
let path = ''

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'scout-profile-'))
  path = join(dir, 'profile.json')
})

afterEach(async () => {
  // 干净删除：目录在系统临时目录下，名称前缀 scout-profile-
  const { rm } = await import('node:fs/promises')
  await rm(dir, { recursive: true, force: true })
})

describe('profile store', () => {
  it('does not duplicate terms when learning twice', async () => {
    await learn({ stacks: ['python'] }, path)
    const profile = await learn({ stacks: ['Python ', 'python'] }, path)
    expect(profile.stacks).toEqual(['python'])
  })

  it('evicts the oldest terms beyond the cap', async () => {
    const terms = Array.from({ length: MAX_TERMS + 3 }, (_, i) => `t${i}`)
    const profile = await learn({ tasks: terms }, path)
    expect(profile.tasks).toHaveLength(MAX_TERMS)
    expect(profile.tasks[0]).toBe('t3')
    expect(profile.tasks.at(-1)).toBe(`t${MAX_TERMS + 2}`)
  })

  it('backs up a corrupt profile and returns an empty one', async () => {
    await writeFile(path, '{not json', 'utf8')
    const profile = await readProfile(path)
    expect(profile).toEqual(emptyProfile())
    const backup = await readFile(`${path}.bak`, 'utf8')
    expect(backup).toBe('{not json')
    const repaired = await readProfile(path)
    expect(repaired.stacks).toEqual([])
  })

  it('returns null summary when disabled', async () => {
    await learn({ stacks: ['rust'] }, path)
    const disabled = await setDisabled(true, path)
    expect(summary(disabled)).toBeNull()
    const reenabled = await setDisabled(false, path)
    expect(summary(reenabled)).toContain('rust')
  })

  it('returns null summary for an empty profile', async () => {
    expect(summary(await readProfile(path))).toBeNull()
  })

  it('writes atomically and clears back to empty', async () => {
    await writeProfile({ ...emptyProfile(), tasks: ['写周报'] }, path)
    expect((await readProfile(path)).tasks).toEqual(['写周报'])
    await clear(path)
    expect((await readProfile(path)).tasks).toEqual([])
  })
})
