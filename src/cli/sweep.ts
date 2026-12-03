import fs from 'node:fs';
import path from 'node:path';

export interface HudHome {
  readonly cacheDir: string;
  readonly configDir: string;
  /** StatusLine backup inside `cacheDir`; the only copy of a previous statusLine, so kept unless purging. */
  readonly backupPath: string;
}

const HUD_DIR_NAME = 'claude-hud';

function assertOwnedDir(dir: string): void {
  // Only ever delete inside the HUD's own `claude-hud` directories, never a parent a bad env var pointed at.
  if (path.basename(dir) !== HUD_DIR_NAME) throw new Error(`Refusing to remove ${dir}: not a claude-hud directory`);
}

function removeEntries(dir: string, keep: ReadonlySet<string>): boolean {
  assertOwnedDir(dir);
  if (!fs.existsSync(dir)) return false;
  let removedAny = false;
  for (const name of fs.readdirSync(dir)) {
    if (keep.has(path.join(dir, name))) continue;
    fs.rmSync(path.join(dir, name), { recursive: true, force: true });
    removedAny = true;
  }
  if (fs.readdirSync(dir).length === 0) fs.rmdirSync(dir);
  return removedAny;
}

/** Removes transient caches (frames, git and transcript caches); `purge` also removes the config and backup. */
export function sweepHudHome(home: HudHome, purge: boolean): string[] {
  const removed: string[] = [];
  const keep = new Set(purge ? [] : [home.backupPath]);
  if (removeEntries(home.cacheDir, keep)) removed.push(home.cacheDir);
  if (purge && removeEntries(home.configDir, keep)) removed.push(home.configDir);
  return removed;
}
