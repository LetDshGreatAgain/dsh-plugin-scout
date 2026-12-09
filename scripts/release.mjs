#!/usr/bin/env node
/**
 * 用 API 建 Release 并上传 zip（不依赖 github.com 可达，只走 api.github.com / uploads.github.com）。
 *
 * 用法：
 *   $env:NODE_TLS_REJECT_UNAUTHORIZED='0'
 *   $env:GITHUB_TOKEN='ghp_xxx'; node scripts/release.mjs [--version 0.2.0] [--notes "..."] [--zip path.zip]
 *
 * token scope: repo。
 */
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const args = process.argv.slice(2)
const flag = (n, fallback) => (args.includes(n) ? args[args.indexOf(n) + 1] : fallback)

const token = process.env.GITHUB_TOKEN
if (!token) {
  console.error('missing GITHUB_TOKEN')
  process.exit(2)
}

const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
const version = flag('--version', pkg.version)
const tag = `v${version}`
const repoName = flag('--repo', 'dsh-plugin-scout')
const notes = flag('--notes', '')
const zipPath = flag('--zip', join(root, '.tmp', `dsh-plugin-scout-${version}.zip`))

const H = {
  authorization: `Bearer ${token}`,
  accept: 'application/vnd.github+json',
  'content-type': 'application/json',
  'user-agent': 'dsh-scout-release',
  'x-github-api-version': '2022-11-28',
}

const res = await fetch('https://api.github.com/user', { headers: H })
const me = await res.json()
const full = `${me.login}/${repoName}`

// 1) 建/取 release（tag 由 release 自动创建在 main 上）
let release
{
  const r = await fetch(`https://api.github.com/repos/${full}/releases/tags/${tag}`, { headers: H })
  if (r.status === 404) {
    const created = await fetch(`https://api.github.com/repos/${full}/releases`, {
      method: 'POST',
      headers: H,
      body: JSON.stringify({
        tag_name: tag,
        target_commitish: 'main',
        name: tag,
        body: notes || `Scout ${version}：首轮主动推荐策略、新用户热门模式、GitHub Packages 发布。`,
        draft: false,
        prerelease: false,
      }),
    })
    release = await created.json()
    if (!created.ok) throw new Error(`create release → ${created.status} ${JSON.stringify(release)}`)
  } else {
    release = await r.json()
  }
}
console.log(`release: ${release.html_url}`)

// 3) 上传 zip 资产（已存在同名则跳过）
const zip = await readFile(zipPath)
const assetName = `dsh-plugin-scout-${version}.zip`
const assets = await (await fetch(`https://api.github.com/repos/${full}/releases/${release.id}/assets`, { headers: H })).json()
if (assets.some((asset) => asset.name === assetName)) {
  console.log(`asset exists: ${assetName}`)
} else {
  const upload = await fetch(
    `https://uploads.github.com/repos/${full}/releases/${release.id}/assets?name=${encodeURIComponent(assetName)}`,
    {
      method: 'POST',
      headers: { ...H, 'content-type': 'application/zip', 'content-length': String(zip.length) },
      body: zip,
    },
  )
  if (!upload.ok) throw new Error(`upload → ${upload.status} ${await upload.text()}`)
  const asset = await upload.json()
  console.log(`uploaded: ${assetName} (${Math.round(zip.length / 1024)} KiB)`)
}

console.log(`\ndone → https://github.com/${full}/releases/tag/${tag}`)
