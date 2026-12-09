import { buildIndexDocs, search } from '../catalog/bm25.js'
import { searchNative, type NativeFeature } from '../catalog/native.js'
import { prerank, type ProfileLike } from '../catalog/prerank.js'
import { staleDaysOf, type IndexMeta } from '../catalog/store.js'
import type { Entry, Variant, VariantType } from '../catalog/types.js'
import { VERDICT_CONTRACT, VERDICT_RULES } from './contract.js'

export interface PlanCandidate {
  repo: string
  name: string
  description: string
  maturity: number
  stars?: number
  score: number
  profileHits: number
  variants: Array<{ type: string; installTarget: string | null }>
  links?: Entry['links']
}

export interface PlanArgs {
  /** 留空 = 热门模式：按成熟度给新用户推荐一批可装的条目 */
  query?: string
  keywords?: string[]
  limit?: number
}

export interface PlanDeps {
  loadIndex: () => Promise<{ entries: Entry[] } | null>
  loadMeta?: () => Promise<IndexMeta | null>
  loadNative?: () => Promise<NativeFeature[]>
  profile?: () => ProfileLike | null | Promise<ProfileLike | null>
  now?: () => number
  /** 超过这么多天给 refreshHint，默认 7 */
  staleAfterDays?: number
  /** staleOnly（默认）只在过期时提示；always 每次都问；never 不问 */
  refreshMode?: 'staleOnly' | 'always' | 'never'
}

export type PlanResult =
  | {
      ok: true
      query: string
      /** true 表示空 query 的热门模式（按成熟度推荐，而非检索命中） */
      popular: boolean
      candidates: PlanCandidate[]
      total: number
      verdictContract: typeof VERDICT_CONTRACT
      verdictRules: readonly string[]
      nativeHints: NativeFeature[]
      profileSummary: string | null
      staleDays: number | null
      refreshHint?: string
      hint?: string
    }
  | { ok: false; guidance: string }

export const NO_INDEX_GUIDANCE =
  '本地还没有插件索引。先运行 scout_sync 拉取（需要能访问 GitHub Pages 或 npm），或者等每日构建完成后重试。离线时我也会基于旧缓存工作，但至少要有一次成功的缓存。'

const VARIANT_ORDER: readonly VariantType[] = ['plugin', 'skill', 'mcp', 'preset']

/**
 * 每个变体类型只留一个装法：优先 npm（最稳），其次任意 installTarget。
 * 一个仓库常有几十个 dist/ 或 fixtures 变体，全量返回会让工具输出暴涨且难以决策。
 */
export function pickVariants(variants: Variant[] | undefined): Array<{ type: VariantType; installTarget: string | null }> {
  const best = new Map<VariantType, Variant>()
  for (const variant of variants ?? []) {
    const current = best.get(variant.type)
    if (!current) {
      best.set(variant.type, variant)
      continue
    }
    const currentNpm = current.installTarget?.startsWith('npm:') ?? false
    const candidateNpm = variant.installTarget?.startsWith('npm:') ?? false
    if (!currentNpm && candidateNpm) best.set(variant.type, variant)
    else if (!current.installTarget && variant.installTarget) best.set(variant.type, variant)
  }
  return [...best.values()]
    .sort((a, b) => VARIANT_ORDER.indexOf(a.type) - VARIANT_ORDER.indexOf(b.type))
    .map((variant) => ({ type: variant.type, installTarget: variant.installTarget ?? null }))
}

function toCandidate(ranked: ReturnType<typeof prerank>[number]): PlanCandidate {
  return {
    repo: ranked.entry.repo,
    name: ranked.entry.name,
    description: ranked.entry.description,
    maturity: ranked.entry.maturity,
    stars: ranked.entry.stars,
    score: Math.round(ranked.score * 1000) / 1000,
    profileHits: ranked.profileHits,
    variants: pickVariants(ranked.entry.variants),
    links: ranked.entry.links,
  }
}

function summaryOf(profile: ProfileLike | null | undefined): string | null {
  if (!profile || profile.disabled) return null
  const parts: string[] = []
  if (profile.stacks?.length) parts.push(`常用栈：${profile.stacks.slice(0, 4).join('、')}`)
  if (profile.languages?.length) parts.push(`语言：${profile.languages.slice(0, 4).join('、')}`)
  if (profile.tasks?.length) parts.push(`常做的事：${profile.tasks.slice(0, 3).join('、')}`)
  return parts.length > 0 ? parts.join('；') : null
}

