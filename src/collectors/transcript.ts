import fs from 'node:fs';
import path from 'node:path';

import { isFiniteNum, isRecord } from '../domain/guards.ts';
import type { TranscriptActivity } from '../domain/types.ts';
import { readJsonQuiet, writeFileAtomic } from '../platform/atomic-fs.ts';
import { cacheKey } from '../platform/cache-key.ts';
import { isInside } from '../platform/paths.ts';
import {
  emptyParserState,
  PARSER_STATE_VERSION,
  type ParserState,
  toActivity,
  TranscriptParser,
} from './transcript-parser.ts';

const CHUNK_BYTES = 1 << 20;
const NEWLINE = 0x0a;

interface ScanCache {
  readonly v: number;
  readonly ino: number;
  readonly offset: number;
  readonly state: ParserState;
}

export interface TranscriptScanOptions {
  readonly transcriptPath: string;
  /** Claude config dir; transcripts outside it are ignored. */
  readonly trustedRoot: string;
  readonly cacheDir: string;
  readonly nowMs: number;
}

function cacheFileFor(cacheDir: string, realPath: string): string {
  return path.join(cacheDir, `transcript-${cacheKey(realPath)}.json`);
}

function loadCache(file: string, ino: number, size: number): ScanCache | null {
  const raw = readJsonQuiet(file);
  if (!isRecord(raw) || raw.v !== PARSER_STATE_VERSION || raw.ino !== ino) return null;
  const offset = raw.offset;
  const state = raw.state;
  if (!isFiniteNum(offset) || offset < 0 || offset > size || !isRecord(state)) return null;
  if (state.v !== PARSER_STATE_VERSION) return null;
  // Written only by this module; the version + shape checks above guard against foreign files.
  return { v: PARSER_STATE_VERSION, ino, offset, state: { ...emptyParserState(), ...(state as Partial<ParserState>) } };
}

/** Feeds complete lines in [offset, size) to the parser; returns the offset after the last newline. */
function scanFrom(fd: number, offset: number, size: number, parser: TranscriptParser): number {
  const buf = Buffer.alloc(CHUNK_BYTES);
  let carry: Buffer = Buffer.alloc(0);
  let pos = offset;
  let consumed = offset;
  while (pos < size) {
    const read = fs.readSync(fd, buf, 0, Math.min(CHUNK_BYTES, size - pos), pos);
    if (read <= 0) break;
    pos += read;
    const chunk = carry.length > 0 ? Buffer.concat([carry, buf.subarray(0, read)]) : buf.subarray(0, read);
    let start = 0;
    let nl = chunk.indexOf(NEWLINE, start);
    while (nl !== -1) {
      parser.line(chunk.toString('utf8', start, nl));
      consumed += nl + 1 - start;
      start = nl + 1;
      nl = chunk.indexOf(NEWLINE, start);
    }
    carry = Buffer.from(chunk.subarray(start));
  }
  return consumed;
}

/** Incremental, read-only transcript scan. Returns `null` when the transcript is unusable. */
export function collectTranscript(options: TranscriptScanOptions): TranscriptActivity | null {
  let realPath: string;
  let realRoot: string;
  try {
    realPath = fs.realpathSync(options.transcriptPath);
    realRoot = fs.realpathSync(options.trustedRoot);
  } catch {
    return null;
  }
  if (!isInside(realRoot, realPath) || !realPath.endsWith('.jsonl')) return null;

  let fd: number;
  try {
    fd = fs.openSync(realPath, 'r');
  } catch {
    return null;
  }
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) return null;
    const cacheFile = cacheFileFor(options.cacheDir, realPath);
    const cached = loadCache(cacheFile, stat.ino, stat.size);
    const parser = new TranscriptParser(cached?.state ?? emptyParserState(), options.nowMs);
    const start = cached?.offset ?? 0;
    const offset = scanFrom(fd, start, stat.size, parser);
    if (offset !== start || cached === null) {
      const next: ScanCache = { v: PARSER_STATE_VERSION, ino: stat.ino, offset, state: parser.state };
      try {
        writeFileAtomic(cacheFile, JSON.stringify(next));
      } catch {
        // Cache persistence is best-effort; the next tick rescans.
      }
    }
    return toActivity(parser.state);
  } finally {
    fs.closeSync(fd);
  }
}
