import type { Entry } from './types.js'

export interface Doc {
  /** 检索结果的稳定标识，用 repo */
  id: string
  /** 参与索引的原始文本 */
  text: string
  tokens: string[]
}

export interface Hit {
  id: string
  score: number
  doc: Doc
}

const K1 = 1.2
const B = 0.75
const CJK = /[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/

/**
 * 切词：拉丁/数字按非字母数字切成词，CJK 逐字切（中文没有空格，逐字是零依赖下最稳的做法）。
 */
export function tokenize(text: string): string[] {
  const tokens: string[] = []
  const lower = text.toLowerCase()
  let run = ''
  const flush = (): void => {
    if (run) {
      tokens.push(run)
      run = ''
    }
  }
  for (const ch of lower) {
    if (CJK.test(ch)) {
      flush()
      tokens.push(ch)
    } else if (/[a-z0-9]/.test(ch)) {
      run += ch
    } else {
      flush()
    }
  }
  flush()
  return tokens
}

/** 一条索引记录 → 一篇检索文档。 */
export function buildIndexDocs(entries: Entry[]): Doc[] {
  return entries.map((entry) => {
    const text = [entry.repo, entry.name, entry.description, ...(entry.keywords ?? [])].join(' ')
    return { id: entry.repo, text, tokens: tokenize(text) }
  })
}

interface Stats {
  avgLen: number
  df: Map<string, number>
  tf: Map<string, Map<string, number>>
  lens: Map<string, number>
}

function statsOf(docs: Doc[]): Stats {
  const df = new Map<string, number>()
  const tf = new Map<string, Map<string, number>>()
  const lens = new Map<string, number>()
  let total = 0
  for (const doc of docs) {
    lens.set(doc.id, doc.tokens.length)
    total += doc.tokens.length
    const freq = new Map<string, number>()
    for (const token of doc.tokens) freq.set(token, (freq.get(token) ?? 0) + 1)
    tf.set(doc.id, freq)
    for (const token of freq.keys()) df.set(token, (df.get(token) ?? 0) + 1)
  }
  return { avgLen: docs.length > 0 ? total / docs.length : 0, df, tf, lens }
}

function idf(df: number, total: number): number {
  return Math.log(1 + (total - df + 0.5) / (df + 0.5))
}

/** BM25（k1=1.2, b=0.75）。空查询、无命中一律返回空数组。 */
export function search(docs: Doc[], query: string, limit: number): Hit[] {
  const terms = [...new Set(tokenize(query))]
  if (terms.length === 0 || docs.length === 0) return []
  const { avgLen, df, tf, lens } = statsOf(docs)
  const hits: Hit[] = []
  for (const doc of docs) {
    const freq = tf.get(doc.id)
    if (!freq) continue
    const len = lens.get(doc.id) ?? 0
    let score = 0
    for (const term of terms) {
      const f = freq.get(term) ?? 0
      if (f === 0) continue
      const termIdf = idf(df.get(term) ?? 0, docs.length)
      const norm = f + K1 * (1 - B + (B * len) / (avgLen || 1))
      score += termIdf * ((f * (K1 + 1)) / norm)
    }
    if (score > 0) hits.push({ id: doc.id, score, doc })
  }
  hits.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
  return hits.slice(0, Math.max(0, limit))
}
