# Security Policy

`claude-hud` is built around four security red lines enforced at runtime and statically in `pnpm verify`.

## Security Guarantees

1. **Zero credential contact and zero network**:
   - `src/` is statically fenced (`AST-01`, `AST-02`) against importing network modules (`node:http`, `node:http2`, `node:https`, `node:net`, `node:tls`, `node:dgram`, `node:dns`, `undici`), calling `fetch` or `WebSocket`, and spawning OS keychain binaries (`security`, `secret-tool`, `cmdkey`).
   - It never references Claude Code credentials or account state: `.credentials.json`, `.claude.json`, `history.jsonl`, `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `CLAUDE_CODE_OAUTH_TOKEN`, `apiKeyHelper`, `api.anthropic.com` or `claude.ai`.
   - Quota, cost and context come only from the JSON Claude Code pipes to the status line. Runtime `dependencies` and `optionalDependencies` are empty (`PKG-01`), and SQLite is never loaded (`AST-04`).
2. **Read-only Claude Config Dir**:
   - Config and caches live in Hud Home (`~/.config/claude-hud`, `~/.cache/claude-hud`), `0o700` directories and `0o600` files written atomically.
   - Transcripts are only read when they resolve inside the Claude Config Dir. Git respects host global/system gitconfig and XDG ignore files while running with `--no-optional-locks`, `safe.bareRepository=explicit`, `core.fsmonitor=false`, an empty hooks path, no external diff/textconv drivers, and bounded two-phase neutralization of configured `filter.*`/`diff.*` commands (concurrent external gitconfig mutations between probe and comparison are an accepted boundary).
3. **Single, ownership-checked settings writer**:
   - Only `src/cli/wire.ts` mutates `settings.json` (`AST-03`), and only its `statusLine` key. A foreign `statusLine` is backed up before replacement; corrupt JSON is refused and left untouched.
   - `unwire` removes a `statusLine` only when it runs a claude-hud entry point, and deletes the backup only after the restore is on disk.
   - The MCP server is read-only (`readOnlyHint: true`), needs no environment variables, and only re-renders a stored Frame.
4. **Terminal hardening**:
   - Model-written transcript text is stripped of ANSI/OSC/DCS escapes, C0/C1 controls, and bidi or zero-width spoofing code points before rendering (`src/domain/text.ts`).
   - The transcript parser keeps only counters, tool names, short targets and labels; prompts, tool output and file contents are never cached.

## Reporting a Vulnerability

Please open a private GitHub Security Advisory on `ifelseboyxx/claude-hud` (or contact the maintainer privately) with:

- Affected version and OS / Node.js / Claude Code versions.
- Minimal reproduction steps or fixture payload.
- Impact assessment against the four security boundaries above.

Do not include credentials, `settings.json` secrets, or private session transcripts in issue reports.
