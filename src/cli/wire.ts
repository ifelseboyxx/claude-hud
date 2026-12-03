import fs from 'node:fs';

import { isRecord, nonEmptyStr } from '../domain/guards.ts';
import { readJsonStrict, writeFileAtomic } from '../platform/atomic-fs.ts';

export interface WireTarget {
  readonly settingsPath: string;
  readonly backupPath: string;
  readonly nodePath: string;
  readonly entryPath: string;
}

export type WireOutcome = 'wired' | 'updated' | 'unchanged';
export type UnwireOutcome = 'restored' | 'removed' | 'not-owned' | 'not-wired';

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export function buildStatusLineCommand(nodePath: string, entryPath: string): string {
  return `${shellQuote(nodePath)} ${shellQuote(entryPath)}`;
}

// Exactly the shape `buildStatusLineCommand` writes: '<node>' '<.../(claude-hud|terminal-hud)/.../(dist/hud.mjs|src/hud-entry.ts)>'.
const OWNED_COMMAND_RE =
  /^'(?:[^']|'\\'')+' '(?:[^']|'\\'')*[\\/](?:claude-hud|terminal-hud)[\\/](?:[^']|'\\'')*(?:dist[\\/]hud\.mjs|src[\\/]hud-entry\.ts)'$/;

/**
 * The HUD entry a statusLine command runs when `wire` wrote it from any claude-hud install, so plugin upgrades
 * replace instead of backing up; otherwise `null`.
 */
export function ownedEntryPath(value: unknown): string | null {
  if (!isRecord(value)) return null;
  const command = nonEmptyStr(value.command);
  if (command === undefined || !OWNED_COMMAND_RE.test(command)) return null;
  const quotedEntry = command.slice(command.indexOf("' '") + 2);
  return quotedEntry.slice(1, -1).replace(/'\\''/g, "'");
}

function readSettings(settingsPath: string): Record<string, unknown> {
  const raw = readJsonStrict(settingsPath);
  if (raw === null) return {};
  if (!isRecord(raw)) throw new Error(`Refusing to modify ${settingsPath}: top level is not a JSON object`);
  return raw;
}

function writeSettings(settingsPath: string, settings: Record<string, unknown>): void {
  let mode = 0o600;
  try {
    mode = fs.statSync(settingsPath).mode & 0o777;
  } catch {
    // New file keeps the private default.
  }
  writeFileAtomic(settingsPath, `${JSON.stringify(settings, null, 2)}\n`, mode);
}

/** Points Claude Code's statusLine at this HUD, backing up any foreign statusLine first. */
export function wireStatusLine(target: WireTarget): WireOutcome {
  const settings = readSettings(target.settingsPath);
  const current = settings.statusLine;
  const command = buildStatusLineCommand(target.nodePath, target.entryPath);
  const owned = ownedEntryPath(current) !== null;
  if (owned && isRecord(current) && current.command === command) return 'unchanged';
  if (current !== undefined && !owned) {
    writeFileAtomic(target.backupPath, `${JSON.stringify({ statusLine: current }, null, 2)}\n`);
  }
  settings.statusLine = { type: 'command', command };
  writeSettings(target.settingsPath, settings);
  return owned ? 'updated' : 'wired';
}

/** Restores the backed-up statusLine (or removes ours); never touches a statusLine it does not own. */
export function unwireStatusLine(target: WireTarget): UnwireOutcome {
  const settings = readSettings(target.settingsPath);
  if (settings.statusLine === undefined) return 'not-wired';
  if (ownedEntryPath(settings.statusLine) === null) return 'not-owned';
  const backup = readJsonStrict(target.backupPath);
  const previous = isRecord(backup) ? backup.statusLine : undefined;
  if (previous !== undefined) settings.statusLine = previous;
  else delete settings.statusLine;
  writeSettings(target.settingsPath, settings);
  // Only drop the backup once the restore is safely on disk.
  fs.rmSync(target.backupPath, { force: true });
  return previous !== undefined ? 'restored' : 'removed';
}
