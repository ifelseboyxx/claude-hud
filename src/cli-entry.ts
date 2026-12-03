#!/usr/bin/env node
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { configureHud } from './cli/configure.ts';
import { runPreview } from './cli/preview.ts';
import { sweepHudHome } from './cli/sweep.ts';
import { ownedEntryPath, unwireStatusLine, type WireTarget, wireStatusLine } from './cli/wire.ts';
import { readHudConfig } from './collectors/config-store.ts';
import { isPresetId, PRESET_IDS } from './domain/config.ts';
import { errorMessage, isRecord } from './domain/guards.ts';
import { readJsonQuiet } from './platform/atomic-fs.ts';
import { claudeSettingsPath, hudCacheDir, hudConfigDir, hudConfigPath } from './platform/paths.ts';
import { colorEnabled, resolveTermWidth } from './platform/terminal.ts';

const HELP = `claude-hud — live statusline HUD for Claude Code

Usage:
  claude-hud preview [--preset <p> | --all] [--width <n>] [--live] [--no-color]
  claude-hud configure [<preset>] [--enable a,b] [--disable a,b] [--set key=value] [--reset] [--show]
  claude-hud wire        Point Claude Code's statusLine at this HUD (backs up a foreign one)
  claude-hud unwire [--purge]
                         Restore the backed-up statusLine (only if the current one is ours) and
                         remove caches; --purge also removes the config
  claude-hud status      Show wiring and config locations

Presets: ${PRESET_IDS.join(', ')}`;

/** The HUD entry next to this CLI: `dist/hud.mjs` when bundled, `src/hud-entry.ts` when run from source. */
function hudEntryPath(): string {
  const self = fileURLToPath(import.meta.url);
  return path.join(path.dirname(self), self.endsWith('.mjs') ? 'hud.mjs' : 'hud-entry.ts');
}

function wireTarget(env: NodeJS.ProcessEnv): WireTarget {
  return {
    settingsPath: claudeSettingsPath(env),
    backupPath: path.join(hudCacheDir(env), 'statusline-backup.json'),
    nodePath: process.execPath,
    entryPath: hudEntryPath(),
  };
}

function describeStatusLine(statusLine: unknown, entryPath: string): string {
  if (statusLine === undefined) return 'not set';
  const owned = ownedEntryPath(statusLine);
  if (owned === null) return 'foreign';
  if (owned === entryPath) return 'claude-hud (this install)';
  const stale = existsSync(owned) ? '' : ', missing: run wire again';
  return `claude-hud (other install: ${owned}${stale})`;
}

function splitList(values: readonly string[] | undefined): string[] {
  return (values ?? [])
    .flatMap((v) => v.split(','))
    .map((v) => v.trim())
    .filter((v) => v.length > 0);
}

const WIDTH_FLAG_RE = /^\d+$/;

/** `--width` must be a positive integer; a typo is an error rather than a silently ignored flag. */
function parseWidthFlag(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  const width = WIDTH_FLAG_RE.test(raw) ? Number(raw) : 0;
  if (width <= 0) throw new Error(`--width must be a positive integer (got "${raw}")`);
  return width;
}

function preview(args: readonly string[], env: NodeJS.ProcessEnv): string {
  const { values } = parseArgs({
    args: [...args],
    options: {
      preset: { type: 'string' },
      all: { type: 'boolean', default: false },
      width: { type: 'string' },
      live: { type: 'boolean', default: false },
      'no-color': { type: 'boolean', default: false },
    },
  });
  const preset = values.preset ?? null;
  if (preset !== null && !isPresetId(preset)) throw new Error(`Unknown preset "${preset}"`);
  const width = parseWidthFlag(values.width);
  return runPreview({
    preset,
    all: values.all,
    live: values.live,
    width,
    fallbackWidth: resolveTermWidth({}, process.stdout.columns),
    color: !values['no-color'] && colorEnabled(env),
    env,
    nowMs: Date.now(),
  });
}

function configure(args: readonly string[], env: NodeJS.ProcessEnv): string {
  const { values, positionals } = parseArgs({
    args: [...args],
    allowPositionals: true,
    options: {
      enable: { type: 'string', multiple: true },
      disable: { type: 'string', multiple: true },
      set: { type: 'string', multiple: true },
      reset: { type: 'boolean', default: false },
      show: { type: 'boolean', default: false },
    },
  });
  const changing =
    positionals.length > 0 ||
    values.reset ||
    (values.enable ?? []).length + (values.disable ?? []).length + (values.set ?? []).length > 0;
  const config = changing
    ? configureHud(hudConfigPath(env), {
        preset: positionals[0],
        enable: splitList(values.enable),
        disable: splitList(values.disable),
        set: values.set ?? [],
        reset: values.reset,
      })
    : readHudConfig(env);
  return `${hudConfigPath(env)}\n${JSON.stringify(config, null, 2)}`;
}

function unwire(args: readonly string[], env: NodeJS.ProcessEnv): string {
  const { values } = parseArgs({ args: [...args], options: { purge: { type: 'boolean', default: false } } });
  const target = wireTarget(env);
  const outcome = unwireStatusLine(target);
  const lines = [`statusLine ${outcome}: ${claudeSettingsPath(env)}`];
  if (outcome === 'not-owned') {
    // A foreign statusLine is active; the backup may still be needed to restore ours later.
    lines.push('Hud Home left untouched because the active statusLine is not claude-hud.');
    return lines.join('\n');
  }
  const home = { cacheDir: hudCacheDir(env), configDir: hudConfigDir(env), backupPath: target.backupPath };
  const removed = sweepHudHome(home, values.purge);
  for (const dir of removed) lines.push(`removed: ${dir}`);
  return lines.join('\n');
}

function status(env: NodeJS.ProcessEnv): string {
  const target = wireTarget(env);
  const settings = readJsonQuiet(target.settingsPath);
  const statusLine = isRecord(settings) ? settings.statusLine : undefined;
  return [
    `statusLine: ${describeStatusLine(statusLine, target.entryPath)}`,
    `settings:   ${target.settingsPath}`,
    `entry:      ${target.entryPath}`,
    `config:     ${hudConfigPath(env)} (preset ${readHudConfig(env).preset})`,
    `cache:      ${hudCacheDir(env)}`,
  ].join('\n');
}

function run(argv: readonly string[], env: NodeJS.ProcessEnv): string {
  const [command, ...rest] = argv;
  switch (command) {
    case 'preview':
      return preview(rest, env);
    case 'configure':
      return configure(rest, env);
    case 'wire':
      return `statusLine ${wireStatusLine(wireTarget(env))}: ${claudeSettingsPath(env)}`;
    case 'unwire':
      return unwire(rest, env);
    case 'status':
      return status(env);
    case undefined:
    case 'help':
    case '--help':
    case '-h':
      return HELP;
    default:
      throw new Error(`Unknown command "${command}"\n\n${HELP}`);
  }
}

try {
  process.stdout.write(`${run(process.argv.slice(2), process.env)}\n`);
} catch (error) {
  process.stderr.write(`claude-hud: ${errorMessage(error)}\n`);
  process.exitCode = 1;
}
