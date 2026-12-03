import { DEFAULT_TERM_WIDTH } from '../domain/config.ts';
import { isFiniteNum } from '../domain/guards.ts';
import type { StdinData, TranscriptActivity } from '../domain/types.ts';

/** Usable columns for one line; one column is kept free so the host never wraps. */
export function lineBudget(termWidth: number): number {
  return Math.max(20, Math.floor(isFiniteNum(termWidth) && termWidth > 0 ? termWidth : DEFAULT_TERM_WIDTH) - 1);
}

export interface ContextDisplay {
  readonly pct: number;
  readonly used: number | null;
  readonly size: number | null;
}

function sumUsage(data: StdinData): number | null {
  const u = data.context_window?.current_usage;
  if (!u) return null;
  const total = (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
  return total > 0 ? total : null;
}

/** Context fill: host percentage first, then host usage, then the transcript's last main-thread request. */
export function resolveContext(data: StdinData, activity: TranscriptActivity | null): ContextDisplay | null {
  const sizeRaw = data.context_window?.context_window_size;
  const size = isFiniteNum(sizeRaw) && sizeRaw > 0 ? sizeRaw : null;
  const used = sumUsage(data) ?? activity?.contextTokens ?? null;
  const hostPct = data.context_window?.used_percentage;
  if (isFiniteNum(hostPct)) {
    const pct = Math.max(0, Math.min(100, hostPct));
    return { pct, used: used ?? (size !== null ? (pct / 100) * size : null), size };
  }
  if (used !== null && size !== null) return { pct: Math.min(100, (used / size) * 100), used, size };
  // Before the first turn there is no usage yet; an empty bar is more honest than hiding the row.
  if (size !== null) return { pct: 0, used: 0, size };
  return null;
}

/** Prompt-cache hit rate of the latest request. */
export function resolveCacheHitPct(data: StdinData, activity: TranscriptActivity | null): number | null {
  const u = data.context_window?.current_usage;
  if (u) {
    const read = u.cache_read_input_tokens ?? 0;
    const total = (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + read;
    if (total > 0) return (read / total) * 100;
  }
  return activity?.cacheHitPct ?? null;
}
