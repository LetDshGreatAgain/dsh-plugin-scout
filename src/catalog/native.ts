import { tokenize } from './bm25.js'

/** native.json 的一条能力记录（M1 产出）。 */
export interface NativeFeature {
  id: string
  kind: 'tool' | 'plugin' | 'skill'
  title: string
  summary: string
  source?: string
  [key: string]: unknown
}

export function isNativeFeature(value: unknown): value is NativeFeature {
  if (typeof value !== 'object' || value === null) return false
  const record = value as Record<string, unknown>
  return typeof record.id === 'string' && typeof record.kind === 'string' && typeof record.title === 'string'
}

/** 用与检索一致的分词做简单子串匹配；命中越多越靠前。 */
export function searchNative(features: NativeFeature[], query: string, limit = 3): NativeFeature[] {
  const terms = [...new Set(tokenize(query))]
  if (terms.length === 0) return []
  const scored = features
    .map((feature) => {
      const hay = `${feature.id} ${feature.title} ${feature.summary}`.toLowerCase()
      let hits = 0
      for (const term of terms) if (hay.includes(term)) hits += 1
      return { feature, hits }
    })
    .filter((item) => item.hits > 0)
    .sort((a, b) => b.hits - a.hits || a.feature.id.localeCompare(b.feature.id))
  return scored.slice(0, limit).map((item) => item.feature)
}
