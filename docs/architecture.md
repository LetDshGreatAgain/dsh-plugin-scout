# 架构

```
                    ┌────────────────────────────┐
  GitHub Pages ────►│  index.json (M1 产出)       │
  unpkg ───────────►│  + native.json              │
  Releases ────────►└────────────┬───────────────┘
                                 │ scout_sync（ETag、5s 超时、1 次重试）
                                 ▼
                     ~/.dsh/scout/cache/index.json
                       meta.json / entries/*.json
                                 │
  用户原话 ──► scout_plan ──► 检索(bm25) ──► 预排(成熟度×画像) ──► 候选 ≤12
                                 │
                                 ├─► nativeHints（与 DSH 自带工具匹配）
                                 ├─► profileSummary（本机画像加权/过滤）
                                 └─► verdictContract（宿主模型裁决格式）
                                 │
                       宿主按 SKILL.md 渲染卡片
                                 │
   用户同意 ──► scout_install ──┬─ skill：fetch raw → 临时目录 → rename
                                 └─ bundle/mcp/preset：返回 plugin_manager 计划
                                 │
                                scout_verify（目录/ frontmatter / node_modules 证据）
```

## 模块

| 模块 | 职责 | 关键决策 |
| --- | --- | --- |
| `catalog/types.ts` | 索引最小镜像 | 不依赖 `@dsh-scout/index` 包，避免循环 |
| `catalog/store.ts` | 缓存读写 | 临时文件 + rename 原子写；损坏文件改 `.bak` 不删除 |
| `catalog/sync.ts` | 三源同步 | Pages → npm → Releases 回落；304 只刷 meta；全失败保留旧缓存 |
| `catalog/bm25.ts` | 检索 | 零依赖；拉丁按词 + 复数还原、CJK 逐字+双字；查询侧同义词表（记忆→memory）；k1=1.2 b=0.75 |
| `catalog/prerank.ts` | 预排 | `bm25 × (0.5+maturity/100) × (1+0.15×画像命中)`，同分按 repo 稳定排序 |
| `catalog/native.ts` | 原生能力匹配 | 与检索同分词，命中数排序 |
| `profile/store.ts` | 画像 | 只存短语；每字段 20 条淘汰最旧；`disabled` 时摘要为 null；`evidence` 旧文件可缺省 |
| `sessions/frames.ts` | 会话日志解析 | 追加式 zstd 帧流；坏帧/坏文件只跳过，不中断 |
| `sessions/scan.ts` | 会话信号 | 只取标题、用户注入消息、cwd、轮次；`version !== 4` 跳过 |
| `profile/lexicon.ts` | 词表 | ASCII 词边界匹配；否定句整句丢弃，宁缺毋滥 |
| `profile/evidence.ts` | 证据合并 | `{count, sessions, lastSeen, origin}`；0.4 运行时方案复用同一函数 |
| `profile/distill.ts` | 离线蒸馏 | 重新扫描是全量值（幂等）；默认 ≥2 次且 ≥2 会话才写；`--dry-run` 不落盘 |
| `cli.ts` | 命令行 | `search` / `plan` / `stats` / `doctor` / `verify` / `profile distill|show`；`runCli` 可注入 io 与路径，便于测试与脚本化 |
| `tools/plan.ts` | 主工具 | 依赖注入，纯函数可测；索引缺失返回 guidance 不抛错；`pickVariants` 每种类型只留一个装法（优先 npm） |
| `tools/render.ts` | 卡片 | 固定模板、确定性输出（`now` 可注入），风险单独一行 |
| `tools/install.ts` | 安装 | skill 直接写；bundle 只出计划，绝不自己调包管理 |
| `tools/verify.ts` | 验证 | 只读证据（目录、frontmatter、node_modules），不猜 |
| `tools/contract.ts` | 裁决契约 | 字符串常量，skill 原文引用 |
| `doctor.ts` | 自检 | 只读检查 + 可写探针；失败项带 `fix` 字段，CLI 渲染成 `→` 提示 |

## 为什么不这样

- **不做语义向量检索**：索引目标是“可解释的选型”，BM25 + 成熟度足够；语义模型会让理由变成黑箱。
- **不自动装、不自动重启**：安装是不可逆副作用，必须宿主/用户显式执行。
- **不把画像写进仓库或云端**：画像属于用户本机，`~/.dsh/scout/` 之外不出现。
- **不做分片增量同步**：100 条量级整包 100KB 内，分片带来的复杂度大于收益；`meta.json` 的 ETag 已让重复拉取接近零成本。
- **不自动读会话日志**：画像素描必须由用户显式跑 `profile distill`，且先 `--dry-run` 可审；插件在对话中途绝不擅自扫描历史。
