export interface RenderPick {
  name: string
  repo: string
  description: string
  reason: string
  maturity: number
  variantType: string
  installTarget: string | null
  stars?: number
  /** ISO 时间，用于“更新于 N 天前” */
  lastCommit?: string
  license?: string | null
  archived?: boolean
  /** 宿主模型补充的风险说明，优先展示 */
  risk?: string
  links?: { repo?: string; homepage?: string | null; npm?: string | null }
}

export interface RenderInput {
  picks: RenderPick[]
  /** 卡片前的引导语 */
  preface?: string
  /** 只在一处显示的免责说明 */
  disclaimer?: string
  /** 固定当前时间，测试与快照用 */
  now?: number
  locale?: 'zh' | 'en'
}

const DAY_MS = 86_400_000

function daysSince(iso: string | undefined, now: number): number | null {
  if (!iso) return null
  const parsed = Date.parse(iso)
  if (Number.isNaN(parsed)) return null
  return Math.max(0, Math.floor((now - parsed) / DAY_MS))
}

function maturityBadge(maturity: number): string {
  if (maturity >= 75) return `成熟度：高（${maturity}）`
  if (maturity >= 45) return `成熟度：中（${maturity}）`
  return `成熟度：实验性（${maturity}）`
}

function risksOf(pick: RenderPick): string[] {
  if (pick.risk) return [pick.risk]
  const risks: string[] = []
  if (pick.archived) risks.push('仓库已归档，作者不再维护')
  if (!pick.license || pick.license.trim() === '') risks.push('未声明开源许可证')
  if (pick.maturity < 45) risks.push('成熟度低，接口可能变化')
  return risks
}

function evidenceOf(pick: RenderPick, now: number): string {
  const parts: string[] = []
  if (typeof pick.stars === 'number') parts.push(`⭐ ${pick.stars}`)
  const days = daysSince(pick.lastCommit, now)
  if (days !== null) parts.push(`更新于 ${days} 天前`)
  parts.push(pick.license?.trim() ? pick.license : '未声明许可证')
  return `证据：${parts.join(' · ')}`
}

function actionsOf(pick: RenderPick): string[] {
  const actions: string[] = []
  if (pick.installTarget) actions.push('[安装]')
  const url = pick.links?.repo ?? `https://github.com/${pick.repo}`
  actions.push(`[看详情](${url})`)
  actions.push('[不用了]')
  return actions
}

export function renderCards(input: RenderInput): string {
  const now = input.now ?? Date.now()
  const blocks: string[] = []
  if (input.preface) blocks.push(input.preface.trim())
  input.picks.forEach((pick, index) => {
    const lines = [
      `### ${index + 1}. ${pick.name}`,
      pick.description,
      `为什么适合你：${pick.reason}`,
      `${maturityBadge(pick.maturity)} · ${evidenceOf(pick, now)}`,
    ]
    const risks = risksOf(pick)
    if (risks.length > 0) lines.push(`⚠ 风险：${risks.join('；')}`)
    lines.push(actionsOf(pick).join(' '))
    blocks.push(lines.join('\n'))
  })
  if (input.disclaimer) blocks.push(`> ${input.disclaimer}`)
  return blocks.join('\n\n') + '\n'
}
