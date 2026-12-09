#!/usr/bin/env node
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { buildIndexDocs, search } from './catalog/bm25.js'
import { isNativeFeature, type NativeFeature } from './catalog/native.js'
import { defaultCacheDir, loadIndex, readMeta, staleDaysOf } from './catalog/store.js'
import type { Entry } from './catalog/types.js'
import { renderReport, runDoctor } from './doctor.js'
import { distill, type DistillResult } from './profile/distill.js'
import { profilePath, readProfile, summary } from './profile/store.js'
import { scoutFind } from './tools/find.js'
import { findEntry } from './tools/install.js'
import { scoutPlan } from './tools/plan.js'
import { listInstalledPlugins, scoutVerify } from './tools/verify.js'

export interface CliIo {
  out: (line: string) => void
  err: (line: string) => void
}

export interface CliOptions {
  /** 覆盖缓存目录；默认 $SCOUT_CACHE_DIR 或 ~/.dsh/scout/cache */
  cacheDir?: string
  /** 覆盖画像路径；默认 $SCOUT_PROFILE_PATH 或 ~/.dsh/scout/profile.json */
  profilePath?: string
  /** 覆盖 DSH 主目录；默认 $DSH_HOME 或 ~/.dsh */
  dshHome?: string
  /** 便于测试的时间源 */
  now?: () => number
}

interface Parsed {
  command: string
  args: string[]
  flags: Map<string, string | true>
}

const FLAGS = new Set([
  'dry-run',
  'json',
  'since',
  'min-sessions',
  'min-count',
  'exclude',
  'sessions-root',
  'profile',
  'limit',
  'cache',
  'dsh-home',
])

function parse(argv: string[]): Parsed {
  const args: string[] = []
  const flags = new Map<string, string | true>()
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i] as string
    if (token.startsWith('--')) {
      const [rawName, inline] = token.slice(2).split('=')
      const name = rawName ?? ''
      if (!FLAGS.has(name)) continue
      if (inline !== undefined) {
        flags.set(name, inline)
      } else if (name === 'dry-run' || name === 'json') {
        flags.set(name, true)
      } else {
        const value = argv[i + 1]
        if (value === undefined || value.startsWith('--')) {
          flags.set(name, true)
        } else {
          flags.set(name, value)
          i += 1
        }
      }
    } else {
      args.push(token)
    }
  }
  return { command: args[0] ?? 'help', args: args.slice(1), flags }
}

function stringFlag(parsed: Parsed, name: string): string | undefined {
  const value = parsed.flags.get(name)
  return typeof value === 'string' ? value : undefined
}

function boolFlag(parsed: Parsed, name: string): boolean {
  return parsed.flags.get(name) === true
}

function parseDays(value: string | undefined): number | undefined {
  if (!value) return undefined
  const match = /^(\d+)(?:d|day|days)?$/i.exec(value.trim())
  return match?.[1] ? Number(match[1]) : undefined
}

function parseLimit(parsed: Parsed, fallback: number, max: number): number {
  const raw = Number(stringFlag(parsed, 'limit') ?? fallback)
  return Number.isFinite(raw) && raw > 0 ? Math.min(Math.floor(raw), max) : fallback
}

function resolvePaths(parsed: Parsed, options: CliOptions): { cacheDir: string; profilePath: string; dshHome: string } {
  return {
    cacheDir: options.cacheDir ?? stringFlag(parsed, 'cache') ?? process.env.SCOUT_CACHE_DIR ?? defaultCacheDir(),
    profilePath: options.profilePath ?? stringFlag(parsed, 'profile') ?? process.env.SCOUT_PROFILE_PATH ?? profilePath(),
    dshHome: options.dshHome ?? stringFlag(parsed, 'dsh-home') ?? process.env.DSH_HOME ?? join(homedir(), '.dsh'),
  }
}

