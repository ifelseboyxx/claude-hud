import os from 'node:os';
import path from 'node:path';

type Env = Readonly<Record<string, string | undefined>>;

function expandHome(dir: string): string {
  if (dir === '~') return os.homedir();
  return dir.startsWith('~/') ? path.join(os.homedir(), dir.slice(2)) : dir;
}

/** Claude Code config dir (`CLAUDE_CONFIG_DIR` or `~/.claude`); the HUD only reads from it, except `wire`. */
export function claudeConfigDir(env: Env = process.env): string {
  const fromEnv = env.CLAUDE_CONFIG_DIR?.trim();
  return fromEnv ? path.resolve(expandHome(fromEnv)) : path.join(os.homedir(), '.claude');
}

export function claudeSettingsPath(env: Env = process.env): string {
  return path.join(claudeConfigDir(env), 'settings.json');
}

/** Hud Home config dir, kept outside Claude's own directory. */
export function hudConfigDir(env: Env = process.env): string {
  const base = env.XDG_CONFIG_HOME?.trim() || path.join(os.homedir(), '.config');
  return path.join(base, 'claude-hud');
}

export function hudConfigPath(env: Env = process.env): string {
  return path.join(hudConfigDir(env), 'config.json');
}

export function hudCacheDir(env: Env = process.env): string {
  const base = env.XDG_CACHE_HOME?.trim() || path.join(os.homedir(), '.cache');
  return path.join(base, 'claude-hud');
}

/** Where dispatchers of other agents publish Agent Progress files; the HUD only reads it. */
export function agentProgressDir(env: Env = process.env): string {
  const explicit = env.AGENT_PROGRESS_DIR?.trim();
  if (explicit) return path.resolve(expandHome(explicit));
  return path.join(expandHome(env.XDG_STATE_HOME?.trim() || '~/.local/state'), 'agent-progress');
}

/** True when `target` resolves inside `root` (both already absolute). */
export function isInside(root: string, target: string): boolean {
  const rel = path.relative(root, target);
  return rel.length > 0 && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

/** Case-folds on case-insensitive default filesystems (macOS, Windows) so prefix checks cannot be bypassed. */
export function toComparePath(p: string): string {
  return process.platform === 'win32' || process.platform === 'darwin'
    ? path.resolve(p).toLowerCase()
    : path.resolve(p);
}

export function isSameOrDescendantPath(ancestorPath: string, candidatePath: string): boolean {
  return ancestorPath === candidatePath || isInside(ancestorPath, candidatePath);
}
