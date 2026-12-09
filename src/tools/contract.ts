/**
 * 宿主模型的裁决契约。skill 里原样引用，保证 agent 每次产出同样的结构。
 * 插件本身不调用模型，只负责给出候选与证据。
 */
export const VERDICT_VALUES = ['install', 'existing_feature', 'clarify', 'decline', 'nothing'] as const
export type Verdict = (typeof VERDICT_VALUES)[number]

export const VERDICT_CONTRACT = `{
  "verdict": "install | existing_feature | clarify | decline | nothing",
  "picks": [
    {
      "repo": "owner/name",
      "variantType": "plugin | skill | mcp | preset",
      "reason": "一句话，说清为什么适合这个用户（引用他的原话）",
      "installTarget": "npm:xxx | git+https://github.com/... | null"
    }
  ],
  "native": [{ "id": "native feature id", "why": "已有能力为什么够用" }],
  "question": "verdict=clarify 时唯一的一个问题，否则省略",
  "next": "render | ask | none"
}`

export const VERDICT_RULES = [
  '最多 3 个 picks，按推荐强度排序；宁可少而准。',
  '每次只问一个问题；用户没说清时才用 clarify。',
  'native 命中且够用时必须回 existing_feature，并说明怎么直接用现成工具。',
  'decline：诉求不适合用插件解决（或索引里确实没有），直接说不必要装，并给替代做法。',
] as const
