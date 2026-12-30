# Changelog

All notable changes to `claude-hud` are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [v0.2.1] - 2026-12-30

### Fixed

- **render**: show only the coding agents this session dispatched. Runs started by another client, such as Codex, or by another Claude Code window in the same project no longer appear. Runs that do not name their client or session are still shown. ([a078e0b](https://github.com/ifelseboyxx/claude-hud/commit/a078e0b98fadf117af8476ba7ea96dd639417866))
- **docs**: `hud_status` now says that it shows the window that rendered last when several are open in one project.

## [v0.2.0] - 2026-12-30

### Highlights

- Coding agents dispatched from the current project (for example Codex or Gemini runs) now appear live below the status line: agent, task, elapsed time, current action and last activity or outcome, for any tool that writes [Agent Progress v1](https://github.com/ifelseboyxx/claude-hud/blob/main/docs/host-contracts.md#agent-progress-files-v1) files.
- After upgrading, run `/terminal-hud:hud setup` again so `statusLine` points at the new version and refreshes every 5 seconds while idle.

### Added

- **render**: show coding agents dispatched from the current project as up to three rows below every preset (agent, task, elapsed time, current action, last activity or outcome), read from Agent Progress v1 files. Nothing changes when there are none. ([caa65a7](https://github.com/ifelseboyxx/claude-hud/commit/caa65a7d104537fa85de5563053102b71668feae))

### Changed

- **cli**: `wire` now sets `statusLine.refreshInterval` to 5 seconds when it is unset, so rows keep updating while the session is idle, and keeps a value you set. Run `/terminal-hud:hud setup` again to add it to an existing install.

### Fixed

- **cli**: running `wire` again keeps the other settings of the HUD's own `statusLine`, such as `padding`, instead of dropping them.

## [v0.1.5] - 2026-12-23

### Highlights

- Moved the compaction indicator off the identity row and onto the `Context` segment as unbracketed `cmp:N` (gray label with yellow count, for example `Context ███░░░░░░░ 34% (68k/200k) cmp:1`, and `Ctx 34% cmp:1` in `zen`), aligned with `agy-hud`. On tight panes, `cmp:N` survives capacity shedding and drops cleanly before `5h`/`7d` quotas or truncation.

### Fixed

- **render**: render compaction count as cmp:N on Context ([8bed41c](https://github.com/ifelseboyxx/claude-hud/commit/8bed41c624defc3d6116b20a1397badbe80bc758))

## [v0.1.4] - 2026-12-18

### Highlights

- When the Context line is labeled `compact`, its capacity now shows the auto-compact window the percentage is measured against (for example `49% compact (197k/~400k)` on Opus 5.5) instead of the 1M model window. The window is inferred from `used / used_percentage` as the roundest value the host's integer rounding allows, so it stays steady across renders.

### Fixed

- **render**: show the estimated auto-compact window as the compact context denominator ([e7babe9](https://github.com/ifelseboyxx/claude-hud/commit/e7babe9387c9d5a0b1e63c278d020ce960a3c094))

## [v0.1.3] - 2026-12-10

### Highlights

- Honor host global/system gitconfig and XDG ignore files during Git status collection while neutralizing configured `filter.*`/`diff.*` command drivers (including `required=true`) under a 256-override `GIT_CONFIG_COUNT` fail-closed cap.
- Label the Context line as `compact` when Claude Code's `used_percentage` exceeds the full-window token ratio by strictly more than 1pp (eliminating floating-point boundary false positives and rejecting malformed negative or overflowing `current_usage` token counts).

### Changed

- **git**: honor host global/system gitconfig and XDG ignore files by default during Git status collection while neutralizing configured `filter.*`/`diff.*` command drivers (including `required=true`) under a 256-override `GIT_CONFIG_COUNT` fail-closed cap.

### Fixed

- **collectors**: honor host gitconfig with bounded driver neutralization and harden compact context bounds ([64e6480](https://github.com/ifelseboyxx/claude-hud/commit/64e64806e04a05b54ae83926262e63f6b7f4d13a))

## [v0.1.2] - 2026-12-07

### Highlights

- The Skills line now also counts skills you invoke by typing `/name`, not only those the model calls through the `Skill` tool; built-in commands such as `/model` are not counted. Live sessions rescan their transcript once after upgrading, so skills typed earlier in the session appear too.

### Fixed

- **collectors**: count user-typed slash skills in the Skills line ([3413a80](https://github.com/ifelseboyxx/claude-hud/commit/3413a806aab30df9cdca38ecd4bdf438d8f934bc))

## [v0.1.1] - 2026-12-03

### Highlights

- Renamed the Claude Code plugin identifier to `terminal-hud` (`terminal-hud@claude-hud`, skill `/terminal-hud:hud`) to comply with Claude Code 2.1.335+ reserved-name rules that prohibit third-party plugin names starting with `claude-`, while keeping the `ifelseboyxx/claude-hud` repository and `claude-hud` marketplace unchanged.
- Includes the two-domain Git status display (`git:(branch =N ↑A↓B) Nf +X -Y`, narrow `git:(branch =N) Nf`), bounded untracked text line counting, neutralized repo-local Git filters/hooks, and hardened MCP stdio `EPIPE`/signal shutdown.

## [v0.1.0] - 2026-12-03

### Highlights

- Initial release of `claude-hud`: a zero-credential live terminal HUD for Claude Code's `statusLine`, showing model, effort, two-domain Git status (branch, merge conflicts `=N`, upstream `↑N↓N`, deduplicated changed file count `Nf`, and `+N -M` line counts including bounded untracked text files with narrow-pane degradation to `git:(branch) Nf`), duration, cost, context fill, plan quota, time to first token, prompt-cache anomaly alerts, and live tools, skills, MCP calls, agents and todos from the session transcript.
- Ships as a Claude Code plugin with a `/claude-hud:hud` skill for setup, preview, configuration and clean uninstall, plus a read-only `hud_status` MCP tool hardened against async `stdout` `EPIPE`, backpressured signal shutdown, and oversized frames.
- Standalone tracked `dist/` bundles with zero runtime dependencies, neutralized repo-local Git hooks/filters, four presets (`full`, `compact`, `minimal`, `zen`), and `unwire --purge` for zero-residue removal.

[Unreleased]: https://github.com/ifelseboyxx/claude-hud/compare/v0.2.1...HEAD
[v0.2.1]: https://github.com/ifelseboyxx/claude-hud/compare/v0.2.0...v0.2.1
[v0.2.0]: https://github.com/ifelseboyxx/claude-hud/compare/v0.1.5...v0.2.0
[v0.1.5]: https://github.com/ifelseboyxx/claude-hud/compare/v0.1.4...v0.1.5
[v0.1.4]: https://github.com/ifelseboyxx/claude-hud/compare/v0.1.3...v0.1.4
[v0.1.3]: https://github.com/ifelseboyxx/claude-hud/compare/v0.1.2...v0.1.3
[v0.1.2]: https://github.com/ifelseboyxx/claude-hud/compare/v0.1.1...v0.1.2
[v0.1.1]: https://github.com/ifelseboyxx/claude-hud/compare/v0.1.0...v0.1.1
[v0.1.0]: https://github.com/ifelseboyxx/claude-hud/releases/tag/v0.1.0