function renderDistill(result: DistillResult, dryRun: boolean): string {
  const lines: string[] = []
  lines.push(`会话：扫描 ${result.scanned} 个，使用 ${result.used} 个，跳过 ${result.skipped} 个`)
  lines.push(`根目录：${result.root}`)
  if (result.accepted.length === 0) {
    lines.push('没有达到阈值的词条（需要 ≥2 次出现且覆盖 ≥2 个会话）。')
  } else {
    for (const hit of result.accepted) {
      const sampled = hit.titles.length > 0 ? `  例：${hit.titles[0]}` : ''
      lines.push(`[采纳] ${hit.field}:${hit.term}  ×${hit.count} / ${hit.sessions} 个会话${sampled}`)
    }
  }
  for (const hit of result.rejected.slice(0, 10)) {
    lines.push(`[跳过] ${hit.field}:${hit.term}  ×${hit.count} / ${hit.sessions} 个会话（未达阈值）`)
  }
  if (result.rejected.length > 10) lines.push(`[跳过] 其余 ${result.rejected.length - 10} 条略`)
  if (dryRun) lines.push('dry-run：未写入画像。')
  else if (result.written) lines.push(`画像已更新：${result.added.length} 条新增`)
  else lines.push('画像无变化（本轮没有新词条）。')
  return lines.join('\n')
}

/** 批量读 native 提示：优先缓存目录，其次包内 data/native.json。 */
async function loadNative(cacheDir: string): Promise<NativeFeature[]> {
  const readFeatures = async (file: string): Promise<NativeFeature[]> => {
    try {
      const parsed = JSON.parse(await readFile(file, 'utf8')) as { features?: unknown }
      return Array.isArray(parsed.features) ? parsed.features.filter(isNativeFeature) : []
    } catch {
      return []
    }
  }
  const cached = await readFeatures(join(cacheDir, 'native.json'))
  if (cached.length > 0) return cached
  return readFeatures(join(dirname(fileURLToPath(import.meta.url)), '..', 'data', 'native.json'))
}

function renderSearch(query: string, total: number, hits: Array<{ name: string; repo: string; maturity: number; score: number; variants: Array<{ type: string; installTarget: string | null }> }>): string {
  const lines = [`检索「${query}」：命中 ${hits.length} 条（索引共 ${total} 条）`]
  for (const hit of hits) {
    const targets = hit.variants
      .filter((variant) => variant.installTarget)
      .map((variant) => `${variant.type}:${variant.installTarget}`)
      .join('，')
    lines.push(`- ${hit.name}（maturity ${hit.maturity}，score ${hit.score}）${targets ? ` 装法：${targets}` : ''}`)
    lines.push(`  ${hit.repo}`)
  }
  return lines.join('\n')
}

function renderPlan(result: {
  query: string
  popular: boolean
  total: number
  candidates: Array<{
    name: string
    repo: string
    description: string
    maturity: number
    score: number
    profileHits: number
    variants: Array<{ type: string; installTarget: string | null }>
  }>
  nativeHints: Array<{ title: string }>
  profileSummary: string | null
  staleDays: number | null
  refreshHint?: string
  hint?: string
}): string {
  const fresh = result.staleDays === null ? '索引新鲜度未知' : `索引 ${result.staleDays} 天前更新`
  const lines = [
    result.popular ? `热门模式：候选 ${result.candidates.length} 个（索引共 ${result.total} 条，${fresh}）` : `候选 ${result.candidates.length} 个（索引共 ${result.total} 条，${fresh}）`,
  ]
  result.candidates.forEach((candidate, index) => {
    const targets = candidate.variants
      .filter((variant) => variant.installTarget)
      .map((variant) => `${variant.type}:${variant.installTarget}`)
      .join('，')
    const profile = candidate.profileHits > 0 ? `，画像命中 ${candidate.profileHits}` : ''
    lines.push(`${index + 1}. ${candidate.name}（maturity ${candidate.maturity}，score ${candidate.score}${profile}）`)
    if (candidate.description) lines.push(`   ${candidate.description}`)
    lines.push(`   ${candidate.repo}${targets ? `｜装法：${targets}` : ''}`)
  })
  if (result.nativeHints.length > 0) lines.push(`DSH 自带能力：${result.nativeHints.map((hint) => hint.title).join('、')}`)
  if (result.profileSummary) lines.push(`画像：${result.profileSummary}`)
  if (result.refreshHint) lines.push(result.refreshHint)
  if (result.hint) lines.push(result.hint)
  return lines.join('\n')
}

