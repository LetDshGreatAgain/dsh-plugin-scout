# dsh-plugin-scout

把“我该装什么”变成一条可执行的安装决策。

[![release](https://img.shields.io/github/v/release/LetDshGreatAgain/dsh-plugin-scout)](https://github.com/LetDshGreatAgain/dsh-plugin-scout/releases)
[![npm](https://img.shields.io/badge/npm-GitHub%20Packages-2f6fde)](https://github.com/LetDshGreatAgain/dsh-plugin-scout/pkgs/npm/dsh-plugin-scout)
[![license](https://img.shields.io/github/license/LetDshGreatAgain/dsh-plugin-scout)](LICENSE)
[![ci](https://github.com/LetDshGreatAgain/dsh-plugin-scout/actions/workflows/ci.yml/badge.svg)](https://github.com/LetDshGreatAgain/dsh-plugin-scout/actions/workflows/ci.yml)

## 它解决什么

DSH 的插件市场越来越大，但新手面对两个问题：**不知道装哪个**，**不知道装完有没有用**。
scout 做三件事：

1. 用本地插件索引做检索（BM25，零依赖），把用户的一句诉求变成 1–3 个候选；
2. 给出结构化裁决（`install / existing_feature / clarify / decline`）和“为什么适合你”的理由，命中 DSH 自带能力时主动劝退；
3. 用户同意后安装（skill 直接写目录，bundle 交给 `plugin_manager`），再用 `scout_verify` 给出证据。

## 安装

要求 Node **22.15+**：会话日志解析用到 `node:zlib` 的 zstd API，低版本只能跑检索，跑不了画像蒸馏。

四种方式，任选其一：

```bash
# GitHub Packages（npm 协议，发布在 @LetDshGreatAgain scope）
# package 已设为 public，但 GitHub Packages 的 npm registry 一律要求认证（公开包也不例外），
# 需要一个带 read:packages 的 GitHub PAT：
npm config set @letdshgreatagain:registry https://npm.pkg.github.com   # 只需配置一次
npm config set //npm.pkg.github.com/:_authToken <你的 GitHub PAT>       # 只需配置一次
dsh plugin install npm:@letdshgreatagain/dsh-plugin-scout

# 不方便给 token 的用户请走下面的 zip 或 GitHub 源码方式，二者对公开仓库匿名可用

# Release zip（不需要 npm / git，适合国内网络）
# 下载 https://github.com/LetDshGreatAgain/dsh-plugin-scout/releases/latest 里的 dsh-plugin-scout-<版本>.zip
# 在 DSH「插件」页选择从 zip 安装

# GitHub 源码
dsh plugin install git+https://github.com/LetDshGreatAgain/dsh-plugin-scout

# 本地开发
cd dsh-plugin-scout && npm install && npm run build
dsh plugin install file:D:\path\to\dsh-plugin-scout
```

安装后重启 DSH，工具列表里会出现 `scout_plan`、`scout_find`、`scout_sync`、`scout_profile`、`scout_install`、`scout_verify`；新会话的 system prompt 里会多一段 `scout:policy`（首轮推荐策略）。

## 首轮策略与热门模式

- **首轮**：会话第一轮如果用户在描述任务、反复手动做的事或缺能力，先调一次 `scout_plan`，在回复开头用 2–3 行给 1–2 个候选 + 安装命令，再问是否安装。之后轮次不主动调，避免重复消耗上下文。
- **新用户**：画像为空时用 `scout_plan` 空 query 进入热门模式，按 stars 给出 DSH 生态里热度高的 2–3 个候选（会过滤掉名称/描述里完全不提 DSH 的噪声仓库和宿主仓库本身）。
- **常驻成本**：策略段约 150 tokens/会话，不随轮次增长；工具只在你调用时执行。想彻底关掉这段常驻提示，在插件行配置里设 `prompt: false`。
- 注意：`scout` 目前**不会自动读取你的其他会话记忆**；画像来自 `scout_profile learn`（你说「记住我用 Python」时由模型写入）或界面上手动填写。0.3.0 起可以从本机会话日志离线提炼（见「画像素描」），但仍需你手动运行。

## 首次使用

```
scout_sync        # 拉取索引（Pages → npm → Releases 自动回落）
scout_plan "我想让 DSH 能读我的 PDF"
```

索引默认缓存在 `~/.dsh/scout/cache/`，带 ETag；超过 7 天会在结果里带一行刷新提示。

## 工具

| 工具 | 作用 |
| --- | --- |
| `scout_plan` | 主入口：检索 + 加权 + 原生能力提示 + 裁决契约 |
| `scout_find` | 原始 BM25 检索，不做画像加权 |
| `scout_sync` | 刷新索引（三源回落、ETag、原子写） |
| `scout_profile` | 读取/学习/清空本机画像 |
| `scout_install` | skill 直接装；bundle 返回 `plugin_manager` 计划 |
| `scout_verify` | 装完验证，输出 evidence 与 remediation |

## 命令行（CLI）

不想开聊天窗口时，同一个包自带 CLI（bin 指向 `lib/cli.js`）：

```bash
scout search "git hooks" --limit 5      # 原始检索
scout plan "我想让 DSH 能读 PDF"         # 加权推荐 + 画像命中 + 原生能力提示
scout plan                               # 留空 = 热门模式
scout stats                              # 索引条目数、来源、新鲜度、画像摘要
scout doctor                             # 自检：Node、缓存可写、索引新鲜度、画像、TLS 证书
scout verify dsh-git                     # 装完验证（skill 看目录/frontmatter，插件看 node_modules）
scout profile distill --dry-run          # 会话日志蒸馏画像（见下节）
```

- `--json` 输出与工具返回同构，方便脚本消费；`--cache <dir>`、`--limit <n>` 可覆盖默认值。
- 源码模式：`npx tsx src/cli.ts stats`。
- 环境变量：`SCOUT_CACHE_DIR`（索引缓存）、`SCOUT_PROFILE_PATH`（画像）、`DSH_HOME`（DSH 主目录）。
- 退出码：`0` 成功、`1` 没有索引/验证未通过、`2` 用法错误。
- 每个候选只展示每种变体类型的一个装法（优先 npm），一个仓库几十个 dist 变体不会再撑爆输出。

## 网络与证书（企业代理 / 网络加速器）

如果你的网络经过 MITM 代理（例如 FastGithub、公司网关），同步会报 `unable to verify the first certificate`。两种处理：

1. **推荐：信任本机根证书**

   ```powershell
   pwsh -File scripts/extract-ca.ps1   # 生成 ~/.dsh/scout/ca.pem
   ```

   插件会自动发现该文件；也可显式配置：`scout_sync({ caFile: 'C:\\path\\ca.pem' })`。
2. **临时应急**：`scout_sync({ insecureTls: true })`（跳过校验，不推荐长期使用）。

## 主动推荐策略

skill 不是等你问「该装什么」才动。识别到这些意图就主动给建议（回复末尾 2–3 行，不打断主线）：

- 反复手动做同一件事（「每次都要…」「每周都得…」）
- 缺一个能力（「能不能读 PDF」）
- 问怎么自动化 / 有没有更快的办法 / 批量处理

保持静默的情况：一次性问答、纯代码调试、`nativeHints` 已覆盖、本会话推荐过同类且未被采纳、用户说过「别推」。
预算：每条消息最多 1 次 `scout_plan`，每个会话最多 2 次主动推荐；安装前必须用户同意。

这段策略由两处承载：skill 文本（`skills/scout/SKILL.md`）和 `scout:policy` system prompt 段。`prompt: false` 只关掉后者，skill 仍在。

## 隐私

- 画像只存在本机 `~/.dsh/scout/profile.json`，最多 20 条/字段，可随时 `scout_profile({ action: 'clear' })`。
- 不向任何第三方上报请求；索引通过 GitHub Pages / unpkg 拉取，与浏览网页等价。
- 索引过期提示策略可配置：`refreshMode: staleOnly | always | never`。

## 画像素描（0.3 实验）

从本机 DSH 会话日志离线提炼画像词条，写入同一个 `~/.dsh/scout/profile.json`：

```bash
# 先看会采纳什么（不写盘）
node lib/cli.js profile distill --since 30d --dry-run

# 确认后写入
node lib/cli.js profile distill --since 30d

# 查看画像与证据
node lib/cli.js profile show
```

- 只读 `~/.dsh/sessions/<workspace>/<session-id>/session.v4.jsonl.zstd`（追加式 zstd 帧流，逐帧解析），不联网、不调用模型。
- 提取文本：会话标题 + 被插入的**用户**消息（`agent/inbox/spliced` 中 `source.kind === "user"`）；否定句（「不要用 X」）整句跳过。
- 阈值：默认词条出现 **≥2 次且覆盖 ≥2 个会话** 才落盘；`--min-sessions` / `--min-count` 可调。写入时与手工证据合并，同一字段最多 20 条。
- 证据字段：`profile.evidence["字段:词条"] = { count, sessions, lastSeen, origin }`，`show --json` 可看全量；`--dry-run` 不写盘。
- 隐私：`--exclude <workspace 名子串>` 跳过指定项目；日志只在本机读取，落盘只有短语与计数。
- 局限：本地日志是稀疏事件，历史会话里主要能拿到标题与注入消息，所以覆盖不全；完整覆盖留给 0.4 的运行时方案（`ctx.sessionQuery`）。

## 已知局限

- 检索是零依赖 BM25 + 中文双字切词 + 同义词扩展，对自然语言长句的排序不如语义检索；`scout_plan` 只负责给候选与裁决契约，最终取舍交给调用它的模型。
- 索引覆盖 GitHub 上打 `dsh` topic、关键词命中、官方插件市场与内置 skill 的条目，冷门/私有仓库不会出现。
- 上游 `@deepseek-ai/dsh-plugin-market-index` 是 alpha 版本，格式可能变化。

## 仓库结构

```
src/
  catalog/   # 索引类型、缓存/同步、BM25、预排、原生能力匹配
  profile/   # 本机画像存储、证据合并、词表、离线蒸馏
  sessions/  # 会话日志逐帧解析与信号提取
  tools/     # 六个工具 + 裁决契约 + 卡片渲染
  cli.ts     # scout profile distill/show
skills/      # 可选：把 skills/scout 拷到 ~/.dsh/skills/ 可获得完整工作流话术
docs/        # 架构、设计说明与实现计划
lib/         # 编译产物，随源码一起入库：git+https:// 安装时不需要构建步骤
```

`lib/` 入库是有意的：DSH 装插件时不会替你跑 `npm install && npm run build`，
所以提交里必须带一份能直接 `require` 的产物。CI 会比对新构建的 `lib/` 与提交内容，
不一致就失败，避免源码与产物分叉。

## 文档

- [docs/architecture.md](docs/architecture.md)：检索、预排、画像、工具、CLI 的分层与取舍。
- [docs/plans/](docs/plans/)：逐次迭代的实现计划与踩坑记录。
- [CHANGELOG.md](CHANGELOG.md)：版本变更。

## 开发

```bash
npm install
npm run typecheck
npm test
npm run build
```

MIT License
