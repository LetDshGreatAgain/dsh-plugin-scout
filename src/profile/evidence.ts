import type { ProfileEvidence, ProfileTerms } from './store.js'

/** 一条词条的证据：出现次数、覆盖会话数、最近一次。 */
export interface Evidence {
  count: number
  sessions: number
  lastSeen: string
  origin: 'manual' | 'distill'
}

export interface ProposedTerm {
  field: keyof ProfileTerms
  term: string
  count: number
  sessions: number
  lastSeen: string
}

export interface MergeResult {
  evidence: ProfileEvidence
  accepted: ProposedTerm[]
  rejected: ProposedTerm[]
}

export function evidenceKey(field: keyof ProfileTerms, term: string): string {
  return `${field}:${term.trim().toLowerCase()}`
}

/** 合并证据，返回达到阈值（出现次数 + 覆盖会话数）的词条。A/B 共用。 */
export function mergeEvidence(
  current: ProfileEvidence,
  proposed: ProposedTerm[],
  minSessions = 2,
  minCount = 2,
): MergeResult {
  const evidence: ProfileEvidence = { ...current }
  const accepted: ProposedTerm[] = []
  const rejected: ProposedTerm[] = []

  for (const item of proposed) {
    const key = evidenceKey(item.field, item.term)
    const previous = evidence[key]
    // 重新扫描得到的是全量值，取最新即可（幂等）；手工写入的证据只增不减
    const merged: Evidence = {
      count: previous?.origin === 'manual' ? Math.max(previous.count, item.count) : item.count,
      sessions: Math.max(previous?.sessions ?? 0, item.sessions),
      lastSeen: laterOf(previous?.lastSeen, item.lastSeen),
      origin: previous?.origin === 'manual' ? 'manual' : 'distill',
    }
    evidence[key] = merged
    if (merged.count >= minCount && merged.sessions >= minSessions) accepted.push(item)
    else rejected.push(item)
  }

  return { evidence, accepted, rejected }
}

function laterOf(a: string | undefined, b: string): string {
  if (!a) return b
  return Date.parse(a) >= Date.parse(b) ? a : b
}

/** 把通过的词条按字段聚成 store 的入参。 */
export function toProfileTerms(accepted: ProposedTerm[]): ProfileTerms {
  const terms: ProfileTerms = {}
  for (const item of accepted) {
    const list = terms[item.field] ?? []
    if (!list.includes(item.term)) list.push(item.term)
    terms[item.field] = list
  }
  return terms
}
