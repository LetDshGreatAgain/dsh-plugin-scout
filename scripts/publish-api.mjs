#!/usr/bin/env node
/**
 * 纯 API 发布（不依赖 git push / github.com 可达性），适合国内网络或本机只有 api.github.com 可达的场景。
 * 用 Git Data API 一次性提交：blob → tree → commit → ref。
 *
 * 用法：
 *   $env:NODE_TLS_REJECT_UNAUTHORIZED='0'   # 仅当本机有 FastGithub 之类 MITM 代理时
 *   $env:GITHUB_TOKEN='ghp_xxx'; node scripts/publish-api.mjs [--repo dsh-plugin-scout] [--desc "..."]
 *
 * token scope: repo；只从环境变量读取。
 */
import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const args = process.argv.slice(2)
const flag = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined)

const token = process.env.GITHUB_TOKEN
if (!token) {
  console.error('missing GITHUB_TOKEN')
  process.exit(2)
}
const repoName = flag('--repo') ?? 'dsh-plugin-scout'
const description =
  flag('--desc') ?? 'DSH 选型顾问：把一句诉求变成该装哪个插件/技能、为什么、装没装的决策，并完成安装与验证'
const API = 'https://api.github.com'
const H = {
  authorization: `Bearer ${token}`,
  accept: 'application/vnd.github+json',
  'content-type': 'application/json',
  'user-agent': 'dsh-scout-publisher',
  'x-github-api-version': '2022-11-28',
}

async function api(method, path, body) {
  const res = await fetch(`${API}${path}`, { method, headers: H, body: body ? JSON.stringify(body) : undefined })
  const text = await res.text()
  let json = null
  try {
    json = text ? JSON.parse(text) : null
  } catch {}
  if (res.status >= 400) {
    const msg = json?.message ?? text.slice(0, 300)
    throw new Error(`${method} ${path} → ${res.status} ${msg}`)
  }
  return json
}

const me = await api('GET', '/user')
const owner = me.login
const full = `${owner}/${repoName}`
console.log(`auth: ${owner}`)

const repo = await api('GET', `/repos/${full}`)
const head = repo.default_branch
console.log(`repo exists: ${full} (default branch ${head})`)

const files = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' })
  .split(/\r?\n/)
  .map((s) => s.trim())
  .filter(Boolean)
console.log(`files: ${files.length}`)

const ref = await api('GET', `/repos/${full}/git/ref/heads/${head}`)
const parents = ref?.object?.sha ? [ref.object.sha] : []

const tree = []
for (const path of files) {
  const buf = await readFile(join(root, path))
  const blob = await api('POST', `/repos/${full}/git/blobs`, {
    content: buf.toString('base64'),
    encoding: 'base64',
  })
  tree.push({ path, mode: '100644', type: 'blob', sha: blob.sha })
}

const newTree = await api('POST', `/repos/${full}/git/trees`, { tree })
const subject = execFileSync('git', ['log', '-1', '--format=%s'], { cwd: root, encoding: 'utf8' }).trim()
const commit = await api('POST', `/repos/${full}/git/commits`, {
  message: subject || 'chore: sync',
  tree: newTree.sha,
  parents,
})

if (!head || parents.length === 0) {
  await api('POST', `/repos/${full}/git/refs`, { ref: 'refs/heads/main', sha: commit.sha })
  console.log(`pushed initial commit ${commit.sha.slice(0, 7)} → main`)
} else {
  await api('PATCH', `/repos/${full}/git/refs/heads/${head}`, { sha: commit.sha, force: true })
  console.log(`pushed commit ${commit.sha.slice(0, 7)} → ${head}`)
}

console.log(`\ndone → https://github.com/${full}`)
