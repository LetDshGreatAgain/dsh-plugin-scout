import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { renderCards } from '../lib/tools/render.js'
import { scoutPlan } from '../lib/tools/plan.js'
import { scoutInstall } from '../lib/tools/install.js'
import { scoutVerify } from '../lib/tools/verify.js'

const SKILL_BODY = '---\nname: dsh-memory\ndescription: 长期记忆\n---\n正文\n'

function entry(repo, name, description, variantType, installTarget, maturity) {
  return {
    repo,
    name,
    description,
    keywords: [name],
    stars: 120,
    lastCommit: '2026-12-01T00:00:00Z',
    license: 'MIT',
    archived: false,
    maturity,
    variants: [
      {
        type: variantType,
        installTarget,
        registry: installTarget ? 'npm' : null,
        source: { repo, ref: 'main', path: variantType === 'skill' ? 'SKILL.md' : '.' },
      },
    ],
    links: { repo: `https://github.com/${repo}` },
  }
}

const entries = [
  entry('demo/dsh-memory', 'dsh-memory', '给 agent 加长期记忆', 'skill', null, 80),
  entry('demo/dsh-pdf', 'dsh-pdf', '读取 PDF 并抽取文本', 'plugin', 'npm:dsh-pdf', 70),
  entry('demo/dsh-web', 'dsh-web', '网页抓取与正文提取', 'plugin', 'npm:dsh-web', 65),
  entry('demo/dsh-todo', 'dsh-todo', '任务清单管理', 'plugin', 'npm:dsh-todo', 60),
  entry('demo/dsh-git', 'dsh-git', 'git 工作流助手', 'plugin', 'npm:dsh-git', 55),
  entry('demo/dsh-sql', 'dsh-sql', '数据库查询与解释', 'plugin', 'npm:dsh-sql', 50),
  entry('demo/dsh-chart', 'dsh-chart', '生成图表与看板', 'plugin', 'npm:dsh-chart', 45),
  entry('demo/dsh-voice', 'dsh-voice', '语音输入转写', 'plugin', 'npm:dsh-voice', 40),
  entry('demo/dsh-mail', 'dsh-mail', '邮件草拟与收件箱摘要', 'plugin', 'npm:dsh-mail', 35),
  entry('demo/dsh-calendar', 'dsh-calendar', '日程与提醒', 'mcp', 'git+https://github.com/demo/dsh-calendar', 30),
]

const results = []
function pass(label) {
  results.push(label)
  console.log(`PASS ${label}`)
}

async function main() {
  const home = await mkdtemp(join(tmpdir(), 'scout-smoke-home-'))
  try {
    // 1. plan
    const plan = await scoutPlan(
      { query: 'PDF 抽取文本' },
      {
        loadIndex: async () => ({ entries }),
        loadMeta: async () => ({
          url: 'fixture',
          source: 'pages',
          etag: null,
          fetchedAt: Date.now(),
          generatedAt: new Date().toISOString(),
          entries: entries.length,
        }),
        loadNative: async () => [],
      },
    )
    if (!plan.ok || plan.candidates.length === 0) throw new Error('plan returned no candidates')
    pass(`scout_plan 命中 ${plan.candidates.length} 个候选`)

    // 2. render
    const cards = renderCards({
      picks: plan.candidates.map((candidate) => ({
        name: candidate.name,
        repo: candidate.repo,
        description: candidate.description,
        reason: '命中你的描述',
        maturity: candidate.maturity,
        variantType: candidate.variants[0]?.type ?? 'plugin',
        installTarget: candidate.variants[0]?.installTarget ?? null,
        stars: 120,
        lastCommit: '2026-12-01T00:00:00Z',
        license: 'MIT',
        links: candidate.links,
      })),
      now: Date.parse('2026-12-09T00:00:00Z'),
    })
    if (!cards.includes('[安装]')) throw new Error('cards missing install action')
    pass('renderCards 产出含 [安装] 的卡片')

    // 3. install skill
    const fetchImpl = async () => new Response(SKILL_BODY, { status: 200 })
    const install = await scoutInstall(
      { name: 'dsh-memory' },
      { loadEntry: async (name) => entries.find((item) => item.name === name) ?? null, dshHome: home, fetchImpl },
    )
    if (!install.installed) throw new Error(`install failed: ${install.reason ?? ''}`)
    pass(`scout_install 写入 ${install.path}`)

    // 4. verify
    const verify = await scoutVerify(
      { name: 'dsh-memory' },
      { loadEntry: async (name) => entries.find((item) => item.name === name) ?? null, dshHome: home, listPlugins: () => [] },
    )
    if (!verify.ok) throw new Error(`verify failed: ${verify.remediation ?? ''}`)
    pass('scout_verify 通过（目录 + frontmatter）')

    console.log(`\nSMOKE OK (${results.length}/4)`)
  } finally {
    await rm(home, { recursive: true, force: true })
  }
}

main().catch((error) => {
  console.error(`SMOKE FAILED: ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
})