async function renderStats(
  cacheDir: string,
  options: CliOptions,
): Promise<{ text: string; json: Record<string, unknown> }> {
  const [index, meta, profile] = await Promise.all([loadIndex(cacheDir), readMeta(cacheDir), readProfile(options.profilePath ?? profilePath())])
  const now = options.now?.() ?? Date.now()
  const staleDays = staleDaysOf(meta, now)
  const entries = index?.entries ?? []
  const countVariant = (type: string): number => entries.filter((entry) => (entry.variants ?? []).some((variant) => variant.type === type)).length
  const json = {
    ok: entries.length > 0,
    cacheDir,
    entries: entries.length,
    variants: {
      plugin: countVariant('plugin'),
      skill: countVariant('skill'),
      mcp: countVariant('mcp'),
      preset: countVariant('preset'),
    },
    generatedAt: index?.generatedAt ?? null,
    fetchedAt: meta?.fetchedAt ?? null,
    staleDays,
    source: meta?.source ?? null,
    url: meta?.url ?? null,
    profile: summary(profile),
    profilePath: options.profilePath ?? profilePath(),
  }
  if (entries.length === 0) return { text: '本地还没有索引缓存。先运行 scout sync 或 scout_sync 工具拉取。', json }
  const lines = [
    `缓存：${cacheDir}`,
    `条目：${entries.length}`,
    `插件：${json.variants.plugin}｜技能：${json.variants.skill}｜MCP：${json.variants.mcp}｜预设：${json.variants.preset}`,
    `索引生成：${index?.generatedAt ?? '未知'}`,
    `上次拉取：${meta ? new Date(meta.fetchedAt).toISOString() : '未知'}（${staleDays ?? '?'} 天前，源：${meta?.source ?? '?'}）`,
    `画像：${json.profile ?? '空'}`,
  ]
  return { text: lines.join('\n'), json }
}

