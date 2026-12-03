# Changelog

All notable changes to `claude-hud` are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [v0.1.0] - 2026-12-03

### Highlights

- Initial release of `claude-hud`: a zero-credential live terminal HUD for Claude Code's `statusLine`, showing model, effort, two-domain Git status (branch, merge conflicts `=N`, upstream `↑N↓N`, deduplicated changed file count `Nf`, and `+N -M` line counts including bounded untracked text files with narrow-pane degradation to `git:(branch) Nf`), duration, cost, context fill, plan quota, time to first token, prompt-cache anomaly alerts, and live tools, skills, MCP calls, agents and todos from the session transcript.
- Ships as a Claude Code plugin with a `/claude-hud:hud` skill for setup, preview, configuration and clean uninstall, plus a read-only `hud_status` MCP tool hardened against async `stdout` `EPIPE`, backpressured signal shutdown, and oversized frames.
- Standalone tracked `dist/` bundles with zero runtime dependencies, neutralized repo-local Git hooks/filters, four presets (`full`, `compact`, `minimal`, `zen`), and `unwire --purge` for zero-residue removal.

[v0.1.0]: https://github.com/ifelseboyxx/claude-hud/releases/tag/v0.1.0
