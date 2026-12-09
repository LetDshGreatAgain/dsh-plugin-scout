import { readFile, readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { decodeSessionLog, type SessionEvent } from './frames.js'

/** 一个会话里对画像有用的信号。 */
export interface SessionSignal {
  id: string
  path: string
  cwd: string | null
  title: string | null
  userTexts: string[]
  turns: number
  createdAt: number | null
  lastTime: number | null
}

export interface ScanOptions {
  /** 会话根目录，默认 ~/.dsh/sessions。 */
  root?: string
  /** 只保留此时间之后有事件的会话。 */
  since?: number
  /** 跳过路径中包含任一子串的会话（如 workspace 名）。 */
  exclude?: string[]
}

export interface ScanResult {
  root: string
  sessions: SessionSignal[]
  skipped: number
}

export function defaultSessionsRoot(): string {
  return join(homedir(), '.dsh', 'sessions')
}

/** 递归找 session.v4.jsonl.zstd；读不了的目录直接跳过。 */
export async function findSessionLogs(root: string): Promise<string[]> {
  const found: string[] = []
  const stack = [root]
  while (stack.length > 0) {
    const dir = stack.pop() as string
    let names: string[]
    try {
      names = await readdir(dir)
    } catch {
      continue
    }
    for (const name of names) {
      const path = join(dir, name)
      try {
        const info = await stat(path)
        if (info.isDirectory()) stack.push(path)
        else if (name.endsWith('.jsonl.zstd')) found.push(path)
      } catch {
        // 跳过不可读条目
      }
    }
  }
  return found.sort()
}

function textOf(content: unknown): string[] {
  if (!Array.isArray(content)) return []
  const parts: string[] = []
  for (const block of content) {
    if (block && typeof block === 'object' && (block as { type?: unknown }).type === 'text') {
      const text = (block as { text?: unknown }).text
      if (typeof text === 'string' && text.trim()) parts.push(text)
    }
  }
  return parts
}

/** 从事件流里抽信号；版本不是 4 或缺少头部时返回 null。 */
export function signalsFromEvents(events: SessionEvent[], path = ''): SessionSignal | null {
  const header = events.find((event) => event.type === 'session')
  if (!header || header.version !== 4) return null

  const signal: SessionSignal = {
    id: typeof (header.data as { id?: unknown } | undefined)?.id === 'string' ? String((header.data as { id: string }).id) : path,
    path,
    cwd: null,
    title: null,
    userTexts: [],
    turns: 0,
    createdAt: header.time ?? null,
    lastTime: header.time ?? null,
  }

  for (const event of events) {
    if (typeof event.time === 'number') signal.lastTime = Math.max(signal.lastTime ?? 0, event.time)
    switch (event.type) {
      case 'session': {
        const cwd = (event.data as { cwd?: unknown } | undefined)?.cwd
        if (typeof cwd === 'string') signal.cwd = cwd
        break
      }
      case 'session/title': {
        const title = (event.data as { title?: unknown } | undefined)?.title
        if (typeof title === 'string' && title.trim()) signal.title = title.trim()
        break
      }
      case 'agent/inbox/spliced': {
        const inserted = (event.data as { inserted?: unknown } | undefined)?.inserted
        if (!Array.isArray(inserted)) break
        for (const item of inserted) {
          if (!item || typeof item !== 'object') continue
          const source = (item as { source?: { kind?: unknown } }).source
          if (source?.kind !== 'user') continue
          signal.userTexts.push(...textOf((item as { content?: unknown }).content))
        }
        break
      }
      case 'turn/end': {
        signal.turns += 1
        break
      }
      default:
        break
    }
  }
  return signal
}

export async function scanSessions(options: ScanOptions = {}): Promise<ScanResult> {
  const root = options.root ?? defaultSessionsRoot()
  const exclude = options.exclude ?? []
  const paths = await findSessionLogs(root)
  const sessions: SessionSignal[] = []
  let skipped = 0
  for (const path of paths) {
    if (exclude.some((part) => path.includes(part))) {
      skipped += 1
      continue
    }
    let buffer: Buffer
    try {
      buffer = await readFile(path)
    } catch {
      skipped += 1
      continue
    }
    const signal = signalsFromEvents(decodeSessionLog(buffer), path)
    if (!signal) {
      skipped += 1
      continue
    }
    if (options.since && (signal.lastTime ?? 0) < options.since) {
      skipped += 1
      continue
    }
    sessions.push(signal)
  }
  return { root, sessions, skipped }
}
