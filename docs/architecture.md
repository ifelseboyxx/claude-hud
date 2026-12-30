# Architecture Overview

This document maps the runtime entry points, module layering, data flow and persistence invariants of `claude-hud`.

## Runtime Entry Points

`claude-hud` compiles to four standalone, unhashed Node ESM bundles plus one declaration file. That is 5 files in `dist/`, with no `dist/chunks/`, tracked on `main` per [ADR-0001](adr/0001-track-standalone-dist-on-main.md). A source checkout can run the same entry points directly from `src/` through Node type stripping.

| Entry point | Bundle | Role |
| :--- | :--- | :--- |
| `src/hud-entry.ts` | `dist/hud.mjs` | Claude Code `statusLine` command. Reads the stdin JSON, stores the project's Frame, collects transcript and Git data, and prints ANSI lines on every render. |
| `src/cli-entry.ts` | `dist/cli.mjs` | `wire`, `unwire [--purge]`, `status`, `preview [--all] [--live] [--width N]`, `configure`. |
| `src/mcp-entry.ts` | `dist/mcp.mjs` | stdio MCP server registered by the plugin's `.mcp.json`. It exposes the read-only `hud_status` tool. |
| `src/index.ts` | `dist/index.mjs` + `dist/index.d.mts` | Programmatic API: config schema, `parseStdin`, `formatHud`. |

## Layering

Dependencies flow strictly downward with no cycles. `scripts/validate-architecture.ts` (backed by `scripts/lib/architecture-graph.ts`) derives the layer of each file from its directory:

```text
entry points (hud-entry, cli-entry, mcp-entry, index)
        │
   ┌────┴─────┐
  cli/      mcp/          (no edges between cli/ and mcp/)
   └────┬─────┘
     render/              pure: line modules, width-aware packing, ANSI
        │
   collectors/            read-only: stdin, transcript scan, git, agent progress, frames, config store
        │
    platform/             paths, terminal width/color, atomic 0o600 writes
        │
     domain/              pure: config schema and presets, quota pace, formatting, sanitizing
```

- **`domain/` and `render/`** are pure. They do not import Node I/O modules and do not touch `process.*`, `Date.now()` or zero-arg `new Date()`; the clock is injected as `nowMs`. `render/` stays transitively pure, so the live HUD, `preview`, the MCP tool and `scripts/render-preview-svg.mts` share one renderer.
- **`collectors/`** never mutates the Claude Config Dir. Its only writes are Hud Home caches through `writeFileAtomic`.
- **`cli/wire.ts`** is the only writer of `settings.json`; it also deletes its own `statusline-backup.json` once a restore is on disk. **`cli/sweep.ts`** is the only code that sweeps Hud Home directories, and it refuses directories whose basename is not `claude-hud`.

## Render Pipeline

```text
statusLine stdin JSON ──> parseStdin ──┐
transcript JSONL ──> collectTranscript ┼──> collectRenderInput ──> formatHud ──> lines
git status/diff ──> collectGit ────────┤         (HudRenderInput)     (pure)
progress files ──> collectAgentProgress ┘
```

1. `hud-entry` reads stdin (1 MiB cap, 2 s timeout) and stores the raw JSON as the project's Frame.
2. `collectRenderInput` resolves the config and gathers the collector data:
   - **Transcript**: the scan is incremental. Parser state and byte offset are cached per transcript (`transcript-<hash>.json`), and only complete new lines are read. A replaced file (new inode or a shrink) triggers a rescan. Transcripts that do not resolve inside the Claude Config Dir are ignored.
   - **Git**: status is cached for 3 s per repository (`git-<hash>.json`). The tracked diff is taken against `HEAD`, or against the empty tree on an unborn branch. Collection respects host global/system gitconfig and XDG ignore files while neutralizing configured `filter.*`/`diff.*` command drivers via bounded two-phase `GIT_CONFIG_COUNT` probing (capped at 256 overrides, fail-closed on overflow); concurrent external gitconfig mutations between the probe and status/diff subprocesses are a documented architectural boundary.
   - **Agent Progress**: the newest files are read on every render, uncached and bounded in count and size. Runs of other projects, clients and sessions are dropped here, and the dispatcher's `pid` is probed with signal 0. The format is in [host contracts](host-contracts.md#agent-progress-files-v1).
3. `formatHud` renders the enabled Line Modules for the terminal width. Lower-priority Inline Segments drop first, and Activity Lines end in an Overflow Indicator. Rows for dispatched agents follow the Line Modules under every Preset.

## Frames and the MCP Tool

Every render stores `{ stdin, termWidth, atMs }` in `~/.cache/claude-hud/frames/<sha256(project dir)[0..16]>.json`. The project directory is case-folded on macOS and Windows.

- `preview --live` re-renders the newest Frame across all projects.
- `hud_status` re-renders the Frame of the MCP server's project (`CLAUDE_PROJECT_DIR`, else the cwd) as plain text, with an optional `width` from 40 to 240.

Because both re-run the collectors, transcript activity and Git status are current, not frozen at the Frame time.

## Persistence

| File | Owner | Notes |
| :--- | :--- | :--- |
| `~/.config/claude-hud/config.json` | `cli/configure.ts` | Preset plus overrides. The hot path reads it quietly and never writes it. |
| `~/.cache/claude-hud/statusline-backup.json` | `cli/wire.ts` | Foreign `statusLine` saved by `wire`. Deleted only after `unwire` restores it, and kept by a non-purge sweep. |
| `~/.cache/claude-hud/frames/*.json` | `collectors/last-frame.ts` | One Frame per project. |
| `~/.cache/claude-hud/transcript-*.json`, `git-*.json` | collectors | Disposable caches, rebuilt on demand. |

All Hud Home directories are `0o700`, and all files are `0o600` and written via temp file plus rename.

## Verification Map

| Concern | Guard |
| :--- | :--- |
| Layer DAG, purity, cycles, unused exports, duplicate helpers | `scripts/validate-architecture.ts` |
| Network, credential, keychain, settings-writer and SQLite fences | `scripts/lib/claude-security-fence.ts` |
| Plugin manifest, marketplace, `.mcp.json`, supply-chain policy | `scripts/validate-package-hygiene.mts` |
| Official plugin schema | `pnpm validate:plugin` (`claude plugin validate --strict`) |
| Tracked `dist/` freshness, declarations, modes | `scripts/dist-check.mts` |
| MCP protocol | `src/mcp/__tests__/`, `tests/mcp-stdio-contract.test.ts` |
