import { describe, expect, it } from 'vitest'
import { renderCards, type RenderPick } from './render.js'

const NOW = Date.parse('2026-12-09T00:00:00Z')
const isoDaysAgo = (days: number): string => new Date(NOW - days * 86_400_000).toISOString()

function pick(overrides: Partial<RenderPick> = {}): RenderPick {
  return {
    name: 'dsh-memory',
    repo: 'radicalviva/dsh-memory',
    description: '给 agent 加长期记忆的插件',
    reason: '你说过经常记不住上周的决定',
    maturity: 80,
    variantType: 'plugin',
    installTarget: 'npm:dsh-memory',
    stars: 512,
    lastCommit: isoDaysAgo(30),
    license: 'MIT',
    ...overrides,
  }
}

describe('renderCards', () => {
  it('renders title, maturity badge, evidence, and actions deterministically', () => {
    const text = renderCards({ picks: [pick()], now: NOW })
    expect(text).toMatchInlineSnapshot(`
      "### 1. dsh-memory
      给 agent 加长期记忆的插件
      为什么适合你：你说过经常记不住上周的决定
      成熟度：高（80） · 证据：⭐ 512 · 更新于 30 天前 · MIT
      [安装] [看详情](https://github.com/radicalviva/dsh-memory) [不用了]
      "
    `)
  })

  it('omits the install action when there is no install target', () => {
    const text = renderCards({ picks: [pick({ installTarget: null, variantType: 'skill' })], now: NOW })
    expect(text).not.toContain('[安装]')
    expect(text).toContain('[看详情]')
  })

  it('adds install only for cards that have a target', () => {
    const text = renderCards({ picks: [pick(), pick({ name: 'no-install', installTarget: null })], now: NOW })
    const installLines = text.split('\n').filter((line) => line.includes('[安装]'))
    expect(installLines).toHaveLength(1)
  })

  it('lists risks on their own line', () => {
    const text = renderCards({
      picks: [pick({ risk: undefined, archived: true, license: null, maturity: 20 })],
      now: NOW,
    })
    expect(text).toContain('⚠ 风险：仓库已归档，作者不再维护；未声明开源许可证；成熟度低，接口可能变化')
  })

  it('omits the actions row when there are no picks but keeps the disclaimer', () => {
    const text = renderCards({ picks: [], disclaimer: '画像只在本机', now: NOW })
    expect(text).toContain('> 画像只在本机')
    expect(text).not.toContain('[安装]')
  })
})
