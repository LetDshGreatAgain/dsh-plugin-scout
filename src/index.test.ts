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
})
