import { DEFAULT_TERM_WIDTH } from '../domain/config.ts';
import { isFiniteNum, sanitizeContextUsage } from '../domain/guards.ts';
import type { StdinData, TranscriptActivity } from '../domain/types.ts';
import { GRAY, RESET, YELLOW } from './ansi.ts';

/** Usable columns for one line; one column is kept free so the host never wraps. */
export function lineBudget(termWidth: number): number {
  return Math.max(20, Math.floor(isFiniteNum(termWidth) && termWidth > 0 ? termWidth : DEFAULT_TERM_WIDTH) - 1);
}

/**
 * Maximum rounding gap (in percentage points) between `used_percentage` and
 * `(current_usage / context_window_size) * 100` before treating the host
 * percentage as measured against a smaller auto-compact window.
 */
const COMPACT_WINDOW_GAP_PP = 1;

type ContextPctBasis = 'window' | 'compact';

export interface ContextDisplay {
  readonly pct: number;
  readonly used: number | null;
  /** The denominator `pct` is measured against: the model window, or under `compact` the estimated auto-compact window. */
  readonly size: number | null;
  readonly pctBasis: ContextPctBasis;
  readonly compactions: number;
}

function safeCompactionCount(value: number | undefined): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : 0;
}

export function formatCompactionTag(compactions: number): string {
  const count = safeCompactionCount(compactions);
  return count > 0 ? `${GRAY}cmp:${YELLOW}${count}${RESET}` : '';
}

/** Rounding half-width of the host's integer `used_percentage`. */
const HOST_PCT_ROUNDING_PP = 0.5;

/**
 * The host rounds `used_percentage` to an integer against an auto-compact window it never names, so
 * `used / pct` drifts by up to ±0.5/pct (±10% at 5%). Configured windows are round numbers (400K, 300K),
 * so the roundest value inside the interval the rounding allows is stable across renders where the raw
 * quotient is not. Compact basis guarantees `pct > 1`, keeping the upper bound finite.
 */
function estimateCompactWindow(hostUsed: number, pct: number, modelWindow: number): number {
  const lo = (hostUsed * 100) / (pct + HOST_PCT_ROUNDING_PP);
  const hi = Math.min(modelWindow, (hostUsed * 100) / (pct - HOST_PCT_ROUNDING_PP));
  for (let step = 10 ** Math.floor(Math.log10(hi)); step >= 1; step /= 10) {
    const candidate = Math.ceil(lo / step) * step;
    if (candidate <= hi) return candidate;
  }
  return Math.round(hi);
}

function validUsageTotals(data: StdinData): { readonly total: number; readonly cacheRead: number } | null {
  const u = sanitizeContextUsage(data.context_window?.current_usage);
  if (u === null) return null;
  const cacheRead = u.cache_read_input_tokens ?? 0;
  const total = (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + cacheRead;
  if (!isFiniteNum(total) || total <= 0) return null;
  return { total, cacheRead };
}

function exceedsCompactGap(pct: number, hostUsed: number, size: number): boolean {
  if (hostUsed >= size) return false;
  const lhs = pct * size - hostUsed * 100;
  const rhs = COMPACT_WINDOW_GAP_PP * size;
  if (isFiniteNum(lhs) && isFiniteNum(rhs)) return lhs > rhs;
  const windowPct = Math.min(100, (hostUsed / size) * 100);
  return pct - windowPct > COMPACT_WINDOW_GAP_PP;
}

/** Context fill: host percentage first, then host usage, then the transcript's last main-thread request. */
export function resolveContext(data: StdinData, activity: TranscriptActivity | null): ContextDisplay | null {
  const compactions = safeCompactionCount(activity?.compactions);
  const sizeRaw = data.context_window?.context_window_size;
  const size = isFiniteNum(sizeRaw) && sizeRaw > 0 ? sizeRaw : null;
  const hostUsed = validUsageTotals(data)?.total ?? null;
  const used = hostUsed ?? activity?.contextTokens ?? null;
  const hostPct = data.context_window?.used_percentage;
  if (isFiniteNum(hostPct)) {
    const pct = Math.max(0, Math.min(100, hostPct));
    const inRangeHostPct = hostPct >= 0 && hostPct <= 100;
    const pctBasis: ContextPctBasis =
      inRangeHostPct && hostUsed !== null && size !== null && exceedsCompactGap(pct, hostUsed, size)
        ? 'compact'
        : 'window';
    if (pctBasis === 'compact' && hostUsed !== null && size !== null) {
      return { pct, used: hostUsed, size: estimateCompactWindow(hostUsed, pct, size), pctBasis, compactions };
    }
    const inferredUsed = size !== null ? (pct / 100) * size : null;
    return {
      pct,
      used: used ?? (isFiniteNum(inferredUsed) ? inferredUsed : null),
      size,
      pctBasis,
      compactions,
    };
  }
  if (used !== null && size !== null) {
    return { pct: Math.min(100, (used / size) * 100), used, size, pctBasis: 'window', compactions };
  }
  // Before the first turn there is no usage yet; an empty bar is more honest than hiding the row.
  if (size !== null) return { pct: 0, used: 0, size, pctBasis: 'window', compactions };
  return null;
}

/** Prompt-cache hit rate of the latest request. */
export function resolveCacheHitPct(data: StdinData, activity: TranscriptActivity | null): number | null {
  const u = validUsageTotals(data);
  if (u !== null) {
    return (u.cacheRead / u.total) * 100;
  }
  return activity?.cacheHitPct ?? null;
}
