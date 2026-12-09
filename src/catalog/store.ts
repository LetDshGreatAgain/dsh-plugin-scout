import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { isIndexFile, type IndexFile } from './types.js'

export interface IndexMeta {
  /** 数据来源 URL */
  url: string
  /** 源标识 pages / npm / releases */
  source: string
  etag: string | null
  /** 上次成功取到数据的时间（毫秒） */
  fetchedAt: number
  /** 索引自身的生成时间 */
  generatedAt: string
  entries: number
}

/** 默认缓存根目录：~/.dsh/scout/cache */
export function defaultCacheDir(): string {
  return join(homedir(), '.dsh', 'scout', 'cache')
}

export const indexPath = (cacheDir: string): string => join(cacheDir, 'index.json')
export const metaPath = (cacheDir: string): string => join(cacheDir, 'meta.json')
export const entriesDir = (cacheDir: string): string => join(cacheDir, 'entries')

/** 单条目分片文件名，与 M1 的 shardName 保持一致：owner__name.json */
export function shardName(repo: string): string {
  return `${repo.replace('/', '__')}.json`
}

async function readJson<T>(file: string): Promise<T | null> {
  try {
    const text = await readFile(file, 'utf8')
    return JSON.parse(text) as T
  } catch {
    return null
  }
}

/** 先写临时文件再 rename：Windows 上不能直接覆盖正在被读的文件。 */
async function writeAtomic(file: string, text: string): Promise<void> {
  await mkdir(dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`
  await writeFile(tmp, text, 'utf8')
  await rename(tmp, file)
}

export async function loadIndex(cacheDir: string): Promise<IndexFile | null> {
  const parsed = await readJson<unknown>(indexPath(cacheDir))
  return isIndexFile(parsed) ? parsed : null
}

export async function readMeta(cacheDir: string): Promise<IndexMeta | null> {
  const parsed = await readJson<Partial<IndexMeta>>(metaPath(cacheDir))
  if (!parsed || typeof parsed.fetchedAt !== 'number' || typeof parsed.url !== 'string') return null
  return {
    url: parsed.url,
    source: typeof parsed.source === 'string' ? parsed.source : 'pages',
    etag: typeof parsed.etag === 'string' ? parsed.etag : null,
    fetchedAt: parsed.fetchedAt,
    generatedAt: typeof parsed.generatedAt === 'string' ? parsed.generatedAt : '',
    entries: typeof parsed.entries === 'number' ? parsed.entries : 0,
  }
}

export async function saveIndex(cacheDir: string, index: IndexFile, meta: IndexMeta): Promise<void> {
  await writeAtomic(indexPath(cacheDir), JSON.stringify(index))
  await writeAtomic(metaPath(cacheDir), JSON.stringify(meta))
}

export async function writeMeta(cacheDir: string, meta: IndexMeta): Promise<void> {
  await writeAtomic(metaPath(cacheDir), JSON.stringify(meta))
}

export async function loadShard<T>(cacheDir: string, repo: string): Promise<T | null> {
  return readJson<T>(join(entriesDir(cacheDir), shardName(repo)))
}

export async function saveShard(cacheDir: string, repo: string, value: unknown): Promise<void> {
  await writeAtomic(join(entriesDir(cacheDir), shardName(repo)), JSON.stringify(value))
}

/** 缓存新鲜度（天）；没有缓存时返回 null。 */
export function staleDaysOf(meta: IndexMeta | null, now: number): number | null {
  if (!meta) return null
  return Math.max(0, Math.floor((now - meta.fetchedAt) / 86_400_000))
}
