<div align="center">

<img src="assets/logo.png" width="84" alt="claude-hud logo">

# claude-hud

**A live terminal HUD for the Claude Code status line, with a setup skill and a read-only MCP status tool.**<br>
Model and effort, Git, cost, throughput, TTFT, cache hit rate, context, 5h/7d quota pace, and the tools, skills, MCP servers, subagents and todos active in the session. Zero credentials, zero network, zero runtime dependencies.

[![CI](https://github.com/ifelseboyxx/claude-hud/actions/workflows/ci.yml/badge.svg)](https://github.com/ifelseboyxx/claude-hud/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Platform: macOS · Linux · Windows](https://img.shields.io/badge/platform-macOS%20%C2%B7%20Linux%20%C2%B7%20Windows-lightgrey.svg)
![Node ^22.20 || >=24](https://img.shields.io/badge/node-%5E22.20%20%7C%7C%20%3E%3D24-brightgreen.svg)
![Zero Runtime Deps](https://img.shields.io/badge/runtime%20deps-0-D97757)

[Install](#install) · [What you see](#what-you-see) · [Configure](#preview-and-configure) · [MCP tool](#mcp-tool-hud_status) · [Uninstall](#uninstall) · [简体中文](README.zh-CN.md)

<img src="assets/preview.svg" width="100%" alt="claude-hud status line rendered for the full and compact presets: model, git, cost, throughput, context bar, quotas, tools, skills, MCP servers, agents and todos">

<img src="assets/dispatched-agents.png" width="100%" alt="claude-hud in a live Claude Code session: identity, usage and activity lines, followed by rows for Gemini and Codex agents dispatched from the project">

</div>

## Why

While Claude Code works through a turn, you want to see how full the context is, how much 5h and 7d quota remains and whether the current pace runs out before the reset, what the session costs, and which tools, MCP servers and subagents are running, without leaving the prompt or tailing transcripts.

`claude-hud` renders that below the prompt on every status line update, packed to the terminal width, and degrades honestly when Claude Code does not report a metric.

## What you see

`full` preset (default):

```text
[Opus 5.5 ✦ xhigh] │ claude-hud git:(main ↑1) 6f +503 -149 │ ◷ 47m │ Agents 1/2 │ Cost ~$4.186 │ 118.4 token/s · TTFT 1.6s · Cache 94%
Context ███░░░░░░░ 34% (68k/200k) cmp:1 │ 5h: 76% left (3h15m) | 7d: 42% left (4d7h · ~0% 1d23h)
  ◐ Bash: pnpm verify | ✓ Read ×14 | ✓ Edit ×6 | ✓ Grep ×5 | ✓ Bash ×4 | ✓ Write ×2 | ✓ WebFetch ×1
  ✓ Skills (2): tdd ×2, codebase-design
  ◐ MCPs (2): ◐ context7, github
  ◐ Agents (1/2): ◐ Explore: Map transcript host contract 2m | ✓ general-purpose&: Audit settings writer 6m
  ▸ Wire statusLine with backup (2/4)
```

- **Identity (`identity`)**: model with effort glyph (`◔ low` / `◑ medium` / `◕ high` / `✦ xhigh|max`), folder and non-locking Git status (branch, conflict count `=N` when present, upstream `↑N↓N`, deduplicated changed file count `Nf`, and `+N -M` line counts including bounded untracked text files; degrades to `git:(branch) Nf` below 100 columns), duration, agent badge, cost (`~` marks the API-equivalent estimate on subscription plans), and a perf capsule (latest-request decode `token/s`, `TTFT` and `Cache%`; an anomalous cache drop turns `Cache%` red with `!` and adds a `[! Cache -Npp]` badge). Lower-priority segments drop first when the row would overflow.
- **Usage (`usage`)**: color-coded context bar (`used/size`, or `compact (used/~window)` when Claude Code's `used_percentage` exceeds the full-window ratio by more than 1pp, where `~window` is the auto-compact window estimated from `used / used_percentage` (the roundest value the integer rounding allows); drops with capacity on narrow panes; followed by `cmp:N` after compactions), 5h and 7d remaining quota with reset countdown, and a pace forecast (`~0% <eta>` when the current burn rate runs out before reset; `!` when there is no room for the ETA). Hidden on API-key plans where Claude Code reports no rate limits.
- **Activity (`tools`, `skills`, `mcps`, `agents`, `todos`, or the one-row `activity` summary)**: running (`◐`), completed (`✓`) and failed (`✗`) items, packed to the terminal width with `+N more`. Background agents are marked `&`.
- **Dispatched agents**: when a dispatcher started from this project runs other coding agents and publishes [Agent Progress](docs/host-contracts.md#agent-progress-files-v1) files, up to three of them appear below the other lines under every preset, for example `◐ Gemini Rewrite intro 03:42 · run pnpm test · 17 steps · 4s ago`. `◌ … quiet` means no activity for 90 seconds and `! … no activity` for 5 minutes. There is nothing to configure, and the rows go away 30 seconds after the run ends.

### Presets

| Preset | Lines | Segments |
| :--- | :--- | :--- |
| `full` *(default)* | `identity`, `usage`, `tools`, `skills`, `mcps`, `agents`, `todos` | all |
| `compact` | `identity`, `usage`, `activity` | all |
| `minimal` | `identity`, `usage` | `model`, `git`, `context`, `quota` |
| `zen` | `identity` (folds `Ctx%` and `5h%` inline) | `model`, `git`, `context`, `quota` |

## Install

Requires Node.js `^22.20.0 || >=24.0.0` and Claude Code with plugin support.

```bash
claude plugin marketplace add ifelseboyxx/claude-hud
claude plugin install terminal-hud@claude-hud
```

Then, inside Claude Code, run the skill to activate the status line:

```text
/terminal-hud:hud setup
```

Plugins cannot set `statusLine` themselves, so setup runs `claude-hud wire`. It points `statusLine` in `~/.claude/settings.json` (or `$CLAUDE_CONFIG_DIR/settings.json`) at the plugin's `dist/hud.mjs`. It also sets `refreshInterval` to 5 seconds unless you already chose a value, so the rows keep updating while the session is idle. A foreign `statusLine` is backed up first; a corrupt `settings.json` is refused and left untouched. The new status line shows on the next render.

### Upgrade

```bash
claude plugin marketplace update claude-hud
claude plugin update terminal-hud@claude-hud
```

Then run `/terminal-hud:hud setup` again. The plugin directory is versioned, so the old `statusLine` path stops existing after an upgrade. `/terminal-hud:hud check` reports a stale path.

### From source

```bash
git clone https://github.com/ifelseboyxx/claude-hud.git && cd claude-hud
node src/cli-entry.ts wire     # runs src/ directly via Node type stripping
node src/cli-entry.ts status   # wiring, config and cache locations
```

## Preview and configure

Ask `/terminal-hud:hud` in natural language, or run the CLI directly. Below, `claude-hud` stands for `node <plugin root>/dist/cli.mjs`; the skill resolves the plugin root for you.

```bash
claude-hud preview --all --width 120   # every preset against a fixed sample session
claude-hud preview --live              # re-render the last real frame Claude Code sent, at its width
claude-hud preview --live --width 80   # ...or at any other width

claude-hud configure compact                        # switch preset (drops line/segment overrides)
claude-hud configure --enable todos --disable cost  # toggle line modules or inline segments
claude-hud configure --set costCurrency=both --set usdToCnyRate=7.25
claude-hud configure --reset
claude-hud configure --show                         # show the effective config
```

| Key | Values | Default |
| :--- | :--- | :---: |
| `preset` | `full` \| `compact` \| `minimal` \| `zen` | `full` |
| `lines` | ordered subset of `identity`, `usage`, `activity`, `tools`, `skills`, `mcps`, `agents`, `todos` | preset |
| `segments` | booleans for `model`, `git`, `duration`, `badges`, `cost`, `perf`, `context`, `quota` | preset |
| `costCurrency` | `usd` \| `cny` \| `both` | `usd` |
| `usdToCnyRate` | `0.01..1000` | `7.25` |
| `maxAgentChips` | integer `0..20` (`0` hides the agents row) | `8` |

Config lives in `~/.config/claude-hud/config.json` (`XDG_CONFIG_HOME`), caches in `~/.cache/claude-hud/` (`XDG_CACHE_HOME`), with `0o700` directories and `0o600` files. `NO_COLOR` disables colors; `CLAUDE_HUD_WIDTH` overrides the detected width.

## MCP tool (`hud_status`)

The plugin registers a stdio MCP server with one read-only tool, `hud_status`. It re-renders this project's latest status line frame as plain text, so the model can answer "how full is my context?" or "how much quota is left?" without reading transcripts. It takes an optional `width` (40..240). If the project has no frame yet, the tool says so and points to `/terminal-hud:hud setup`.

## Uninstall

Detach the status line before removing the plugin, so Claude Code never keeps a `statusLine` pointing at a deleted directory:

```text
/terminal-hud:hud uninstall
```

or manually:

```bash
claude-hud unwire            # restore the backed-up statusLine (only if the current one is ours) and remove caches
claude-hud unwire --purge    # ...and also remove the config and any orphaned backup
claude plugin uninstall terminal-hud@claude-hud
```

If the active `statusLine` belongs to another tool, `unwire` leaves it and Hud Home untouched.

## How it works

```text
statusLine stdin JSON ──┐
transcript JSONL      ──┼──> collectors (read-only) ──> pure render ──> ANSI lines
git (no optional locks)─┘
```

| Metric | Source | Fidelity |
| :--- | :--- | :--- |
| Context | stdin `context_window` (transcript last main-thread request as fallback) | exact; infers `compact` when an in-range `used_percentage` exceeds `current_usage / context_window_size` by more than 1pp, then shows the auto-compact window estimated from `current_usage / used_percentage` (the roundest value the integer rounding allows) |
| Compaction count (`cmp:N`) | transcript `system` / `compact_boundary` | exact; appended to `Context` / `Ctx` once compacted, gated by the `context` segment |
| 5h / 7d quota | stdin `rate_limits` | exact remaining and reset; pace is a forecast |
| Cost, duration | stdin `cost` | host-reported |
| `token/s` | transcript: latest response's output tokens over first token to last content block | latest main-thread request, decode only, includes thinking tokens; hidden when the response opens with a text block |
| `TTFT` | transcript: first content block log time minus its stream time (`thinkingDurationMs` / `toolInputStreamMs`), from the latest prompt or tool result | latest main-thread request; hidden when the response opens with a text block, which carries no stream time |
| `Cache%` | stdin `current_usage` (transcript fallback) | latest request |
| Cache anomaly (`!`, `[! Cache -Npp]`) | transcript usage per message id | drop of more than 25pp between consecutive same-model requests of at least 10k tokens within 5 minutes, excluding compactions |
| Effort | stdin `effort.level` (transcript `effort` fallback) | exact |
| Tools, skills, MCPs, agents, todos | transcript `tool_use` / `tool_result` / slash-skill prompts / task notifications | exact for what the transcript records |

The transcript scan is incremental: parser state and byte offset are cached per transcript, only complete new lines are read on each update, and a replaced file triggers a rescan. Transcripts outside the Claude config directory are ignored. Model-written text (tool targets, descriptions, todos) is stripped of terminal escape sequences and bidi controls before rendering. See [docs/architecture.md](docs/architecture.md) and [docs/host-contracts.md](docs/host-contracts.md).

## Security

Zero credential contact and zero network, enforced statically on every `pnpm verify`: no network modules, no Claude credential files or API key variables, no keychain access, and a single ownership-checked writer for `settings.json`. See [SECURITY.md](SECURITY.md).

## Development

```bash
pnpm install --frozen-lockfile
pnpm verify        # lint, format:check, typecheck, validate, build, dist:check, test
pnpm check:fast    # fast static loop
pnpm dev           # live-reloading preview of README and docs
pnpm preview:svg   # regenerate assets/preview.svg
```

`dist/` is tracked on `main` ([ADR-0001](docs/adr/0001-track-standalone-dist-on-main.md)); commit the rebuilt bundles with every source change. See [CONTRIBUTING.md](CONTRIBUTING.md), [RELEASING.md](RELEASING.md) and [CHANGELOG.md](CHANGELOG.md).

## License

[MIT](LICENSE)