const REFRESH_HINT_TEXT = '索引已经超过 7 天没更新，可能漏掉新仓库。要现在更新，还是先用缓存？'

export function shouldHintRefresh(
  staleDays: number | null,
  staleAfterDays: number,
  mode: 'staleOnly' | 'always' | 'never',
): boolean {
  if (mode === 'never') return false
  if (staleDays === null) return false
  return mode === 'always' ? true : staleDays > staleAfterDays
}

export async function scoutPlan(args: PlanArgs, deps: PlanDeps): Promise<PlanResult> {
  const index = await deps.loadIndex()
  if (!index || index.entries.length === 0) return { ok: false, guidance: NO_INDEX_GUIDANCE }

  const limit = Math.max(1, Math.min(args.limit ?? 12, 12))
  const query = [args.query ?? '', ...(args.keywords ?? [])].join(' ').trim()
  const profile = (await deps.profile?.()) ?? null
  // 空 query 是「新用户热门模式」：没有意图可检索时，先过滤掉跟 DSH 生态无关的仓库
  // （描述/名称里完全不提 dsh 或 deepseek harness 的，多是误爬进来的通用工具），
  // 再按 stars 排一批高热度条目，而不是返回空。
  const popular = query.length === 0
  const dshRelated = /dsh|deepseek[\s\-_]?harness/i
  const popularEntries = index.entries.filter(
    (entry) =>
      entry.repo !== 'deepseek-ai/deepseek-harness' &&
      entry.variants.length > 0 &&
      dshRelated.test(`${entry.name} ${entry.repo} ${entry.description ?? ''}`),
  )
  const popularPool = popularEntries.length > 0 ? popularEntries : index.entries
  const ranked = popular
    ? [...popularPool]
        .sort((a, b) => (b.stars ?? 0) - (a.stars ?? 0) || b.maturity - a.maturity || a.repo.localeCompare(b.repo))
        .slice(0, limit)
        .map((entry) => ({ entry, bm25: 0, score: entry.maturity / 100, profileHits: 0 }))
    : prerank(
        (() => {
          const docs = buildIndexDocs(index.entries)
          const hits = search(docs, query, Math.max(limit * 3, 30))
          const byRepo = new Map(index.entries.map((entry) => [entry.repo, entry]))
          return hits.flatMap((hit) => {
            const entry = byRepo.get(hit.id)
            return entry ? [{ entry, bm25: hit.score }] : []
          })
        })(),
        { profile: profile ?? undefined, limit },
      )

  const nativeAll = (await deps.loadNative?.()) ?? []
  const nativeHints = searchNative(nativeAll, query, 3)

  const now = deps.now?.() ?? Date.now()
  const meta = (await deps.loadMeta?.()) ?? null
  const staleDays = staleDaysOf(meta, now)
  const staleAfter = deps.staleAfterDays ?? 7

  const result: PlanResult = {
    ok: true,
    query,
    popular,
    candidates: ranked.map(toCandidate),
    total: index.entries.length,
    verdictContract: VERDICT_CONTRACT,
    verdictRules: VERDICT_RULES,
    nativeHints,
    profileSummary: summaryOf(profile),
    staleDays,
  }
  if (shouldHintRefresh(staleDays, staleAfter, deps.refreshMode ?? 'staleOnly')) {
    result.refreshHint = `${REFRESH_HINT_TEXT}\n[现在更新] [先用缓存]`
  }
  if (ranked.length === 0) {
    result.hint =
      '没有命中任何条目。不要返回空数组了事：要么用 verdict=clarify 问一个更具体的问题，要么用 verdict=decline 并建议用 DSH 自带能力。'
  } else if (popular) {
    result.hint =
      '热门模式：按 stars 排的 DSH 生态仓库，不是个性化推荐。给新用户列 2–3 个并各配一句话用途说明，让用户挑一个；' +
      'maturity 只用于排序，不是质量背书。想按需求检索就带上 query 再调一次。'
  }
  return result
}
