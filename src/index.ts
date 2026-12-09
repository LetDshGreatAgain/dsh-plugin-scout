import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { isNativeFeature, type NativeFeature } from './catalog/native.js'
import { defaultCacheDir, loadIndex, readMeta } from './catalog/store.js'
import { syncIndex, type IndexSource } from './catalog/sync.js'
import { scoutFind } from './tools/find.js'
import { scoutPlan } from './tools/plan.js'

/** 插件对外暴露的工具 id，顺序即提示词顺序。 */
export const TOOL_IDS = ['scout_plan', 'scout_find', 'scout_sync'] as const
export type ToolId = (typeof TOOL_IDS)[number]

/** 需要宿主提供的能力：工具注册表。 */
export const inject = ['tools'] as const

export interface ScoutConfig {
  /** 索引地址覆盖；留空用内置默认（Pages → npm → Releases） */
  indexUrl?: string
  /** 缓存目录，默认 ~/.dsh/scout/cache */
  cacheDir?: string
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

const VARIANT_TYPES = ['plugin', 'skill', 'mcp', 'preset'] as const

function compactVariant(variant: { type: string; installTarget: string | null }): {
  type: (typeof VARIANT_TYPES)[number]
  installTarget: string | null
} {
  const type = (VARIANT_TYPES as readonly string[]).includes(variant.type) ? variant.type : 'plugin'
  return { type: type as (typeof VARIANT_TYPES)[number], installTarget: variant.installTarget ?? null }
}

const candidateSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    repo: { type: 'string' },
    name: { type: 'string' },
    description: { type: 'string' },
    maturity: { type: 'number' },
    score: { type: 'number' },
    profileHits: { type: 'number' },
    variants: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          type: { type: 'string', enum: VARIANT_TYPES },
          installTarget: { oneOf: [{ type: 'string' }, { type: 'null' }] },
        },
      },
    },
    links: {
      type: 'object',
      additionalProperties: false,
      properties: {
        repo: { type: 'string' },
        homepage: { oneOf: [{ type: 'string' }, { type: 'null' }] },
        npm: { oneOf: [{ type: 'string' }, { type: 'null' }] },
      },
    },
  },
} as const

const scoutPlanTool = defineTool({
  name: 'scout_plan',
  description:
    '把用户的一句诉求变成安装计划：在本地插件索引里检索候选插件/技能，返回 1-12 个候选、匹配理由、安装目标，' +
    '外加“该不该装”的裁决契约（verdict）与 DSH 已有能力的提示。' +
    '当用户问“我该装什么插件/技能”“有没有能帮我做 X 的插件”“这个需求用什么工具”时使用。',
  parameters: {
    query: {
      type: 'string',
      description: '用户的原话诉求或关键词（中文即可）',
    },
    keywords: {
      type: 'array',
      items: { type: 'string' },
      description: '可选的补充关键词（来自画像或上一轮对话）',
    },
    limit: { type: 'number', description: '候选数，默认 12，上限 12' },
  },
  output: {
    schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        ok: { type: 'boolean' },
        query: { type: 'string' },
        total: { type: 'number' },
        candidates: { type: 'array', items: candidateSchema },
        verdictContract: { type: 'string' },
        verdictRules: { type: 'array', items: { type: 'string' } },
        nativeHints: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            properties: { id: { type: 'string' }, title: { type: 'string' }, summary: { type: 'string' } },
          },
        },
        profileSummary: { oneOf: [{ type: 'string' }, { type: 'null' }] },
        staleDays: { oneOf: [{ type: 'number' }, { type: 'null' }] },
        refreshHint: { type: 'string' },
        hint: { type: 'string' },
        guidance: { type: 'string' },
      },
    },
    render: (_args: unknown, value: unknown) => [{ type: 'text' as const, text: renderBundle(value) }],
  },
  execute: async (
    params: { query?: string; keywords?: string[]; limit?: number },
    context: unknown,
  ) => {
    const cacheDir = cacheDirFrom(context)
    const result = await scoutPlan(
      { query: params.query ?? '', keywords: params.keywords, limit: params.limit },
      {
        loadIndex: () => loadIndex(cacheDir),
        loadMeta: () => readMeta(cacheDir),
        loadNative: () => loadNative(cacheDir),
        profile: () => null,
      },
    )
    return result.ok
      ? {
          ok: true as const,
          query: result.query,
          total: result.total,
          candidates: result.candidates.map((candidate) => ({
            ...candidate,
            variants: candidate.variants.map(compactVariant),
          })),
          verdictContract: result.verdictContract,
          verdictRules: [...result.verdictRules],
          nativeHints: result.nativeHints.map((native) => ({
            id: native.id,
            title: native.title,
            summary: native.summary,
          })),
          profileSummary: result.profileSummary,
          staleDays: result.staleDays,
          ...(result.refreshHint ? { refreshHint: result.refreshHint } : {}),
          ...(result.hint ? { hint: result.hint } : {}),
        }
      : { ok: false as const, guidance: result.guidance };
  },
})

