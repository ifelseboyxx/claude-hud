import { clampNum, isFiniteNum } from './guards.ts';
import type { RateLimitWindow, StdinData } from './types.ts';

const WINDOW_5H_SEC = 18_000;
const WINDOW_7D_SEC = 604_800;
const MAX_VALID_EPOCH_SEC = 10_000_000_000;
const SETTLING_MIN_USED_FRACTION = 0.1;
const IMMEDIATE_WARN_USED_FRACTION = 0.5;
const DEPLETING_PROJECTION_THRESHOLD = 1.05;
const FULL_QUOTA_PCT_THRESHOLD = 99.995;

export const URGENT_QUOTA_ETA_SEC = 1_800;

interface WindowSpec {
  readonly label: '5h' | '7d';
  readonly windowSec: number;
  // Early-window burn rates are noisy; elapsed time is floored and short windows are "settling".
  readonly floorSec: number;
  readonly settlingSec: number;
}

const SPEC_5H: WindowSpec = { label: '5h', windowSec: WINDOW_5H_SEC, floorSec: 1_800, settlingSec: 900 };
const SPEC_7D: WindowSpec = { label: '7d', windowSec: WINDOW_7D_SEC, floorSec: 43_200, settlingSec: 21_600 };

export type QuotaPaceStatus = 'settling' | 'on_track' | 'depleting' | 'depleted';

export interface QuotaPace {
  readonly status: QuotaPaceStatus;
  readonly etaToZeroSec: number | null;
}

export interface QuotaWindow {
  readonly label: '5h' | '7d';
  readonly remainingPct: number;
  readonly remainingSec: number | null;
  readonly expired: boolean;
  readonly pace: QuotaPace | null;
}

function computePace(usedPct: number, spec: WindowSpec, remainingSec: number | null): QuotaPace | null {
  if (!isFiniteNum(remainingSec) || remainingSec <= 0 || remainingSec >= spec.windowSec) return null;
  const used = clampNum(usedPct / 100, 0, 1);
  if (used <= 0) return null;
  if (used >= 1) return { status: 'depleted', etaToZeroSec: 0 };

  const elapsedSec = spec.windowSec - remainingSec;
  const burnPerSec = used / Math.max(elapsedSec, spec.floorSec);
  const projectedEndUsed = used + burnPerSec * remainingSec;
  const etaToZeroSec = projectedEndUsed > 1 ? Math.round((1 - used) / burnPerSec) : null;
  const settling =
    used < IMMEDIATE_WARN_USED_FRACTION && (elapsedSec < spec.settlingSec || used < SETTLING_MIN_USED_FRACTION);
  const status: QuotaPaceStatus = settling
    ? 'settling'
    : projectedEndUsed >= DEPLETING_PROJECTION_THRESHOLD
      ? 'depleting'
      : 'on_track';
  return { status, etaToZeroSec };
}

function resolveWindow(raw: RateLimitWindow | null | undefined, spec: WindowSpec, nowSec: number): QuotaWindow | null {
  const usedPct = raw?.used_percentage;
  if (!isFiniteNum(usedPct)) return null;
  const resetsAt = raw?.resets_at;
  const resetSec = isFiniteNum(resetsAt) && resetsAt > 0 && resetsAt <= MAX_VALID_EPOCH_SEC ? resetsAt : null;
  const expired = resetSec !== null && resetSec <= nowSec;
  const remainingSec = resetSec === null ? null : expired ? 0 : Math.floor(resetSec - nowSec);
  const clampedUsed = clampNum(usedPct, 0, 100);
  return {
    label: spec.label,
    remainingPct: expired ? 100 : 100 - clampedUsed,
    remainingSec,
    expired,
    pace: expired ? null : computePace(clampedUsed, spec, remainingSec),
  };
}

/** Subscription 5h / 7d windows; empty on API-key plans where Claude Code omits rate_limits. */
export function resolveQuotaWindows(data: StdinData, nowSec: number): QuotaWindow[] {
  const limits = data.rate_limits;
  return [resolveWindow(limits?.five_hour, SPEC_5H, nowSec), resolveWindow(limits?.seven_day, SPEC_7D, nowSec)].filter(
    (w): w is QuotaWindow => w !== null,
  );
}

export function formatRemainingPct(pct: number): { readonly text: string; readonly isFull: boolean } {
  const clamped = clampNum(pct, 0, 100);
  if (clamped >= FULL_QUOTA_PCT_THRESHOLD) return { text: '100%', isFull: true };
  if (clamped >= 99) return { text: '99%', isFull: false };
  if (clamped > 0 && clamped < 1) return { text: '<1%', isFull: false };
  return { text: `${Math.round(clamped)}%`, isFull: false };
}
