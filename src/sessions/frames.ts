import { zstdDecompressSync } from 'node:zlib'

/** DSH 会话日志 v4 的 zstd 帧 magic（小端 28 b5 2f fd）。 */
export const ZSTD_MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd])

/** 会话日志里的一条事件（只声明我们读的字段）。 */
export interface SessionEvent {
  type: string
  seq?: number
  time?: number
  version?: number
  data?: unknown
}

/** 把追加式 zstd 帧流切成单帧；第一个帧必须从 0 开始，否则视为损坏。 */
export function splitFrames(buffer: Buffer): Buffer[] {
  const frames: Buffer[] = []
  let start = 0
  for (let i = buffer.indexOf(ZSTD_MAGIC); i !== -1; i = buffer.indexOf(ZSTD_MAGIC, i + ZSTD_MAGIC.length)) {
    if (i > 0) frames.push(buffer.subarray(start, i))
    start = i
  }
  if (start < buffer.length) frames.push(buffer.subarray(start))
  // 只有从 0 开始的帧序列才可信
  if (frames.length > 0 && !buffer.subarray(0, ZSTD_MAGIC.length).equals(ZSTD_MAGIC)) return []
  return frames
}

/** 解一帧；任何损坏都返回 null，由调用方跳过。 */
export function decodeFrame(frame: Buffer): SessionEvent | null {
  let text: string
  try {
    text = zstdDecompressSync(frame).toString('utf8')
  } catch {
    return null
  }
  try {
    const value = JSON.parse(text.trim()) as Partial<SessionEvent>
    if (!value || typeof value.type !== 'string') return null
    return value as SessionEvent
  } catch {
    return null
  }
}

/** 解整份会话日志，坏帧静默跳过。 */
export function decodeSessionLog(buffer: Buffer): SessionEvent[] {
  const events: SessionEvent[] = []
  for (const frame of splitFrames(buffer)) {
    const event = decodeFrame(frame)
    if (event) events.push(event)
  }
  return events
}
