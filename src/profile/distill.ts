import type { Profile, ProfileTerms } from './store.js'
import { learn, profilePath, readProfile, writeProfile } from './store.js'
import { affirmativeSentences, matchTerms } from './lexicon.js'
import { mergeEvidence, toProfileTerms, type Evidence, type ProposedTerm } from './evidence.js'
import { defaultSessionsRoot, scanSessions } from '../sessions/scan.js'

export interface DistillOptions {
  root?: string
  profilePath?: string
  /** 只看最近 N 天的会话；不传则全量。 */
  sinceDays?: number
  /** 至少覆盖几个会话才落盘。 */
  minSessions?: number
  /** 至少出现几次才落盘。 */
  minCount?: number
  /** 路径包含任一子串的会话跳过（如 workspace 名）。 */
  exclude?: string[]
  dryRun?: boolean
  now?: number
}

export interface DistilledHit {
  field: keyof ProfileTerms
  term: string
  count: number
  sessions: number
  lastSeen: string
  titles: string[]
}

export interface DistillResult {
  root: string
  scanned: number
  used: number
  skipped: number
  proposed: DistilledHit[]
  accepted: DistilledHit[]
  rejected: DistilledHit[]
  evidence: Record<string, Evidence>
  added: string[]
  profile: Profile
  written: boolean
}

/** 从会话日志蒸馏画像；阈值内才写入，dryRun 只算不写。 */
export async function distill(options: DistillOptions = {}): Promise<DistillResult> {
  const now = options.now ?? Date.now()
  const since = options.sinceDays && options.sinceDays > 0 ? now - options.sinceDays * 86_400_000 : undefined
  const scan = await scanSessions({
    root: options.root ?? defaultSessionsRoot(),
    ...(since ? { since } : {}),
    ...(options.exclude ? { exclude: options.exclude } : {}),
  })

  const buckets = new Map<string, { field: keyof ProfileTerms; term: string; count: number; sessions: Set<string>; lastSeen: string; titles: Set<string> }>()
  for (const session of scan.sessions) {
    const texts = [session.title ?? '', ...session.userTexts].filter((text) => text.trim().length > 0)
    const lastSeen = new Date(session.lastTime ?? now).toISOString()
    let matches = 0
    for (const text of texts) {
      for (const sentence of affirmativeSentences(text)) {
        for (const entry of matchTerms(sentence)) {
          if (matches >= 200) break // 单会话命中异常多时防止爆量
          matches += 1
          const key = `${entry.field}:${entry.term}`
          const bucket = buckets.get(key) ?? {
            field: entry.field,
            term: entry.term,
            count: 0,
            sessions: new Set<string>(),
            lastSeen,
            titles: new Set<string>(),
          }
          bucket.count += 1
          bucket.sessions.add(session.id)
          if (Date.parse(lastSeen) > Date.parse(bucket.lastSeen)) bucket.lastSeen = lastSeen
          if (session.title && bucket.titles.size < 3) bucket.titles.add(session.title)
          buckets.set(key, bucket)
        }
      }
    }
  }

  const proposed: DistilledHit[] = [...buckets.values()]
    .map((bucket) => ({
      field: bucket.field,
      term: bucket.term,
      count: bucket.count,
      sessions: bucket.sessions.size,
      lastSeen: bucket.lastSeen,
      titles: [...bucket.titles],
    }))
    .sort((a, b) => b.sessions - a.sessions || b.count - a.count)

  const profileFile = options.profilePath ?? profilePath()
  const before = await readProfile(profileFile)
  const minSessions = options.minSessions ?? 2
  const minCount = options.minCount ?? 2
  const proposedTerms: ProposedTerm[] = proposed.map((hit) => ({
    field: hit.field,
    term: hit.term,
    count: hit.count,
    sessions: hit.sessions,
    lastSeen: hit.lastSeen,
  }))
  const merged = mergeEvidence(before.evidence ?? {}, proposedTerms, minSessions, minCount)

  const acceptedKeys = new Set(merged.accepted.map((item) => `${item.field}:${item.term}`))
  const accepted = proposed.filter((hit) => acceptedKeys.has(`${hit.field}:${hit.term}`))
  const rejected = proposed.filter((hit) => !acceptedKeys.has(`${hit.field}:${hit.term}`))

  const existed = new Set<string>([
    ...before.stacks.map((term) => `stacks:${term.toLowerCase()}`),
    ...before.languages.map((term) => `languages:${term.toLowerCase()}`),
    ...before.tasks.map((term) => `tasks:${term.toLowerCase()}`),
    ...before.avoid.map((term) => `avoid:${term.toLowerCase()}`),
  ])
  const added = accepted.map((hit) => hit.term).filter((term, index) => {
    const field = accepted[index]?.field
    return field ? !existed.has(`${field}:${term.toLowerCase()}`) : false
  })

  if (options.dryRun) {
    return {
      root: scan.root,
      scanned: scan.sessions.length + scan.skipped,
      used: scan.sessions.length,
      skipped: scan.skipped,
      proposed,
      accepted,
      rejected,
      evidence: merged.evidence,
      added,
      profile: before,
      written: false,
    }
  }

  const learned = await learn(toProfileTerms(merged.accepted), profileFile)
  const profile = await writeProfile({ ...learned, evidence: merged.evidence }, profileFile)
  return {
    root: scan.root,
    scanned: scan.sessions.length + scan.skipped,
    used: scan.sessions.length,
    skipped: scan.skipped,
    proposed,
    accepted,
    rejected,
    evidence: merged.evidence,
    added,
    profile,
    written: added.length > 0,
  }
}
