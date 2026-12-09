import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { Entry, Variant } from '../catalog/types.js'

export interface InstallDeps {
  /** 按 name 或 repo 查索引条目 */
  loadEntry: (name: string) => Promise<Entry | null>
  /** 默认 $DSH_HOME 或 ~/.dsh */
  dshHome?: string
  fetchImpl?: typeof fetch
}

export type InstallFailureReason = 'not_found' | 'conflict' | 'fetch_failed' | 'no_source'

export interface InstallResult {
  installed: boolean
  /** 成功时写入的目录 */
  path?: string
  /** 成功后让宿主模型调 scout_verify 的提示 */
  verifyHint?: string
  /** 失败原因 */
  reason?: InstallFailureReason
  /** 需要宿主模型代为执行的动作 */
  action?: 'delegate'
  /** 交给 plugin_manager 的参数，绝不自己装包 */
  plan?: { tool: 'plugin_manager'; args: { action: 'install_bundle'; target: string } }
  message?: string
}

function dshHomeOf(deps: InstallDeps): string {
  return deps.dshHome ?? process.env.DSH_HOME ?? join(homedir(), '.dsh')
}

function rawUrlOf(variant: Variant): string | null {
  const { source } = variant
  if (!source?.repo || !source.path) return null
  const ref = source.ref ?? 'HEAD'
  return `https://raw.githubusercontent.com/${source.repo}/${ref}/${source.path}`
}

function bundleTargetOf(entry: Entry, variant: Variant): string {
  if (variant.installTarget) return variant.installTarget
  return `git+https://github.com/${entry.repo}`
}

/** 按名字找条目，优先精确 name，其次 repo，再其次不区分大小写。 */
export function findEntry(entries: Entry[], name: string): Entry | null {
  const needle = name.trim().toLowerCase()
  return (
    entries.find((entry) => entry.name.toLowerCase() === needle) ??
    entries.find((entry) => entry.repo.toLowerCase() === needle) ??
    entries.find((entry) => entry.repo.split('/').at(-1)?.toLowerCase() === needle) ??
    null
  )
}

export async function scoutInstall(
  args: { name: string; variantType?: Variant['type'] },
  deps: InstallDeps,
): Promise<InstallResult> {
  const entry = await deps.loadEntry(args.name)
  if (!entry) {
    return { installed: false, reason: 'not_found', message: `索引里没有 ${args.name}；先用 scout_plan 检索。` }
  }
  const variants = entry.variants ?? []
  const variant = args.variantType ? variants.find((item) => item.type === args.variantType) : variants[0]
  if (!variant) {
    return { installed: false, reason: 'no_source', message: `${entry.repo} 没有可安装的变体。` }
  }

  if (variant.type !== 'skill') {
    return {
      installed: false,
      action: 'delegate',
      plan: {
        tool: 'plugin_manager',
        args: { action: 'install_bundle', target: bundleTargetOf(entry, variant) },
      },
      message: 'bundle/mcp 安装交给 plugin_manager，由宿主执行并负责重启。',
    }
  }

  const url = rawUrlOf(variant)
  if (!url) return { installed: false, reason: 'no_source', message: 'skill 变体缺少 source 信息。' }

  const skillDir = join(dshHomeOf(deps), 'skills', entry.name)
  if (existsSync(skillDir)) {
    return {
      installed: false,
      reason: 'conflict',
      path: skillDir,
      message: `${skillDir} 已存在。要覆盖就先删除它，再重试安装。`,
    }
  }

  const fetchImpl = deps.fetchImpl ?? fetch
  let body: string
  try {
    const response = await fetchImpl(url)
    if (!response.ok) return { installed: false, reason: 'fetch_failed', message: `下载 SKILL.md 失败：HTTP ${response.status}` }
    body = await response.text()
  } catch (error) {
    return { installed: false, reason: 'fetch_failed', message: `下载 SKILL.md 失败：${String(error)}` }
  }

  // 先写临时目录再整体 rename，避免半成品 skill 被加载
  const tmpDir = `${skillDir}.tmp-${process.pid}-${Date.now()}`
  try {
    await mkdir(tmpDir, { recursive: true })
    await writeFile(join(tmpDir, 'SKILL.md'), body, 'utf8')
    await rename(tmpDir, skillDir)
  } catch (error) {
    await rm(tmpDir, { recursive: true, force: true }).catch(() => undefined)
    return { installed: false, reason: 'conflict', message: `写入失败：${String(error)}` }
  }

  return {
    installed: true,
    path: skillDir,
    verifyHint: `已写入 ${join(skillDir, 'SKILL.md')}。调用 scout_verify({ name: '${entry.name}' }) 确认 frontmatter 完整；skill 通常无需重启。`,
  }
}
