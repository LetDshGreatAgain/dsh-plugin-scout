import { access, mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { loadIndex, readMeta, staleDaysOf } from './catalog/store.js'
import { profilePath } from './profile/store.js'

export type CheckStatus = 'ok' | 'warn' | 'fail'

export interface DoctorCheck {
  name: string
  status: CheckStatus
  detail: string
  /** 失败时告诉用户下一步做什么 */
  fix?: string
}

export interface DoctorReport {
  checks: DoctorCheck[]
  ok: boolean
}

export interface DoctorOptions {
  cacheDir: string
  profile?: string
  dshHome?: string
  now?: number
  nodeVersion?: string
  env?: NodeJS.ProcessEnv
}

const MAX_INDEX_AGE_DAYS = 3

/** 证书候选路径：企业代理/MITM 场景下 TLS 需要它。 */
function certCandidates(cacheDir: string, dshHome: string): string[] {
  return [join(cacheDir, 'ca.pem'), join(dshHome, 'ca.pem'), join(dshHome, 'certs', 'ca.pem')]
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

export async function runDoctor(options: DoctorOptions): Promise<DoctorReport> {
  const now = options.now ?? Date.now()
  const nodeVersion = options.nodeVersion ?? process.versions.node
  const env = options.env ?? process.env
  const dshHome = options.dshHome ?? join(homedir(), '.dsh')
  const checks: DoctorCheck[] = []

  // 1. Node 版本（会话日志解析依赖 node:zlib 的 zstd API，Node 22.15 起才有）
  const [major = 0, minor = 0] = nodeVersion.split('.').map((part) => Number(part) || 0)
  const nodeOk = major > 22 || (major === 22 && minor >= 15)
  checks.push({
    name: 'node',
    status: nodeOk ? 'ok' : 'fail',
    detail: `v${nodeVersion}${nodeOk ? '' : '，插件要求 Node ≥ 22.15'}`,
    ...(nodeOk ? {} : { fix: '升级到 Node 22.15+ 或 24' }),
  })

  // 2. 缓存目录可写
  try {
    await mkdir(options.cacheDir, { recursive: true })
    const probe = join(options.cacheDir, `.probe-${process.pid}`)
    await writeFile(probe, 'ok', 'utf8')
    await unlink(probe)
    checks.push({ name: 'cache-writable', status: 'ok', detail: options.cacheDir })
  } catch (error) {
    checks.push({
      name: 'cache-writable',
      status: 'fail',
      detail: `${options.cacheDir}：${error instanceof Error ? error.message : String(error)}`,
      fix: '检查目录权限，或设置 SCOUT_CACHE_DIR 指向可写目录',
    })
  }

  // 3. 索引存在且新鲜
  const index = await loadIndex(options.cacheDir)
  const meta = await readMeta(options.cacheDir)
  if (!index) {
    checks.push({
      name: 'index',
      status: 'fail',
      detail: `未找到 ${join(options.cacheDir, 'index.json')}`,
      fix: '运行 scout sync（或调用 scout_plan，会自动拉取）',
    })
  } else {
    const age = staleDaysOf(meta, now)
    const stale = age !== null && age > MAX_INDEX_AGE_DAYS
    checks.push({
      name: 'index',
      status: stale ? 'warn' : 'ok',
      detail: `${index.entries.length} 条，${age === null ? '无元数据' : `${age} 天前拉取`}`,
      ...(stale ? { fix: '运行 scout sync 刷新索引' } : {}),
    })
  }

  // 4. 画像文件可解析（不存在也算正常）
  const profileFile = options.profile ?? profilePath()
  let profileStatus: DoctorCheck['status'] = 'ok'
  let profileDetail = '未设置（可选）'
  try {
    const text = await readFile(profileFile, 'utf8')
    const parsed = JSON.parse(text) as Record<string, unknown>
    const terms = ['stacks', 'languages', 'tasks', 'avoid'].reduce(
      (n, key) => n + (Array.isArray(parsed[key]) ? (parsed[key] as unknown[]).length : 0),
      0,
    )
    profileDetail = `${terms} 个词条`
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      profileStatus = 'warn'
      profileDetail = `无法解析 ${profileFile}`
    }
  }
  checks.push({
    name: 'profile',
    status: profileStatus,
    detail: profileDetail,
    ...(profileStatus === 'warn' ? { fix: '删除或修复 profile.json，或运行 scout profile clear' } : {}),
  })

  // 5. TLS 证书（仅提示）
  const certs: string[] = []
  for (const candidate of certCandidates(options.cacheDir, dshHome)) {
    if (await exists(candidate)) certs.push(candidate)
  }
  const proxySet = Boolean(env.HTTPS_PROXY || env.HTTP_PROXY || env.NODE_EXTRA_CA_CERTS)
  const tlsStatus: CheckStatus = proxySet && certs.length === 0 ? 'warn' : 'ok'
  checks.push({
    name: 'tls',
    status: tlsStatus,
    detail:
      certs.length > 0
        ? certs.join('，')
        : proxySet
          ? '检测到代理环境变量，但没有找到 ca.pem'
          : '未检测到自定义证书（直连正常）',
    ...(tlsStatus === 'warn' ? { fix: '把代理的 ca.pem 放到缓存目录，或 export NODE_EXTRA_CA_CERTS=<ca.pem>' } : {}),
  })

  return { checks, ok: checks.every((check) => check.status !== 'fail') }
}

const MARK: Record<CheckStatus, string> = { ok: 'OK  ', warn: 'WARN', fail: 'FAIL' }

export function renderReport(report: DoctorReport): string {
  const lines = report.checks.map((check) => {
    const base = `[${MARK[check.status]}] ${check.name.padEnd(15)} ${check.detail}`
    return check.fix ? `${base}\n        → ${check.fix}` : base
  })
  lines.push('', report.ok ? '自检通过。' : '自检发现问题，按上面的 → 处理。')
  return lines.join('\n')
}
