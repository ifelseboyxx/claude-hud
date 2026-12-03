import { DEFAULT_TERM_WIDTH } from '../domain/config.ts';

type Env = Readonly<Record<string, string | undefined>>;

// Claude Code pads the status line by two columns on each side.
const HOST_PADDING_COLS = 4;
const MIN_TERM_WIDTH = 20;

/** `CLAUDE_HUD_WIDTH` wins, then the host's `COLUMNS` minus its padding, then the TTY, then the default. */
export function resolveTermWidth(env: Env, ttyColumns: number | undefined): number {
  const override = Number.parseInt(env.CLAUDE_HUD_WIDTH ?? '', 10);
  if (override > 0) return override;
  const columns = Number.parseInt(env.COLUMNS ?? '', 10);
  if (columns > 0) return Math.max(MIN_TERM_WIDTH, columns - HOST_PADDING_COLS);
  return ttyColumns !== undefined && ttyColumns > 0 ? ttyColumns : DEFAULT_TERM_WIDTH;
}

export function colorEnabled(env: Env): boolean {
  return env.NO_COLOR === undefined && env.TERM !== 'dumb';
}
