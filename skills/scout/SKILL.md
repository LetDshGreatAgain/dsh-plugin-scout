---
name: scout
description: 当用户问“我该装什么插件/技能”“有没有能帮我做 X 的插件”“这个需求怎么在 DSH 里实现”，或者描述一个诉求但不知道有没有现成工具时，用 scout 工具链给出选型建议（最多 3 个候选）、说明为什么适合、并在用户同意后安装与验证。命中 DSH 自带能力时劝退，不为装而装。
---

# scout：DSH 选型顾问

## 什么时候用

- 用户描述需求，但不确定 DSH 有没有对应能力（“我想让它能记住上次的决定”“怎么让它读我的 PDF”）。
- 用户明确问“装什么插件/技能”“那个 X 插件怎么样”。
- 用户抱怨现有插件不够用，想找替代。

## 什么时候不用

- 用户已经指定了插件名，只是让你装 → 直接 `scout_install`。
- 纯代码/配置问题，不需要选型。
- 追问需求细节本身不需要工具 —— 先问清再检索。

## 工作流

1. **检索**：`scout_plan({ query: 用户原话 })`。需要更原始的关键词试探时用 `scout_find`。
2. **裁决**：按下面的 `VERDICT_CONTRACT` 产出结构化结论，再按卡片模板给用户看。
   - 索引命中 → `install`，给 1–3 个 picks。
   - `nativeHints` 命中且够用 → `existing_feature`，先教用户用现成工具。
   - 什么都不命中 → `clarify`（只问一个问题）或 `decline`（说清为什么不必要装）。
3. **渲染**：候选卡片用固定模板（标题 / 描述 / 为什么适合你 / 证据 / 风险 / 动作行）。`[安装]` 只出现在有 `installTarget` 的卡片上。
4. **安装**（必须用户先同意）：`scout_install({ name })`。
   - 返回 `installed: true` → 继续验证。
   - 返回 `action: "delegate"` → 把 `plan.args` 原样交给 `plugin_manager` 的 `install_bundle`，由宿主执行并重启。
   - 返回 `reason: "conflict"` → 告诉用户目录已存在，问是否删除重装。
5. **验证**：`scout_verify({ name })`，把 `evidence` 与 `remediation` 如实转述。

## 裁决契约

```json
{
  "verdict": "install | existing_feature | clarify | decline | nothing",
  "picks": [
    {
      "repo": "owner/name",
      "variantType": "plugin | skill | mcp | preset",
      "reason": "一句话，引用用户原话说明为什么适合",
      "installTarget": "npm:xxx | git+https://github.com/... | null"
    }
  ],
  "native": [{ "id": "native feature id", "why": "已有能力为什么够用" }],
  "question": "verdict=clarify 时唯一的一个问题，否则省略",
  "next": "render | ask | none"
}
```

## 硬规则

1. 最多 3 个 picks，按推荐强度排序；宁缺毋滥。
2. 每次只问一个问题；不要连续追问。
3. 用户没点头之前不调用 `scout_install`。
4. 命中原生能力时不要推荐第三方插件。
5. 不虚构索引之外的仓库；零命中就直说，并给出替代思路。
6. 返回 `refreshHint` 时，把 `[现在更新] [先用缓存]` 原样交给用户选择，不要自己决定。
7. 索引过期 + 用户要最新的：先 `scout_sync`，再重跑 `scout_plan`。

## 卡片模板

```markdown
### 1. <name>
<一句话描述>
为什么适合你：<reason，引用用户原话>
成熟度：高/中/实验性（N） · 证据：⭐ N · 更新于 N 天前 · MIT
⚠ 风险：<无 license / archived / 实验性，没有就不写>
[安装] [看详情](url) [不用了]
```
