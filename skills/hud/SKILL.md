---
name: hud
description: Set up, check, preview, configure, diagnose, or cleanly uninstall the claude-hud status line, its read-only MCP status tool, and its config in Claude Code.
---

# `/terminal-hud:hud` — Setup, Customization, Diagnostics & Uninstall

Use this skill to manage `claude-hud` in **Claude Code**: the live terminal status line, offline previews, presets and the read-only `hud_status` MCP tool.

## Resolve `<PLUGIN_ROOT>` First

Resolve `<PLUGIN_ROOT>` strictly relative to this `SKILL.md` (two directories up from `skills/hud/SKILL.md`, i.e. the skill's base directory followed by `../..`). Never guess `~/.claude/plugins/cache/...`: plugin installs are versioned, and a source checkout lives wherever the user cloned it.

- CLI: `node "<PLUGIN_ROOT>/dist/cli.mjs"` (a source checkout without `dist/` uses `node "<PLUGIN_ROOT>/src/cli-entry.ts"`)
- Status line entry: `<PLUGIN_ROOT>/dist/hud.mjs`
- MCP server: `<PLUGIN_ROOT>/dist/mcp.mjs` (registered by the plugin's `.mcp.json`; its tool is `hud_status`)

## 1. Default `/terminal-hud:hud` and `/terminal-hud:hud check` (Read-Only First)

Always inspect before changing anything:

```bash
node "<PLUGIN_ROOT>/dist/cli.mjs" status
node "<PLUGIN_ROOT>/dist/cli.mjs" configure --show
```

Summarize the `statusLine` state:

- `claude-hud (this install)`: active and current.
- `claude-hud (other install: ...)`: an older plugin version or another checkout is wired. If it says `missing`, the status line is broken until `wire` runs again (see setup).
- `foreign` or `not set`: claude-hud is not active.

Also report the preset and the config and cache paths. If the user asks why a metric is missing, explain from the fidelity table in `README.md` (for example, quota rows are hidden on API-key plans because Claude Code reports no rate limits).

## 2. `/terminal-hud:hud setup` (Activate the Status Line)

Claude Code plugins cannot set `statusLine` themselves, so setup writes it to `settings.json`:

1. Run (only after the user confirms, since it edits `~/.claude/settings.json` or `$CLAUDE_CONFIG_DIR/settings.json`):
   ```bash
   node "<PLUGIN_ROOT>/dist/cli.mjs" wire
   ```
   It sets `refreshInterval` to 5 seconds unless the user already set a value. A foreign `statusLine` is backed up first and restored by `unwire`. An existing claude-hud `statusLine` from another install is replaced instead of backed up. A corrupt `settings.json` is refused and left untouched.
2. The new status line shows on Claude Code's next render; no restart is needed.
3. **After every plugin upgrade** (`claude plugin update terminal-hud@claude-hud`), run `wire` again from the new `<PLUGIN_ROOT>`: the versioned plugin directory changes and the old path stops existing.
4. **Sandbox fallback**: if writing outside the workspace is blocked, print the exact command above for the user to run with `! <command>` instead of retrying.

## 3. `/terminal-hud:hud preview`, Presets and Settings

- **Preview** (no session needed for fixtures):
  ```bash
  node "<PLUGIN_ROOT>/dist/cli.mjs" preview --all --width 120   # every preset on a fixed sample session
  node "<PLUGIN_ROOT>/dist/cli.mjs" preview --live              # re-render the last real frame at its width
  ```
- **Switch preset** (`full | compact | minimal | zen`; switching drops line/segment overrides):
  ```bash
  node "<PLUGIN_ROOT>/dist/cli.mjs" configure compact
  ```
- **Toggle lines/segments and settings**:
  ```bash
  node "<PLUGIN_ROOT>/dist/cli.mjs" configure --enable todos --disable cost
  node "<PLUGIN_ROOT>/dist/cli.mjs" configure --set costCurrency=both --set usdToCnyRate=7.25
  node "<PLUGIN_ROOT>/dist/cli.mjs" configure --set maxAgentChips=4
  node "<PLUGIN_ROOT>/dist/cli.mjs" configure --reset
  ```
  Lines: `identity`, `usage`, `activity`, `tools`, `skills`, `mcps`, `agents`, `todos`. Segments: `model`, `git`, `duration`, `badges`, `cost`, `perf`, `context`, `quota`.
- Show the effective config afterwards with `configure --show` and offer a `preview --live`.

## 4. Session Status for the Model (`hud_status` MCP Tool)

When the user asks about the current session's context fill, quota, cost or active tools, prefer the plugin's read-only `hud_status` MCP tool over reading transcripts. It re-renders this project's latest status line frame as plain text (optional `width` 40..240). With several windows open in one project, that is the window that rendered last, which may not be this one. If it reports that there is no frame yet, the status line is not wired for this project: offer setup.

## 5. `/terminal-hud:hud uninstall` (Detach First, Then Remove)

1. **Inspect read-only** with `status` (section 1).
2. **Confirm the cleanup tier** (skip asking only if the user already said `--purge`):
   - **Default**: restores the backed-up `statusLine` (or removes ours) and deletes caches; keeps `~/.config/claude-hud/config.json` for a painless reinstall.
   - **`--purge`**: additionally deletes the config and any orphaned `statusLine` backup.
3. **Run in this order**, so Claude Code never keeps a `statusLine` pointing at a deleted plugin directory:
   ```bash
   # Step 1: detach the status line and sweep caches (add --purge for zero residue)
   node "<PLUGIN_ROOT>/dist/cli.mjs" unwire
   # Step 2: remove the plugin (skip for a source checkout)
   claude plugin uninstall terminal-hud@claude-hud
   ```
   If `unwire` reports `not-owned`, the active `statusLine` belongs to another tool: leave it alone and say so. Hud Home is left untouched in that case.
4. **Sandbox fallback**: print both commands for the user to run with `! <command>`, noting that Step 1 must run before Step 2.
