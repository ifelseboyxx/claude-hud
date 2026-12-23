# Host Contracts

Claude Code interfaces `claude-hud` depends on. Each one is read defensively: missing or malformed fields degrade the affected segment instead of failing the render.

## `statusLine` Command

- **Configuration**: `settings.json` → `"statusLine": { "type": "command", "command": "'<node>' '<plugin root>/dist/hud.mjs'" }`. It is written by `wire` with both paths single-quoted.
- **Invocation**: Claude Code spawns the command on each status line update and pipes one JSON object to stdin. Every stdout line becomes one status line row, and ANSI SGR colors are honored.
- **Width**: the command gets no TTY. The width comes from `CLAUDE_HUD_WIDTH`, then `COLUMNS`, minus host padding, with a default of 120 columns.
- **Stdin fields used** (all optional):

| Field | Used for |
| :--- | :--- |
| `model.display_name`, `model.id` | model segment |
| `effort.level` | Effort Tier glyph |
| `workspace.current_dir`, `workspace.project_dir`, `cwd` | folder, Git cwd, Frame key |
| `transcript_path` | Activity Lines, effort and context fallbacks |
| `context_window.context_window_size`, `used_percentage`, `current_usage.*` | context bar (labels `compact` when an in-range `used_percentage` exceeds `current_usage / context_window_size` by more than 1pp, then shows the auto-compact window estimated from `current_usage / used_percentage` as the roundest value the integer rounding allows; drops with capacity on narrow panes), `Cache%` |
| `cost.total_cost_usd`, `total_duration_ms` | cost, duration |
| `rate_limits.five_hour`, `rate_limits.seven_day` (`used_percentage`, `resets_at`) | quota and Quota Pace. Absent on API-key plans, which hides the quota segment. |
| `session_id`, `version`, `exceeds_200k_tokens`, `cost.total_api_duration_ms`, `cost.total_lines_added`, `cost.total_lines_removed` | parsed, not rendered |

## Session Transcript (JSONL)

Read-only and incremental. Only paths that resolve inside the Claude Config Dir and end in `.jsonl` are scanned.

| Entry shape | Used for |
| :--- | :--- |
| `type: "assistant"` with `message.content[].type == "tool_use"` | running tools, skills (`Skill`), MCP calls (`mcp__<server>__<tool>`), agents (`Task`/`Agent`), todos (`TodoWrite`, `TaskCreate`/`TaskUpdate`) |
| `type: "user"` with `message.content[].type == "tool_result"` (`is_error`, `toolUseResult`) | completion and failure |
| `type: "user"` string prompt with `<command-name>/name</command-name>`, then an `isMeta: true` entry whose first text starts with `Base directory for this skill:` and has no `sourceToolUseID` | user-typed slash skills; built-in commands log no skill body, model-invoked bodies carry `sourceToolUseID` |
| `message.usage` (`input_tokens`, `cache_*_input_tokens`, `output_tokens`), `message.id`, `message.model` | context fallback, `Cache%`, cache anomaly per request, decode `token/s` (largest output count per message id) |
| `apiBlockIndex: 0` with `thinkingDurationMs` (thinking) or `toolInputStreamMs` (tool_use), `timestamp` | `TTFT` and decode `token/s`: each content block is logged when it finishes streaming, so log time minus stream time is its first token. TTFT runs from the latest main-thread `user` entry; decode runs from that first token to the response's last block |
| `type: "system"`, `subtype: "compact_boundary"` | context compaction count (`cmp:N`) and context reset |
| `queue-operation` enqueue / `attachment.type == "queued_command"` task notifications | background agent completion |
| `isSidechain: true` | ignored for main-thread metrics |

## Plugin Packaging

- `.claude-plugin/plugin.json`: metadata only (`name`, `version`, `description`, `author`, `homepage`, `repository`, `license`, `keywords`). Components load from their default locations.
- `.claude-plugin/marketplace.json`: a single-plugin marketplace with `source: "./"`. Installed with `claude plugin marketplace add ifelseboyxx/claude-hud` and `claude plugin install terminal-hud@claude-hud`.
- `skills/hud/SKILL.md`: invoked as `/terminal-hud:hud`.
- Plugins cannot set `statusLine`, so the skill runs `wire`. The plugin cache path is versioned, so `wire` must run again after `claude plugin update`.

## MCP Server (`.mcp.json`)

- `{"mcpServers":{"claude-hud":{"command":"node","args":["${CLAUDE_PLUGIN_ROOT}/dist/mcp.mjs"]}}}`. No env, no network transport.
- stdio, newline-delimited JSON-RPC 2.0, protocol `2025-06-18`. Implements `initialize`, `ping`, `tools/list`, `tools/call`. Notifications are not answered. Lines over 1 MiB are rejected.
- Tool `hud_status`: optional integer `width` (40..240); annotations `readOnlyHint: true`, `openWorldHint: false`. Malformed JSON returns `-32700`, a request without `method` returns `-32600`, an unknown tool or bad arguments return `-32602`, and an unknown method returns `-32601`.
- `CLAUDE_PROJECT_DIR` (set by Claude Code for plugin servers) selects the project Frame; the cwd is the fallback.