export async function runCli(argv: string[], io: CliIo, options: CliOptions = {}): Promise<number> {
  const parsed = parse(argv)
  const [group, action] = [parsed.command, parsed.args[0]]
  const paths = resolvePaths(parsed, options)
  const json = boolFlag(parsed, 'json')

  if (group === 'profile' && action === 'distill') {
    const sinceDays = parseDays(stringFlag(parsed, 'since'))
    const minSessions = Number(stringFlag(parsed, 'min-sessions') ?? '2')
    const minCount = Number(stringFlag(parsed, 'min-count') ?? '2')
    const exclude = stringFlag(parsed, 'exclude')
    const dryRun = boolFlag(parsed, 'dry-run')
    const result = await distill({
      ...(stringFlag(parsed, 'sessions-root') ? { root: stringFlag(parsed, 'sessions-root') as string } : {}),
      ...(stringFlag(parsed, 'profile') ? { profilePath: stringFlag(parsed, 'profile') as string } : {}),
      ...(sinceDays ? { sinceDays } : {}),
      minSessions: Number.isFinite(minSessions) && minSessions > 0 ? minSessions : 2,
      minCount: Number.isFinite(minCount) && minCount > 0 ? minCount : 2,
      ...(exclude ? { exclude: [exclude] } : {}),
      dryRun,
    })
    if (json) io.out(JSON.stringify(result, null, 2))
    else io.out(renderDistill(result, dryRun))
    return 0
  }

  if (group === 'profile' && action === 'show') {
    const profile = await readProfile(paths.profilePath)
    if (json) {
      io.out(JSON.stringify(profile, null, 2))
      return 0
    }
    io.out(summary(profile) ?? '画像是空的（或已禁用）。')
    io.out(`路径：${paths.profilePath}`)
    return 0
  }

  if (group === 'search') {
    const query = parsed.args.join(' ').trim()
    if (!query) {
      io.err('缺少检索词，例如：scout search git hooks')
      return 2
    }
    const result = await scoutFind(
      { query, limit: parseLimit(parsed, 10, 20) },
      { loadIndex: () => loadIndex(paths.cacheDir) },
    )
    if (!result.ok) {
      io.err(result.guidance)
      return 1
    }
    if (json) io.out(JSON.stringify(result, null, 2))
    else io.out(renderSearch(result.query, result.total, result.hits))
    return 0
  }

  if (group === 'plan') {
    const query = parsed.args.join(' ').trim()
    const result = await scoutPlan(
      { query, limit: parseLimit(parsed, 10, 12) },
      {
        loadIndex: () => loadIndex(paths.cacheDir),
        loadMeta: () => readMeta(paths.cacheDir),
        loadNative: () => loadNative(paths.cacheDir),
        profile: () => readProfile(paths.profilePath),
        now: options.now,
      },
    )
    if (!result.ok) {
      io.err(result.guidance)
      return 1
    }
    if (json) {
      io.out(JSON.stringify(result, null, 2))
      return 0
    }
    io.out(renderPlan(result))
    return 0
  }

  if (group === 'stats') {
    const { text, json: payload } = await renderStats(paths.cacheDir, paths)
    io.out(json ? JSON.stringify(payload, null, 2) : text)
    return payload.ok ? 0 : 1
  }

  if (group === 'verify') {
    const name = action ?? ''
    if (!name) {
      io.err('缺少条目名，例如：scout verify demo')
      return 2
    }
    const result = await scoutVerify(
      { name },
      {
        loadEntry: async (needle: string): Promise<Entry | null> => findEntry((await loadIndex(paths.cacheDir))?.entries ?? [], needle),
        listPlugins: () => listInstalledPlugins(paths.dshHome),
        dshHome: paths.dshHome,
      },
    )
    if (json) io.out(JSON.stringify(result, null, 2))
    else if (result.ok) io.out(`验证通过：${result.evidence.join('；') || 'ok'}`)
    else io.out(`验证未通过：${result.remediation ?? 'unknown'}`)
    return result.ok ? 0 : 1
  }

  if (group === 'doctor') {
    const report = await runDoctor({
      cacheDir: paths.cacheDir,
      profile: paths.profilePath,
      dshHome: paths.dshHome,
      ...(options.now ? { now: options.now() } : {}),
    })
    io.out(json ? JSON.stringify(report, null, 2) : renderReport(report))
    return report.ok ? 0 : 1
  }

  io.out(`scout 用法：
  scout search <检索词...> [--limit 10] [--json] [--cache <dir>]
  scout plan <诉求...> [--limit 10] [--json] [--cache <dir>]   # 诉求留空 = 热门模式
  scout stats [--json] [--cache <dir>]
  scout doctor [--json] [--cache <dir>] [--profile <path>] [--dsh-home <dir>]
  scout verify <条目名> [--json] [--cache <dir>] [--dsh-home <dir>]
  scout profile distill [--since 30d] [--min-sessions 2] [--min-count 2] [--dry-run] [--json]
                        [--exclude <workspace 子串>] [--sessions-root <dir>] [--profile <path>]
  scout profile show [--json] [--profile <path>]

环境变量：SCOUT_CACHE_DIR（索引缓存）、SCOUT_PROFILE_PATH（画像）、DSH_HOME（DSH 主目录）`)
  return group === 'help' ? 0 : 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCli(process.argv.slice(2), { out: (line) => console.log(line), err: (line) => console.error(line) })
    .then((code) => {
      process.exitCode = code
    })
    .catch((error: unknown) => {
      console.error(`scout: ${error instanceof Error ? error.message : String(error)}`)
      process.exitCode = 1
    })
}
