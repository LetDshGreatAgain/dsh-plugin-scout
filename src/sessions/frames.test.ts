import { zstdCompressSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { ZSTD_MAGIC, decodeSessionLog, splitFrames } from './frames.js'

function frame(event: unknown): Buffer {
  return zstdCompressSync(Buffer.from(JSON.stringify(event)))
}

describe('session log frames', () => {
  it('splits an append-only zstd stream into frames', () => {
    const buffer = Buffer.concat([frame({ type: 'session', version: 4 }), frame({ type: 'turn/end', seq: 1 })])
    const frames = splitFrames(buffer)
    expect(frames).toHaveLength(2)
    expect(frames[0]?.subarray(0, ZSTD_MAGIC.length)).toEqual(ZSTD_MAGIC)
  })

  it('decodes every event and skips corrupt frames', () => {
    const buffer = Buffer.concat([
      frame({ type: 'session', version: 4, time: 1 }),
      Buffer.from('not a frame'),
      frame({ type: 'turn/end', time: 2 }),
    ])
    const events = decodeSessionLog(buffer)
    expect(events.map((event) => event.type)).toEqual(['session', 'turn/end'])
  })

  it('rejects a stream that does not start with a frame', () => {
    const buffer = Buffer.concat([Buffer.from('garbage'), frame({ type: 'session' })])
    expect(splitFrames(buffer)).toEqual([])
    expect(decodeSessionLog(buffer)).toEqual([])
  })

  it('survives an empty file', () => {
    expect(decodeSessionLog(Buffer.alloc(0))).toEqual([])
  })
})
