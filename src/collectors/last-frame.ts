import fs from 'node:fs';
import path from 'node:path';

import { isFiniteNum, isRecord } from '../domain/guards.ts';
import { readJsonQuiet, writeFileAtomic } from '../platform/atomic-fs.ts';
import { cacheKey } from '../platform/cache-key.ts';
import { hudCacheDir, toComparePath } from '../platform/paths.ts';

const FRAMES_DIR = 'frames';

type Env = NodeJS.ProcessEnv;

/** The latest raw statusLine payload of one project, the width it was rendered at, and when. */
export interface LastFrame {
  readonly stdin: string;
  readonly termWidth: number;
  readonly atMs: number;
}

function framesDir(env: Env): string {
  return path.join(hudCacheDir(env), FRAMES_DIR);
}

function framePath(projectDir: string, env: Env): string {
  return path.join(framesDir(env), `${cacheKey(toComparePath(projectDir))}.json`);
}

function parseFrame(raw: unknown): LastFrame | null {
  if (!isRecord(raw) || typeof raw.stdin !== 'string' || !isFiniteNum(raw.termWidth) || !isFiniteNum(raw.atMs)) {
    return null;
  }
  return { stdin: raw.stdin, termWidth: raw.termWidth, atMs: raw.atMs };
}

/** Keeps the latest host payload per project for `preview --live` and the MCP `hud_status` tool. */
export function rememberFrame(frame: LastFrame, projectDir: string, env: Env): void {
  try {
    writeFileAtomic(framePath(projectDir, env), JSON.stringify(frame));
  } catch {
    // Best-effort: a missing frame only disables the live preview and the MCP tool.
  }
}

export function readProjectFrame(projectDir: string, env: Env): LastFrame | null {
  return parseFrame(readJsonQuiet(framePath(projectDir, env)));
}

/** The most recently rendered frame across all projects. */
export function readLatestFrame(env: Env): LastFrame | null {
  let entries: string[];
  try {
    entries = fs.readdirSync(framesDir(env)).filter((name) => name.endsWith('.json'));
  } catch {
    return null;
  }
  let latest: LastFrame | null = null;
  for (const name of entries) {
    const frame = parseFrame(readJsonQuiet(path.join(framesDir(env), name)));
    if (frame !== null && (latest === null || frame.atMs > latest.atMs)) latest = frame;
  }
  return latest;
}
