import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { errorMessage, getErrCode } from '../domain/guards.ts';

const DIR_MODE = 0o700;
const FILE_MODE = 0o600;

/** Writes via a sibling temp file + rename so concurrent readers never see a partial file. */
export function writeFileAtomic(filePath: string, content: string, mode: number = FILE_MODE): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: DIR_MODE });
  const tmp = `${filePath}.tmp.${process.pid}.${randomBytes(6).toString('hex')}`;
  try {
    fs.writeFileSync(tmp, content, { mode });
    fs.renameSync(tmp, filePath);
  } catch (error) {
    fs.rmSync(tmp, { force: true });
    throw error;
  }
}

/** Hot-path read: any failure (missing, unreadable, invalid JSON) is `null`. */
export function readJsonQuiet(filePath: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as unknown;
  } catch {
    return null;
  }
}

/** Write-path read: a missing file is `null`, but corrupt JSON throws so it is never overwritten. */
export function readJsonStrict(filePath: string): unknown {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(fs.readFileSync(filePath));
  } catch (error) {
    if (getErrCode(error) === 'ENOENT') return null;
    throw new Error(`Cannot read ${filePath}: ${errorMessage(error)}`);
  }
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    throw new Error(`Refusing to modify ${filePath}: invalid JSON (${errorMessage(error)})`);
  }
}

/** Returns `lstatSync` metadata or `null` when missing/unreadable. */
export function statLinkQuietSync(filePath: string): fs.Stats | null {
  try {
    return fs.lstatSync(filePath);
  } catch {
    return null;
  }
}

/** Fail-closed `realpathSync`: returns `null` if any segment cannot be resolved. */
export function realpathStrictSync(filePath: string): string | null {
  try {
    return fs.realpathSync(filePath);
  } catch {
    return null;
  }
}

/** Reads a regular non-symlink file up to `maxBytes` with symlink, FIFO, and TOCTOU guards; returns `null` otherwise. */
export function readRegularFileBounded(filePath: string, maxBytes: number): Buffer | null {
  const preStat = statLinkQuietSync(filePath);
  if (preStat === null || preStat.isSymbolicLink() || !preStat.isFile() || preStat.size > maxBytes) {
    return null;
  }
  let flags = fs.constants.O_RDONLY;
  if (process.platform !== 'win32') {
    if (typeof fs.constants.O_NOFOLLOW === 'number') flags |= fs.constants.O_NOFOLLOW;
    if (typeof fs.constants.O_NONBLOCK === 'number') flags |= fs.constants.O_NONBLOCK;
  }
  let fd: number | null = null;
  try {
    fd = fs.openSync(filePath, flags);
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.dev !== preStat.dev || stat.ino !== preStat.ino || stat.size > maxBytes) {
      return null;
    }
    if (stat.size === 0) return Buffer.alloc(0);
    const buf = Buffer.allocUnsafe(stat.size);
    let offset = 0;
    while (offset < stat.size) {
      const read = fs.readSync(fd, buf, offset, stat.size - offset, offset);
      if (read <= 0) break;
      offset += read;
    }
    return offset === stat.size ? buf : buf.subarray(0, offset);
  } catch {
    return null;
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // Ignore close errors on read-only handles.
      }
    }
  }
}
