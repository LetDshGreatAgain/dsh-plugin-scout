import { readFile } from 'node:fs/promises'
import { request as httpsRequest } from 'node:https'
import { isIndexFile, type IndexFile } from './types.js'
import { loadIndex, readMeta, saveIndex, staleDaysOf, writeMeta, type IndexMeta } from './store.js'

export type IndexSource = 'pages' | 'npm' | 'releases'

/** 三源：Pages 为主，npm/unpkg 与 Releases 作为镜像。 */
export const SOURCE_URLS: Record<IndexSource, string> = {
  pages: 'https://letdshgreatagain.github.io/dsh-plugin-index/index.json',
  npm: 'https://unpkg.com/@dsh-scout/index/index.json',
  releases: 'https://github.com/LetDshGreatAgain/dsh-plugin-index/releases/latest/download/index.json',
}

const SOURCE_ORDER: readonly IndexSource[] = ['pages', 'npm', 'releases']

/** 企业代理 / 证书拦截环境下的传输选项。 */
export interface TlsOptions {
  /** PEM 证书链路径，作为额外信任根 */
  caFile?: string
  /** 跳过证书校验（不推荐，仅用于自签代理） */
  insecureTls?: boolean
}

export interface SyncOptions {
  cacheDir: string
  /** 首选源，失败自动回落 */
  source?: IndexSource
  /** 显式 URL，给出后不再尝试其它源 */
  url?: string
  now?: number
  fetchImpl?: typeof fetch
  timeoutMs?: number
  tls?: TlsOptions
}

export interface SyncResult {
  ok: boolean
  source: IndexSource
  url: string
  /** 304：内容没变，只刷新了 fetchedAt */
  notModified: boolean
  /** 距离上次成功抓取的天数；没有缓存为 null */
  staleDays: number | null
  fetchedAt?: number
  error?: string
  /** 每个源的失败原因，失败时给出便于用户排查 */
  attempts?: Array<{ source: IndexSource; url: string; error: string }>
}

const DEFAULT_TIMEOUT_MS = 5_000
const RETRIES = 1

function candidatesFor(options: SyncOptions): Array<{ source: IndexSource; url: string }> {
  if (options.url) return [{ source: options.source ?? 'pages', url: options.url }]
  const primary = options.source ?? 'pages'
  const rest = SOURCE_ORDER.filter((s) => s !== primary)
  return [primary, ...rest].map((source) => ({ source, url: SOURCE_URLS[source] }))
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

interface RawResponse {
  status: number
  etag: string | null
  text: string
}

/** 显式 caFile / insecureTls 时改用 node:https，以便在代理或证书拦截环境中工作。 */
async function fetchRaw(
  url: string,
  headers: Record<string, string>,
  options: SyncOptions,
  timeoutMs: number,
): Promise<RawResponse> {
  const tls = options.tls
  if (!tls || (!tls.caFile && !tls.insecureTls)) {
    const res = await fetchWithTimeout(url, { headers }, options.fetchImpl ?? fetch, timeoutMs)
    const text = await res.text()
    return { status: res.status, etag: res.headers.get('etag'), text }
  }
  const ca = tls.caFile ? await readFile(tls.caFile) : undefined
  return new Promise((resolve, reject) => {
    const req = httpsRequest(url, {
      method: 'GET',
      headers,
      ca,
      rejectUnauthorized: !tls.insecureTls,
    }, (res) => {
      const chunks: Buffer[] = []
      res.on('data', (chunk: Buffer) => chunks.push(chunk))
      res.on('end', () =>
        resolve({
          status: res.statusCode ?? 0,
          etag: typeof res.headers.etag === 'string' ? res.headers.etag : null,
          text: Buffer.concat(chunks).toString('utf8'),
        }),
      )
    })
    req.setTimeout(timeoutMs, () => req.destroy(new Error(`timeout after ${timeoutMs}ms`)))
    req.on('error', reject)
    req.end()
  })
}

async function attempt(
  entry: { source: IndexSource; url: string },
  options: SyncOptions,
  now: number,
): Promise<{ ok: true; notModified: boolean } | { ok: false; error: string }> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const meta = await readMeta(options.cacheDir)
  const cached = await loadIndex(options.cacheDir)
  const headers: Record<string, string> = { accept: 'application/json' }
  if (meta?.etag && cached && meta.url === entry.url) headers['if-none-match'] = meta.etag

  let lastError = 'unknown error'
  for (let attemptNo = 0; attemptNo <= RETRIES; attemptNo += 1) {
    try {
      const res = await fetchRaw(entry.url, headers, options, timeoutMs)
      if (res.status === 304) {
        if (!meta || !cached) return { ok: false, error: 'HTTP 304 without cache' }
        await writeMeta(options.cacheDir, { ...meta, fetchedAt: now, url: entry.url, source: entry.source })
        return { ok: true, notModified: true }
      }
      if (res.status < 200 || res.status >= 300) {
        lastError = `HTTP ${res.status}`
        // 4xx 不值得重试
        if (res.status >= 400 && res.status < 500) break
        continue
      }
      let payload: unknown
      try {
        payload = JSON.parse(res.text)
      } catch {
        return { ok: false, error: 'malformed index payload' }
      }
      if (!isIndexFile(payload)) return { ok: false, error: 'malformed index payload' }
      const index = payload as IndexFile
      const nextMeta: IndexMeta = {
        url: entry.url,
        source: entry.source,
        etag: res.etag,
        fetchedAt: now,
        generatedAt: index.generatedAt,
        entries: index.entries.length,
      }
      await saveIndex(options.cacheDir, index, nextMeta)
      return { ok: true, notModified: false }
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error)
    }
  }
  return { ok: false, error: lastError }
}

/**
 * 拉取索引。永不抛错：失败时返回 ok:false 且保留旧缓存，调用方用 staleDays 决定提示。
 */
export async function syncIndex(options: SyncOptions): Promise<SyncResult> {
  const now = options.now ?? Date.now()
  const candidates = candidatesFor(options)
  const first = candidates[0]!
  let error = 'no source attempted'
  const attempts: Array<{ source: IndexSource; url: string; error: string }> = []

  for (const entry of candidates) {
    const outcome = await attempt(entry, options, now)
    if (outcome.ok) {
      const meta = await readMeta(options.cacheDir)
      return {
        ok: true,
        source: entry.source,
        url: entry.url,
        notModified: outcome.notModified,
        staleDays: staleDaysOf(meta, now),
        fetchedAt: meta?.fetchedAt,
      }
    }
    error = outcome.error
    attempts.push({ source: entry.source, url: entry.url, error: outcome.error })
  }

  const meta = await readMeta(options.cacheDir)
  return {
    ok: false,
    source: first.source,
    url: first.url,
    notModified: false,
    staleDays: staleDaysOf(meta, now),
    error,
    attempts,
  }
}
