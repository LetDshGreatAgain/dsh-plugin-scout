/** 索引的最小镜像类型：与 dsh-plugin-index 的 index.json 保持同构，但不依赖其包。 */

export type VariantType = 'plugin' | 'skill' | 'mcp' | 'preset'

export const VARIANT_TYPES: readonly VariantType[] = ['plugin', 'skill', 'mcp', 'preset']

export interface VariantSource {
  repo: string
  ref: string | null
  path: string
}

export interface Variant {
  type: VariantType
  installTarget: string | null
  registry: string | null
  npmName?: string | null
  npmVersion?: string | null
  source: VariantSource
  requiresRestart?: boolean
}

export interface EntryLinks {
  repo?: string
  npm?: string | null
  homepage?: string | null
}

export interface Entry {
  repo: string
  name: string
  description: string
  keywords: string[]
  stars: number
  lastCommit: string
  license: string | null
  archived: boolean
  maturity: number
  variants: Variant[]
  links?: EntryLinks
}

export interface Counts {
  entries: number
  variants: Record<VariantType, number>
}

export interface IndexFile {
  schema: 1
  generatedAt: string
  counts: Counts
  entries: Entry[]
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export function isVariantType(value: unknown): value is VariantType {
  return typeof value === 'string' && (VARIANT_TYPES as readonly string[]).includes(value)
}

/** 只需要判断“像不像索引”；字段级校验留给消费方，避免一次脏数据让整个缓存不可用。 */
export function isIndexFile(value: unknown): value is IndexFile {
  if (!isRecord(value)) return false
  if (value.schema !== 1) return false
  if (typeof value.generatedAt !== 'string') return false
  return Array.isArray(value.entries)
}

export function variantsOf(entry: Entry): Variant[] {
  return Array.isArray(entry.variants) ? entry.variants : []
}
