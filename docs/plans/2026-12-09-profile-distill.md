# Scout 0.3.0 — 画像素描（方案 A）

目标：从本机 DSH 会话日志离线蒸馏画像词条，写入 `~/.dsh/scout/profile.json`，为 0.4 的运行时版本（方案 B，`ctx.sessionQuery`）共用同一份数据结构与合并逻辑。

## 数据契约

```ts
interface Evidence {
  count: number       // 出现次数
  sessions: number    // 覆盖会话数
  lastSeen: string    // ISO 时间
  origin: 'manual' | 'distill'
}
type ProfileEvidence = Record<string, Evidence>  // key: `${field}:${term}`，field ∈ stacks|languages|tasks|avoid
```

`Profile` 新增可选 `evidence`；旧文件无此字段照常工作。阈值默认 `count >= 2 && sessions >= 2`（`--min-sessions` 可调），通过了才合并进对应数组（复用 store 的去重与 20 条上限）。

## 会话日志

- 位置：`~/.dsh/sessions/<workspace>/<session-id>/session.v4.jsonl.zstd`
- 格式：追加式 zstd 帧流，一帧一个 JSON 事件；帧以 magic `28 b5 2f fd` 分隔；`zlib.zstdDecompressSync` 逐帧解压
- 只读三类信号：`session/title`（标题）、`agent/inbox/spliced` 中 `source.kind === "user"` 的 text、`session` 头部（cwd / createdAt）、`turn/end` 计数
- 版本探测：头部 `version !== 4` 跳过；任何单帧/单文件失败只跳过，不中断

## 命令

```
scout profile distill [--since 30d] [--min-sessions 2] [--dry-run] [--json] [--exclude <substr>] [--sessions-root <dir>]
scout profile show
```

安全：默认写盘，但输出逐条证据与「新增/跳过」；隐私开关 `--exclude` 按 workspace 名排除；`SCOUT_PROFILE`/`--profile` 可指定画像路径便于测试。

## 任务

1. 扩展 store：`Profile.evidence?` 读写保留
2. `src/sessions/frames.ts`：切帧 + 解压 + 解析（纯函数，fixture 可测）
3. `src/sessions/scan.ts`：遍历会话目录 + since/exclude 过滤 + 信号聚合
4. `src/profile/lexicon.ts`：词表 + 否定句式
5. `src/profile/evidence.ts`：`mergeEvidence()` 纯函数（A/B 共用）
6. `src/profile/distill.ts`：信号 → 词条 → 阈值 → 合并，返回命中与 diff
7. `src/cli.ts`：两个子命令
8. 测试：frames / scan / distill / store 证据保留
9. 文档 + 版本 0.3.0 + 提交推送
