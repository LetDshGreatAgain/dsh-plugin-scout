import { buildIndexDocs, search } from '../catalog/bm25.js'
import { searchNative, type NativeFeature } from '../catalog/native.js'
import { prerank, type ProfileLike } from '../catalog/prerank.js'
import { staleDaysOf, type IndexMeta } from '../catalog/store.js'
import type { Entry } from '../catalog/types.js'
import { VERDICT_CONTRACT, VERDICT_RULES } from './contract.js'

export interface PlanCandidate {
  repo: string
  name: string
  description: string
  maturity: number
  score: number
  profileHits: number
  variants: Array<{ type: string; installTarget: string | null }>
  links?: Entry['links']
}

export interface PlanArgs {
  query: string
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

function toCandidate(ranked: ReturnType<typeof prerank>[number]): PlanCandidate {
  return {
    repo: ranked.entry.repo,
    name: ranked.entry.name,
    description: ranked.entry.description,
    maturity: ranked.entry.maturity,
    score: Math.round(ranked.score * 1000) / 1000,
    profileHits: ranked.profileHits,
    variants: (ranked.entry.variants ?? []).map((variant) => ({
      type: variant.type,
      installTarget: variant.installTarget ?? null,
    })),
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
  const docs = buildIndexDocs(index.entries)
  const hits = search(docs, query, Math.max(limit * 3, 30))
  const byRepo = new Map(index.entries.map((entry) => [entry.repo, entry]))
  const profile = (await deps.profile?.()) ?? null
  const ranked = prerank(
    hits.flatMap((hit) => {
      const entry = byRepo.get(hit.id)
      return entry ? [{ entry, bm25: hit.score }] : []
    }),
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
  }
  return result
}
