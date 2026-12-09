import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

/** 画像字段：都只存短语，不存对话原文。 */
export interface Profile {
  stacks: string[]
  languages: string[]
  tasks: string[]
  avoid: string[]
  disabled: boolean
  updatedAt: string
  /** 词条来源与强度；旧文件没有也照常工作。 */
  evidence?: ProfileEvidence
}

/** key: `${field}:${term}`；由 evidence.ts 读写。 */
export type ProfileEvidence = Record<string, { count: number; sessions: number; lastSeen: string; origin: 'manual' | 'distill' }>

export type ProfileTerms = Partial<Pick<Profile, 'stacks' | 'languages' | 'tasks' | 'avoid'>>

/** 每个字段最多保留的条目数，超出淘汰最旧的。 */
export const MAX_TERMS = 20

export const DEFAULT_PROFILE_PATH = join(homedir(), '.dsh', 'scout', 'profile.json')

export function emptyProfile(): Profile {
  return { stacks: [], languages: [], tasks: [], avoid: [], disabled: false, updatedAt: new Date(0).toISOString() }
}

export function profilePath(): string {
  return DEFAULT_PROFILE_PATH
}

function normalize(value: string): string {
  return value.trim().replace(/\s+/g, ' ')
}

function mergeTerms(existing: string[], incoming: string[] | undefined): string[] {
  const merged = [...existing]
  for (const raw of incoming ?? []) {
    const term = normalize(raw)
    if (!term) continue
    const index = merged.findIndex((item) => item.toLowerCase() === term.toLowerCase())
    if (index >= 0) continue
    merged.push(term)
  }
  // 超出上限时淘汰最旧的（数组头部）
  return merged.slice(Math.max(0, merged.length - MAX_TERMS))
}

export async function readProfile(path = profilePath()): Promise<Profile> {
  try {
    const raw = await readFile(path, 'utf8')
    const parsed = JSON.parse(raw) as Partial<Profile>
    return {
      stacks: Array.isArray(parsed.stacks) ? parsed.stacks : [],
      languages: Array.isArray(parsed.languages) ? parsed.languages : [],
      tasks: Array.isArray(parsed.tasks) ? parsed.tasks : [],
      avoid: Array.isArray(parsed.avoid) ? parsed.avoid : [],
      disabled: parsed.disabled === true,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date(0).toISOString(),
      ...(parsed.evidence && typeof parsed.evidence === 'object' ? { evidence: parsed.evidence } : {}),
    }
  } catch {
    await backupCorrupt(path)
    return emptyProfile()
  }
}

async function backupCorrupt(path: string): Promise<void> {
  try {
    await readFile(path, 'utf8')
  } catch {
    return
  }
  // 文件存在但读/解析失败：留档，绝不静默删除
  try {
    await rename(path, `${path}.bak`)
  } catch {
    // 改名失败（权限/占用）时保持原样
  }
}

export async function writeProfile(profile: Profile, path = profilePath()): Promise<Profile> {
  const next: Profile = { ...profile, updatedAt: new Date().toISOString() }
  await mkdir(dirname(path), { recursive: true })
  const tmp = `${path}.tmp-${process.pid}-${Date.now()}`
  await writeFile(tmp, JSON.stringify(next, null, 2), 'utf8')
  await rename(tmp, path)
  return next
}

/** 学一次：只增不删、去重、每字段上限 20。 */
export async function learn(terms: ProfileTerms, path = profilePath()): Promise<Profile> {
  const current = await readProfile(path)
  const next: Profile = {
    ...current,
    stacks: mergeTerms(current.stacks, terms.stacks),
    languages: mergeTerms(current.languages, terms.languages),
    tasks: mergeTerms(current.tasks, terms.tasks),
    avoid: mergeTerms(current.avoid, terms.avoid),
  }
  return writeProfile(next, path)
}

/** 给宿主模型看的画像摘要；disabled 或空画像返回 null。 */
export function summary(profile: Profile): string | null {
  if (profile.disabled) return null
  const parts: string[] = []
  if (profile.stacks.length > 0) parts.push(`技术栈：${profile.stacks.slice(0, 5).join('、')}`)
  if (profile.languages.length > 0) parts.push(`语言：${profile.languages.slice(0, 5).join('、')}`)
  if (profile.tasks.length > 0) parts.push(`常做的事：${profile.tasks.slice(0, 4).join('、')}`)
  if (profile.avoid.length > 0) parts.push(`不想看到：${profile.avoid.join('、')}`)
  return parts.length > 0 ? parts.join('；') : null
}

export async function setDisabled(disabled: boolean, path = profilePath()): Promise<Profile> {
  const current = await readProfile(path)
  return writeProfile({ ...current, disabled }, path)
}

export async function clear(path = profilePath()): Promise<void> {
  await writeProfile(emptyProfile(), path)
}
