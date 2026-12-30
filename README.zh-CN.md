<div align="center">

<img src="assets/logo.png" width="84" alt="claude-hud logo">

# claude-hud

**Claude Code 状态栏的实时终端 HUD，附带安装技能与只读 MCP 状态工具。**<br>
模型与思考强度、Git、费用、吞吐、TTFT、缓存命中率、上下文、5h/7d 配额与消耗节奏，以及会话中正在运行的工具、技能、MCP 服务、子代理与待办。零凭据、零网络、零运行时依赖。

[![CI](https://github.com/ifelseboyxx/claude-hud/actions/workflows/ci.yml/badge.svg)](https://github.com/ifelseboyxx/claude-hud/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Platform: macOS · Linux · Windows](https://img.shields.io/badge/platform-macOS%20%C2%B7%20Linux%20%C2%B7%20Windows-lightgrey.svg)
![Node ^22.20 || >=24](https://img.shields.io/badge/node-%5E22.20%20%7C%7C%20%3E%3D24-brightgreen.svg)
![Zero Runtime Deps](https://img.shields.io/badge/runtime%20deps-0-D97757)

[安装](#安装) · [显示内容](#显示内容) · [配置](#预览与配置) · [MCP 工具](#mcp-工具hud_status) · [卸载](#卸载) · [English](README.md)

<img src="assets/preview.svg" width="100%" alt="claude-hud 在 full 与 compact 预设下的状态栏渲染：模型、Git、费用、吞吐、上下文条、配额、工具、技能、MCP 服务、子代理与待办">

<img src="assets/dispatched-agents.png" width="100%" alt="claude-hud 在真实 Claude Code 会话中的效果：身份行、用量行、活动行，以及从本项目派出的 Gemini、Codex 外派 Agent 行">

</div>

## 为什么

Claude Code 跑一轮任务时，你想知道上下文还剩多少、5h 与 7d 配额还剩多少、照当前速度会不会在重置前耗尽、会话花了多少钱，以及哪些工具、MCP 服务和子代理正在运行，而不必离开提示符或翻 transcript。

`claude-hud` 在每次状态栏刷新时把这些信息渲染在提示符下方，按终端宽度排布；Claude Code 没有上报的指标会如实降级隐藏。

## 显示内容

`full` 预设（默认）：

```text
[Opus 5.5 ✦ xhigh] │ claude-hud git:(main ↑1) 6f +503 -149 │ ◷ 47m │ Agents 1/2 │ Cost ~$4.186 │ 118.4 token/s · TTFT 1.6s · Cache 94%
Context ███░░░░░░░ 34% (68k/200k) cmp:1 │ 5h: 76% left (3h15m) | 7d: 42% left (4d7h · ~0% 1d23h)
  ◐ Bash: pnpm verify | ✓ Read ×14 | ✓ Edit ×6 | ✓ Grep ×5 | ✓ Bash ×4 | ✓ Write ×2 | ✓ WebFetch ×1
  ✓ Skills (2): tdd ×2, codebase-design
  ◐ MCPs (2): ◐ context7, github
  ◐ Agents (1/2): ◐ Explore: Map transcript host contract 2m | ✓ general-purpose&: Audit settings writer 6m
  ▸ Wire statusLine with backup (2/4)
```


- **身份行（`identity`）**：模型与思考强度图标（`◔ low` / `◑ medium` / `◕ high` / `✦ xhigh|max`）、目录与不加锁的 Git 状态（分支、合并冲突 `=N`、远端 `↑N↓N`、去重改动文件数 `Nf` 及含安全上限未跟踪文本文件的 `+N -M` 增删行数，低于 100 列时降级为 `git:(branch) Nf`）、时长、子代理徽标、费用（订阅套餐下 `~` 表示按 API 价格的估算）、性能胶囊（最近一次请求的解码 `token/s`、`TTFT` 与 `Cache%`；缓存命中率异常下跌时 `Cache%` 变红并带 `!`，同时出现 `[! Cache -Npp]` 徽标）。行宽不够时先丢弃低优先级片段。
- **用量行（`usage`）**：按占用着色的上下文条（`已用/容量`；当 Claude Code 上报的 `used_percentage` 高出整窗占比超过 1pp 时标注 `compact (已用/~压缩窗口)`，其中 `~压缩窗口` 是按 `已用 / used_percentage` 估算的自动压缩窗口，窄终端下随容量一并隐藏；发生压缩后附带 `cmp:N` 计数）、5h 与 7d 剩余配额及重置倒计时，以及节奏预测（按当前速度会在重置前耗尽时显示 `~0% <eta>`，放不下预计时间时显示 `!`）。API Key 套餐下 Claude Code 不上报配额，该片段隐藏。
- **活动行（`tools`、`skills`、`mcps`、`agents`、`todos`，或单行汇总 `activity`）**：运行中（`◐`）、已完成（`✓`）与失败（`✗`）的条目，按终端宽度排布，溢出显示 `+N more`。后台子代理以 `&` 标记。
- **外派 Agent**：从当前项目派出其他编程 Agent 的工具只要写出 [Agent Progress](docs/host-contracts.md#agent-progress-files-v1) 进度文件，任何预设下都会在末尾显示最多三行，例如 `◐ Gemini Rewrite intro 03:42 · run pnpm test · 17 steps · 4s ago`。`◌ … quiet` 表示 90 秒没有动静，`! … no activity` 表示 5 分钟没有动静。无需配置，整次派发结束 30 秒后自动消失。

### 预设

| 预设 | 行 | 片段 |
| :--- | :--- | :--- |
| `full` *（默认）* | `identity`、`usage`、`tools`、`skills`、`mcps`、`agents`、`todos` | 全部 |
| `compact` | `identity`、`usage`、`activity` | 全部 |
| `minimal` | `identity`、`usage` | `model`、`git`、`context`、`quota` |
| `zen` | `identity`（内联折叠 `Ctx%` 与 `5h%`） | `model`、`git`、`context`、`quota` |

## 安装

需要 Node.js `^22.20.0 || >=24.0.0`，以及支持插件的 Claude Code。

```bash
claude plugin marketplace add ifelseboyxx/claude-hud
claude plugin install terminal-hud@claude-hud
```

然后在 Claude Code 中运行技能启用状态栏：

```text
/terminal-hud:hud setup
```

插件无法自行设置 `statusLine`，因此 setup 会执行 `claude-hud wire`：把 `~/.claude/settings.json`（或 `$CLAUDE_CONFIG_DIR/settings.json`）中的 `statusLine` 指向插件的 `dist/hud.mjs`。同时把 `refreshInterval` 设为 5 秒（你已设过的值保留），会话空闲时各行仍会更新。已有的非本工具 `statusLine` 会先备份；损坏的 `settings.json` 会被拒绝写入并原样保留。新状态栏在下一次刷新时生效。

### 升级

```bash
claude plugin marketplace update claude-hud
claude plugin update terminal-hud@claude-hud
```

升级后再运行一次 `/terminal-hud:hud setup`：插件目录带版本号，旧的 `statusLine` 路径会失效。`/terminal-hud:hud check` 会提示路径已过期。

### 从源码运行

```bash
git clone https://github.com/ifelseboyxx/claude-hud.git && cd claude-hud
node src/cli-entry.ts wire     # 经 Node 类型剥离直接运行 src/
node src/cli-entry.ts status   # 查看接线、配置与缓存位置
```

## 预览与配置

可以用自然语言调用 `/terminal-hud:hud`，也可以直接运行 CLI。下文的 `claude-hud` 指 `node <插件根目录>/dist/cli.mjs`，技能会自动解析插件根目录。

```bash
claude-hud preview --all --width 120   # 用固定示例会话预览所有预设
claude-hud preview --live              # 按原宽度重渲染 Claude Code 最近一次发来的真实帧
claude-hud preview --live --width 80   # ……或指定其他宽度

claude-hud configure compact                        # 切换预设（会清除行与片段的覆盖项）
claude-hud configure --enable todos --disable cost  # 开关行模块或内联片段
claude-hud configure --set costCurrency=both --set usdToCnyRate=7.25
claude-hud configure --reset
claude-hud configure --show                         # 查看生效配置
```

| 键 | 取值 | 默认 |
| :--- | :--- | :---: |
| `preset` | `full` \| `compact` \| `minimal` \| `zen` | `full` |
| `lines` | 有序子集： `identity`, `usage`, `activity`, `tools`, `skills`, `mcps`, `agents`, `todos` | 随预设 |
| `segments` | 布尔开关： `model`, `git`, `duration`, `badges`, `cost`, `perf`, `context`, `quota` | 随预设 |
| `costCurrency` | `usd` \| `cny` \| `both` | `usd` |
| `usdToCnyRate` | `0.01..1000` | `7.25` |
| `maxAgentChips` | integer `0..20` （`0` 隐藏 agents 行） | `8` |

配置位于 `~/.config/claude-hud/config.json`（`XDG_CONFIG_HOME`），缓存位于 `~/.cache/claude-hud/`（`XDG_CACHE_HOME`），目录权限 `0o700`、文件 `0o600`。`NO_COLOR` 关闭颜色；`CLAUDE_HUD_WIDTH` 覆盖检测到的宽度。

## MCP 工具（`hud_status`）

插件注册一个 stdio MCP 服务，只提供一个只读工具 `hud_status`：以纯文本重渲染当前项目最近一帧状态栏，让模型无需读取 transcript 就能回答“上下文还剩多少”“配额还剩多少”。可选参数 `width`（40..240）。项目尚无帧时，工具会如实说明并提示运行 `/terminal-hud:hud setup`。

## 卸载

先解除状态栏，再移除插件，避免 Claude Code 留下指向已删除目录的 `statusLine`：

```text
/terminal-hud:hud uninstall
```

或手动执行：

```bash
claude-hud unwire            # 恢复备份的 statusLine（仅当当前是本工具的）并清除缓存
claude-hud unwire --purge    # ……同时删除配置与遗留备份
claude plugin uninstall terminal-hud@claude-hud
```

若当前 `statusLine` 属于其他工具，`unwire` 不会改动它，也不会清理 Hud Home。

## 工作原理

```text
statusLine stdin JSON ──┐
transcript JSONL      ──┼──> collectors（只读） ──> 纯函数渲染 ──> ANSI 行
git（不加可选锁）     ──┘
```

| 指标 | 来源 | 精度 |
| :--- | :--- | :--- |
| 上下文 | stdin `context_window`（回退到 transcript 最近一次主线程请求） | 精确；当 0..100 范围内的 `used_percentage` 高出 `current_usage / context_window_size` 超过 1pp 时推断标注 `compact`，并显示按 `current_usage / used_percentage` 估算的自动压缩窗口（取整数百分比舍入误差范围内最整的值） |
| 压缩计数（`cmp:N`） | transcript `system` / `compact_boundary` | 精确；发生压缩后附带在 `Context` / `Ctx` 尾部，受 `context` 片段开关控制 |
| 5h / 7d 配额 | stdin `rate_limits` | 剩余量与重置时间精确；节奏为预测 |
| 费用、时长 | stdin `cost` | 宿主上报 |
| `token/s` | transcript：最近一次响应的输出 token / 首个 token 到最后一个内容块的时长 | 最近一次主线程请求，仅解码阶段，含思考 token；以文本块开头的响应不显示 |
| `TTFT` | transcript：首个内容块的记录时间减去其流式时长（`thinkingDurationMs` / `toolInputStreamMs`），起点为最近一次提示或工具结果 | 最近一次主线程请求；以文本块开头的响应没有流式时长，不显示 |
| `Cache%` | stdin `current_usage`（回退到 transcript） | 最近一次请求 |
| 缓存异常（`!`、`[! Cache -Npp]`） | transcript 按 message id 去重的用量 | 同模型、相邻两次请求均不少于 10k token、间隔 5 分钟内且中间无压缩时，命中率下跌超过 25pp |
| 思考强度 | stdin `effort.level`（回退到 transcript `effort`） | 精确 |
| 工具、技能、MCP、子代理、待办 | transcript `tool_use` / `tool_result` / 斜杠技能提示 / 任务通知 | transcript 记录到的部分精确 |

transcript 扫描是增量的：按 transcript 缓存解析状态与字节偏移，每次刷新只读取新增的完整行，文件被替换时重新扫描。Claude 配置目录之外的 transcript 会被忽略。模型写入的文本（工具目标、描述、待办）在渲染前会剥离终端转义序列与双向控制字符。详见 [docs/architecture.md](docs/architecture.md) 与 [docs/host-contracts.md](docs/host-contracts.md)。

## 安全

零凭据接触、零网络，每次 `pnpm verify` 都做静态校验：禁止网络模块、禁止引用 Claude 凭据文件与 API Key 变量、禁止访问系统钥匙串，`settings.json` 只有一个校验归属的写入方。详见 [SECURITY.md](SECURITY.md)。

## 开发

```bash
pnpm install --frozen-lockfile
pnpm verify        # lint、format:check、typecheck、validate、build、dist:check、test
pnpm check:fast    # 快速静态检查
pnpm dev           # 实时预览 README 与文档
pnpm preview:svg   # 重新生成 assets/preview.svg
```

`dist/` 在 `main` 上跟踪（[ADR-0001](docs/adr/0001-track-standalone-dist-on-main.md)），每次改动源码都要一并提交重新构建的产物。另见 [CONTRIBUTING.md](CONTRIBUTING.md)、[RELEASING.md](RELEASING.md) 与 [CHANGELOG.md](CHANGELOG.md)。

## 许可

[MIT](LICENSE)
