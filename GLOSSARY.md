# Glossary

## Language

**Line Module**:
An independently pluggable and reorderable status line row: `identity`, `usage`, the one-row `activity` summary, or an individual **Activity Line** (`tools`, `skills`, `mcps`, `agents`, `todos`).
_Avoid_: Row widget, bar block, footer slot

**Inline Segment**:
An individually toggleable field within a composite row: `model`, `git`, `duration`, `badges`, `cost`, `perf`, `context`, `quota`.
_Avoid_: Sub-chip, inline pill, header token

**Preset**:
A named default selection of **Line Modules** and **Inline Segments** (`full`, `compact`, `minimal`, `zen`). Switching presets drops user overrides.
_Avoid_: Theme, profile, layout mode

**Activity Line**:
A row dedicated to live or recently completed session activity for tools, skills, MCP servers, subagents or todos, read from the session transcript.
_Avoid_: Detail row, footer line, sub-bar

**Dispatched Agent**:
A coding agent started by an external dispatcher from the session's project and reported through an Agent Progress file. Its row follows the **Line Modules** under every **Preset**. Claude Code's own subagents belong to the `agents` **Activity Line**.
_Avoid_: Subagent, worker, external task

**Overflow Indicator**:
The trailing `+N more` marker on a row showing how many items exceed its single-line width.
_Avoid_: Truncation tag, ellipsis badge, more button

**Quota Pace**:
A forecast for the `5h` or `7d` plan quota window that projects whether the current burn rate depletes the remaining quota before the window resets (`~0% <eta>`).
_Avoid_: Burn rate, quota velocity, usage speed

**Cache Anomaly**:
A drop of more than 25 percentage points in prompt-cache hits between consecutive same-model requests of at least 10k tokens within the 5-minute cache TTL, excluding compactions. Shown as `Cache N%!` and a `[! Cache -Npp]` badge.
_Avoid_: Cache miss, TTL expiry, cold cache

**Effort Tier**:
The reasoning effort level reported by Claude Code (`low`, `medium`, `high`, `xhigh`, `max`), shown as a glyph next to the model name.
_Avoid_: Thinking level, reasoning budget

**Hud Home**:
The HUD's own private state outside Claude Code's directory: config under `~/.config/claude-hud/` (`XDG_CONFIG_HOME`) and caches under `~/.cache/claude-hud/` (`XDG_CACHE_HOME`), `0o700` directories and `0o600` files.
_Avoid_: Claude dir, plugin data dir, state folder

**Claude Config Dir**:
Claude Code's own directory (`CLAUDE_CONFIG_DIR` or `~/.claude`). The HUD only reads it; the single exception is `wire` / `unwire` editing `statusLine` in `settings.json`.
_Avoid_: Claude Home, profile dir

**Frame**:
One status line render input: the raw stdin JSON Claude Code sent, the terminal width and the time, stored per project under Hud Home `frames/`. `preview --live` and the `hud_status` MCP tool re-render the latest **Frame**.
_Avoid_: Snapshot, last render, tick

**Owned statusLine**:
A `statusLine` in `settings.json` whose command runs a claude-hud entry point (`dist/hud.mjs` or `src/hud-entry.ts`) from any claude-hud install. `wire` replaces it without a backup; `unwire` removes it. Anything else is foreign and is backed up or left alone.
_Avoid_: Our status line, managed command

**Plugin Root**:
The directory holding `.claude-plugin/plugin.json`: a versioned plugin cache directory after `claude plugin install`, or a source checkout. Exposed to plugin configs as `${CLAUDE_PLUGIN_ROOT}`.
_Avoid_: Install dir, package dir

## Relationships

- A **Preset** selects **Line Modules**; each **Line Module** renders zero or one row, and a row may end in an **Overflow Indicator**.
- `wire` writes an **Owned statusLine** that points into the current **Plugin Root**; every render stores a **Frame** in **Hud Home**.
