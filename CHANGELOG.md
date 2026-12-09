# 更新日志

版本号与 `package.json` 的 `version` 一致，对应 git tag `vX.Y.Z`。
0.3.x 之前没有单独维护本文件，以下按 tag 与提交记录回溯整理。

## [0.3.6] - 2026-12-09

### 修复

- `scout_plan` / `scout_find` 的候选结果带上了索引里的 `stars`，但工具输出 schema 没声明该字段，`additionalProperties: false` 下会直接报 `value.candidates[0].stars is not a declared property`；已在 schema 里补上 `stars`，并加单测锁住“候选字段集合 = schema 声明集合”。

## [0.3.5] - 2026-12-09

### 变更

- GitHub 账号由 dacqedqwdwsa 更名为 LetDshGreatAgain，仓库地址、徽章、CHANGELOG 比对链接、package.json 的 
epository 字段、LICENSE 版权人与 MCP/安装文档一并更新；旧地址已 404。
- npm 包名由 @dacqedqwdwsa/dsh-plugin-scout 改为 @letdshgreatagain/dsh-plugin-scout，.npmrc 的 scope registry 与 cordis.patch.yml 同步。
- **默认索引地址随账号迁移**：dacqedqwdwsa.github.io/dsh-plugin-index/index.json 已失效，改为 letdshgreatagain.github.io/dsh-plugin-index/index.json；scout_sync 的 pages / npm / releases 三级回落全部指向新域名。

## [0.3.4] - 2026-12-09

### 修复

- Node 版本要求由 `>=20` 修正为 `>=22.15`：会话日志解析用到的 `node:zlib` zstd API 在 22.15 才落地，之前写在 `engines` 里是错的，Node 20 下画像蒸馏与相关测试会直接抛 `zstdCompressSync is not a function`。
- `scout doctor` 的 node 检查同步改为按 `major.minor` 判断，并在不满足时给出准确的升级建议。

### 构建

- CI 矩阵改为 Node 22 / 24，与运行时要求对齐。

## [0.3.3] - 2026-12-09

### 新增

- `scout doctor`（CLI）与 `scout_doctor`（工具）：一次性自检 Node 版本、索引缓存目录可写、索引新鲜度、画像文件完整性、TLS 根证书可用性，并给出可执行的修复建议。

## [0.3.2] - 2026-12-09

### 改进

- 查询扩展增加中文口语同义词表：「看 pdf」「读文档」「自动发消息」这类说法会映射到索引里的正式术语。
- 英文词干做复数归并（plugin/plugins、skill/skills、hook/hooks），避免因为单复数丢掉命中。

## [0.3.1] - 2026-12-09

### 新增

- CLI 四个命令：`search` / `plan` / `stats` / `verify`，输出与工具返回同构，`--json` 可直接被脚本消费。
- MIT LICENSE。

### 改进

- 画像词条改为精确匹配，避免「Python」命中「Pythonista」之类的误扩。
- 同一仓库只展示每种变体类型的一个装法（优先 npm），几十个 dist 变体不再撑爆输出。

## [0.3.0] - 2026-12-09

### 新增

- 离线画像素描：逐帧解析 `~/.dsh/sessions/**/session.v4.jsonl.zstd`，只取会话标题与被注入的用户消息；默认词条需出现 ≥2 次并跨 ≥2 个会话才落盘。
- `--dry-run` / `--exclude` / `--min-count` / `--min-sessions` 参数与 `profile show --json` 的证据视图。

### 文档

- 补充画像蒸馏用法、skill 工作流步骤与架构说明。

## [0.2.0] - 2026-12-09

### 新增

- 首轮主动推荐策略（`scout:policy` system prompt 段），约 150 tokens/会话，可用 `prompt: false` 关闭。
- 新用户热门模式：`scout_plan` 空 query 时按热度给出候选，并过滤与 DSH 无关的噪声仓库。
- 内置 DSH 原生能力提示（`nativeHints`），探测失败时回落到缓存。
- MITM 代理下的 TLS 选项：`caFile` 与 `insecureTls`，配套 `scripts/extract-ca.ps1`。
- 校准 CJK 场景下的排序权重。

### 构建

- 编译产物 `lib/` 随源码入库，使 `git+https://` 安装无需构建步骤。

## [0.1.0] - 2026-12-09

### 新增

- 插件骨架（Cordis 入口）与本地插件索引同步：GitHub Pages → npm → Releases 三源回落、ETag 缓存、原子写。
- 零依赖 BM25 检索与中文双字切词。
- 成熟度 + 本机画像加权预排。
- 六个工具：`scout_plan` / `scout_find` / `scout_sync` / `scout_profile` / `scout_install` / `scout_verify`。
- 裁决契约（`install` / `existing_feature` / `clarify` / `decline`）与确定性 Markdown 卡片。
- 本机画像存储，含文件损坏时的恢复。
- 端到端冒烟测试，以及 `skills/scout` 工作流话术。

[0.3.5]: https://github.com/LetDshGreatAgain/dsh-plugin-scout/compare/v0.3.4...v0.3.5
[0.3.4]: https://github.com/LetDshGreatAgain/dsh-plugin-scout/compare/v0.3.3...v0.3.4
[0.3.3]: https://github.com/LetDshGreatAgain/dsh-plugin-scout/compare/v0.3.2...v0.3.3
[0.3.2]: https://github.com/LetDshGreatAgain/dsh-plugin-scout/compare/v0.3.1...v0.3.2
[0.3.1]: https://github.com/LetDshGreatAgain/dsh-plugin-scout/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/LetDshGreatAgain/dsh-plugin-scout/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/LetDshGreatAgain/dsh-plugin-scout/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/LetDshGreatAgain/dsh-plugin-scout/releases/tag/v0.1.0
