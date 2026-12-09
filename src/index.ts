import { defineTool } from '@deepseek-ai/dsh-tools'

/** 插件对外暴露的工具 id，顺序即提示词顺序。 */
export const TOOL_IDS = ['scout_plan'] as const
export type ToolId = (typeof TOOL_IDS)[number]

/** 需要宿主提供的能力：工具注册表。 */
export const inject = ['tools'] as const

export interface ScoutConfig {
  /** 索引地址覆盖；留空用内置默认（Pages → npm → Releases） */
  indexUrl?: string
  /** 卡片语言 */
  locale?: 'zh' | 'en'
}

interface ToolRegistry {
  register(tool: unknown): () => void
}

interface ScopedContext {
  tools: ToolRegistry
  effect(fn: () => void | (() => void)): void
}

export interface PluginContext {
  inject(services: readonly string[], fn: (sctx: ScopedContext) => void): void
  logger?: { warn?: (message: string) => void }
}

const scoutPlan = defineTool({
  name: 'scout_plan',
  description:
    '把用户的一句诉求变成安装计划：在本地插件索引里检索候选插件/技能，给出 1-3 个候选、匹配理由与安装步骤。' +
    '当用户问“我该装什么插件/技能”“有没有能帮我做 X 的插件”“这个需求用什么工具”时使用。',
  parameters: {
    query: {
      type: 'string',
      description: '用户的原话诉求或关键词（中文即可）',
    },
  },
  output: {
    schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        ok: { type: 'boolean' },
        candidates: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              repo: { type: 'string' },
              name: { type: 'string' },
              type: { type: 'string' },
              reason: { type: 'string' },
              installCommand: { type: 'string' },
            },
          },
        },
      },
    },
    render: (args: unknown, value: unknown) => [
      { type: 'text' as const, text: JSON.stringify({ args, value }) },
    ],
  },
  execute: async () => ({ ok: true, candidates: [] }),
})

export function apply(ctx: PluginContext, _config: ScoutConfig = {}): void {
  ctx.inject(['tools'], (sctx) => {
    sctx.effect(() => sctx.tools.register(scoutPlan))
  })
}
