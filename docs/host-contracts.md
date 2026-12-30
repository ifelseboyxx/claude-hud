# Host Contracts

Claude Code interfaces `claude-hud` depends on. Each one is read defensively: missing or malformed fields degrade the affected segment instead of failing the render.

## `statusLine` Command

- **Configuration**: `settings.json` → `"statusLine": { "type": "command", "command": "'<node>' '<plugin root>/dist/hud.mjs'", "refreshInterval": 5 }`. It is written by `wire` with both paths single-quoted. A `refreshInterval` already set on an Owned statusLine is kept.
- **Invocation**: Claude Code spawns the command on session events (debounced at 300 ms), and every `refreshInterval` seconds (whole seconds, minimum 1) when it is set, and pipes one JSON object to stdin. A new update cancels a run still in flight. Without `refreshInterval`, time-based rows freeze while the session is idle. Every stdout line becomes one status line row, and ANSI SGR colors are honored.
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
| `session_id` | which Agent Progress runs belong to this session |
| `version`, `exceeds_200k_tokens`, `cost.total_api_duration_ms`, `cost.total_lines_added`, `cost.total_lines_removed` | parsed, not rendered |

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

## Agent Progress Files (v1)

Progress of coding agents that a dispatcher started from this project. Any tool can write these files; the HUD only reads them, and neither side needs the other. This contract is not part of Claude Code.

- **Location**: `$AGENT_PROGRESS_DIR`, else `${XDG_STATE_HOME:-~/.local/state}/agent-progress/`. The directory is `0700`. Each dispatch owns one `0600` file named `<start time in ms>-<pid>.json`, replaced atomically. The writer removes its old files; the HUD never writes or deletes there.
- **Bounds**: each render reads the 256 newest files by name, whatever their project, skipping symlinks, non-regular files and files over 128 KiB.

```json
{
  "version": 1,
  "source": "example-runner",
  "pid": 4242,
  "caller": "claude",
  "session_id": "5f0c7a52-0d0e-4c55-9f0e-3f6d2b8f4a11",
  "cwd": "/abs/project",
  "started_at": 1798603615.8,
  "closed_at": null,
  "jobs": [
    {
      "id": "intro", "agent": "gemini", "name": "Gemini", "title": "Rewrite intro",
      "state": "running", "started_at": 1798603615.8, "last_at": 1798603640.1, "ended_at": null,
      "action": { "kind": "run", "target": "pnpm test" }, "steps": 17, "reason": ""
    }
  ]
}
```

| Field | Meaning |
| :--- | :--- |
| `started_at`, `last_at`, `ended_at`, `closed_at` | Unix seconds, fractions allowed. `last_at` is the agent's last sign of life; `closed_at` is when the whole dispatch ended. |
| `pid`, `cwd` | the dispatcher's process and working directory (absolute) |
| `state` | `queued`, `running`, or a final `success`, `failed`, `timeout`, `timeout_partial`, `cancelled`. `ended_at` is a number exactly when the state is final. |
| `action` | `null`, or `kind` (`read`, `search`, `edit`, `run`, `tool`, `think`, `reply`) with a `target` that may be empty |
| `steps`, `reason` | tool calls so far; why the job failed or timed out. The writer redacts secrets from `target` and `reason`. |
| `caller` | the client that dispatched the run (`claude`, `codex`, `agy`, ...), or an empty string when unknown |
| `session_id` | optional: that client's session ID (`CLAUDE_CODE_SESSION_ID` for Claude Code), or an empty string when unknown |
| `source`, `id`, `agent` | written for other readers; required, but not shown by the HUD |

Display rules:

- **Project**: a run is shown when its `cwd` equals, contains or is inside the session's `workspace.current_dir`, `workspace.project_dir` or `cwd`.
- **Session**: runs of another `caller` are hidden, and so are runs whose `session_id` differs from the session's. A run that leaves either one empty is not hidden by it.
- **Silence**: a running job reads `quiet` from 90 s after `last_at` and `no activity` from 300 s. Neither implies failure.
- **Interrupted**: when `closed_at` is `null` but `pid` no longer exists, unfinished jobs read `interrupted`. The run is hidden 10 minutes after its latest `last_at`.
- **Linger**: results stay for 30 s after `closed_at`.
- **Order**: running jobs by latest activity, then queued, then finished by latest end. At most three rows, then `… +N more`.
- **Versioning**: unknown fields are ignored. A file with another `version`, or with any missing, mistyped or out-of-range field, is skipped silently.

## Plugin Packaging

- `.claude-plugin/plugin.json`: metadata only (`name`, `version`, `description`, `author`, `homepage`, `repository`, `license`, `keywords`). Components load from their default locations.
- `.claude-plugin/marketplace.json`: a single-plugin marketplace with `source: "./"`. Installed with `claude plugin marketplace add ifelseboyxx/claude-hud` and `claude plugin install terminal-hud@claude-hud`.
- `skills/hud/SKILL.md`: invoked as `/terminal-hud:hud`.
- Plugins cannot set `statusLine`, so the skill runs `wire`. The plugin cache path is versioned, so `wire` must run again after `claude plugin update`.

## MCP Server (`.mcp.json`)

- `{"mcpServers":{"claude-hud":{"command":"node","args":["${CLAUDE_PLUGIN_ROOT}/dist/mcp.mjs"]}}}`. No env, no network transport.
- stdio, newline-delimited JSON-RPC 2.0, protocol `2025-06-18`. Implements `initialize`, `ping`, `tools/list`, `tools/call`. Notifications are not answered. Lines over 1 MiB are rejected.
- Tool `hud_status`: re-renders the project's latest Frame, so with several windows open in one project it answers for the window that rendered last, including its Agent Progress rows; optional integer `width` (40..240); annotations `readOnlyHint: true`, `openWorldHint: false`. Malformed JSON returns `-32700`, a request without `method` returns `-32600`, an unknown tool or bad arguments return `-32602`, and an unknown method returns `-32601`.
- `CLAUDE_PROJECT_DIR` (set by Claude Code for plugin servers) selects the project Frame; the cwd is the fallback.