const scoutFindTool = defineTool({
  name: 'scout_find',
  description:
    '在本地插件索引里做原始关键词检索（BM25），返回命中列表与匹配分，不做画像加权。' +
    '需要更细的关键词试探、或想看原始证据时用；要“该装什么”的结论请用 scout_plan。',
  parameters: {
    query: { type: 'string', description: '检索词（中文即可）' },
    keywords: { type: 'array', items: { type: 'string' }, description: '可选补充关键词' },
    limit: { type: 'number', description: '返回条数，默认 10，上限 20' },
  },
  output: {
    schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        ok: { type: 'boolean' },
        query: { type: 'string' },
        total: { type: 'number' },
        hits: { type: 'array', items: candidateSchema },
        hint: { type: 'string' },
        guidance: { type: 'string' },
      },
    },
    render: (_args: unknown, value: unknown) => [{ type: 'text' as const, text: renderBundle(value) }],
  },
  execute: async (
    params: { query?: string; keywords?: string[]; limit?: number },
    context: unknown,
  ) => {
    const cacheDir = cacheDirFrom(context)
    const result = await scoutFind(
      { query: params.query ?? '', keywords: params.keywords, limit: params.limit },
      { loadIndex: () => loadIndex(cacheDir) },
    )
    return result.ok
      ? {
          ok: true as const,
          query: result.query,
          total: result.total,
          hits: result.hits.map((hit) => ({ ...hit, variants: hit.variants.map(compactVariant) })),
          ...(result.hint ? { hint: result.hint } : {}),
        }
      : { ok: false as const, guidance: result.guidance };
  },
})

const scoutSyncTool = defineTool({
  name: 'scout_sync',
  description:
    '拉取/刷新本地插件索引（Pages → npm → Releases 自动回落，带 ETag 缓存）。首次使用或看到“索引过期”提示时先调用它。',
  parameters: {
    source: { type: 'string', enum: ['pages', 'npm', 'releases'], description: '首选源，默认 pages' },
  },
  output: {
    schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        ok: { type: 'boolean' },
        source: { type: 'string' },
        notModified: { type: 'boolean' },
        staleDays: { oneOf: [{ type: 'number' }, { type: 'null' }] },
        error: { type: 'string' },
      },
    },
    render: (_args: unknown, value: unknown) => [{ type: 'text' as const, text: renderBundle(value) }],
  },
  execute: async (params: { source?: IndexSource }, context?: unknown) => {
    const cacheDir = cacheDirFrom(context);
    const result = await syncIndex({ cacheDir, source: params.source });
    return {
      ok: result.ok,
      source: result.source,
      notModified: result.notModified,
      staleDays: result.staleDays,
      ...(result.error ? { error: result.error } : {}),
    };
  },
})

function cacheDirFrom(context: unknown): string {
  const config = (context as { config?: ScoutConfig } | undefined)?.config;
  return config?.cacheDir ?? defaultCacheDir();
}

async function loadNative(cacheDir: string): Promise<NativeFeature[]> {
  try {
    const raw = await readFile(join(cacheDir, 'native.json'), 'utf8');
    const parsed = JSON.parse(raw) as { features?: unknown };
    return Array.isArray(parsed.features) ? parsed.features.filter(isNativeFeature) : [];
  } catch {
    return [];
  }
}

function renderBundle(value: unknown): string {
  const payload = value as {
    ok?: boolean;
    guidance?: string;
    candidates?: Array<{ name?: string; repo?: string; description?: string; maturity?: number }>;
    hits?: Array<{ name?: string; repo?: string; score?: number }>;
    nativeHints?: Array<{ title?: string }>;
    refreshHint?: string;
    hint?: string;
    source?: string;
    error?: string;
    notModified?: boolean;
  };
  if (payload.ok === false && payload.guidance) return payload.guidance;
  if (payload.error) return `同步失败：${payload.error}`;
  if (payload.source && payload.ok && !payload.candidates && !payload.hits) {
    return payload.notModified ? `索引已是最新（源：${payload.source}）` : `索引已更新（源：${payload.source}）`;
  }
  const items = (payload.candidates ?? payload.hits ?? []) as Array<{
    name?: string
    repo?: string
    description?: string
  }>
  const lines = items.slice(0, 5).map((item) => `- ${item.name ?? item.repo}：${item.description ?? ''}`)
  if (payload.nativeHints?.length) lines.push(`DSH 自带能力：${payload.nativeHints.map((n) => n.title).join('、')}`);
  if (payload.refreshHint) lines.push(payload.refreshHint);
  if (payload.hint) lines.push(payload.hint);
  return lines.join('\n') || '（无结果）';
}

export function apply(ctx: PluginContext, _config: ScoutConfig = {}): void {
  ctx.inject(['tools'], (sctx) => {
    sctx.effect(() => sctx.tools.register(scoutPlanTool));
    sctx.effect(() => sctx.tools.register(scoutFindTool));
    sctx.effect(() => sctx.tools.register(scoutSyncTool));
  });
}
