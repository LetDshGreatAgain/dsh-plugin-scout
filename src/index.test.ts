import { describe, it, expect } from 'vitest'
import * as mod from './index.js'

describe('plugin entry', () => {
  it('exports apply as a function', () => {
    expect(typeof (mod as { apply?: unknown }).apply).toBe('function')
  })

  it('declares scout_plan among TOOL_IDS', () => {
    expect(mod.TOOL_IDS).toContain('scout_plan')
  })

  it('declares the tools service as an injection', () => {
    expect(mod.inject).toContain('tools')
  })

  it('registers the first-turn policy prompt section unless prompt is disabled', () => {    const sections: Array<{ name: string; text: string }> = []
    const makeCtx = () => ({
      inject: (services: readonly string[], fn: (sctx: unknown) => void) => {
        if (!services.includes('systemPrompt')) return
        fn({
          systemPrompt: {
            section: (options: { name: string; text: string }) => {
              sections.push(options);
              return () => {};
            },
          },
          effect: (run: () => void) => run(),
        });
      },
    })
    mod.apply(makeCtx() as never)
    expect(sections[0]?.name).toBe('scout:policy')
    expect(sections[0]?.text).toContain('会话第一轮')
    sections.length = 0
    mod.apply(makeCtx() as never, { prompt: false })
    expect(sections).toHaveLength(0)
  })

  it('declares stars on candidate objects so rich index entries pass validation', () => {
    expect(mod.candidateSchema.additionalProperties).toBe(false)
    expect(mod.candidateSchema.properties).toHaveProperty('stars')
  })
})
