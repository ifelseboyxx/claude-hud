import { fmtCountdown, fmtPct, fmtTokens } from '../domain/format.ts';
import { formatRemainingPct, type QuotaWindow, resolveQuotaWindows, URGENT_QUOTA_ETA_SEC } from '../domain/quota.ts';
import type { HudRenderInput } from '../domain/types.ts';
import {
  BOLD,
  BRIGHT_RED,
  BRIGHT_WHITE,
  BRIGHT_YELLOW,
  colorForRemainingPct,
  colorForUsedPct,
  GRAY,
  renderBar,
  RESET,
  SEP,
  SUB_SEP,
  truncateToWidth,
  visibleLen,
} from './ansi.ts';
import { formatCompactionTag, lineBudget, resolveContext } from './context.ts';

interface QuotaDetail {
  readonly reset: boolean;
  readonly eta: boolean;
}

function formatContext(input: HudRenderInput, withCapacity: boolean, withCompaction: boolean): string {
  const ctx = resolveContext(input.data, input.activity);
  if (ctx === null) return '';
  const pct = `${colorForUsedPct(ctx.pct)}${BOLD}${fmtPct(ctx.pct)}${RESET}`;
  const [basis, approx] = ctx.pctBasis === 'compact' ? ['compact ', '~'] : ['', ''];
  const cap =
    withCapacity && ctx.used !== null && ctx.size !== null
      ? ` ${GRAY}${basis}(${fmtTokens(ctx.used)}/${approx}${fmtTokens(ctx.size)})${RESET}`
      : '';
  const cmpTag = withCompaction ? formatCompactionTag(ctx.compactions) : '';
  const cmp = cmpTag.length > 0 ? ` ${cmpTag}` : '';
  return `${GRAY}Context ${renderBar(ctx.pct)} ${pct}${cap}${cmp}`;
}

function formatQuotaWindow(w: QuotaWindow, detail: QuotaDetail): string {
  const { text, isFull } = formatRemainingPct(w.remainingPct);
  let pctText = text;
  let eta = '';
  const depleting = w.pace?.status === 'depleting' || w.pace?.status === 'depleted';
  if (depleting && w.pace !== null) {
    const etaSec = w.pace.etaToZeroSec;
    if (detail.eta && detail.reset && etaSec !== null && w.remainingSec !== null && etaSec > 0) {
      const urgent = etaSec < URGENT_QUOTA_ETA_SEC || etaSec < 0.5 * w.remainingSec;
      eta = ` · ${urgent ? BRIGHT_RED : BRIGHT_YELLOW}~0% ${fmtCountdown(etaSec)}${GRAY}`;
    } else {
      pctText = `${pctText}!`;
    }
  }
  const reset = w.expired
    ? ` ${GRAY}(reset)${RESET}`
    : detail.reset && !isFull && w.remainingSec !== null && w.remainingSec > 0
      ? ` ${GRAY}(${fmtCountdown(w.remainingSec)}${eta})${RESET}`
      : '';
  return `${BRIGHT_WHITE}${w.label}: ${colorForRemainingPct(w.remainingPct)}${pctText}${RESET} ${GRAY}left${RESET}${reset}`;
}

export function buildUsageLine(input: HudRenderInput): string {
  const { config } = input;
  const budget = lineBudget(input.termWidth);
  const windows = config.segments.quota ? resolveQuotaWindows(input.data, input.nowMs / 1000) : [];
  const [primary, secondary] = windows;
  const full: QuotaDetail = { reset: true, eta: true };
  const steps: ReadonlyArray<{
    readonly cap: boolean;
    readonly cmp: boolean;
    readonly q1: QuotaDetail | null;
    readonly q2: QuotaDetail | null;
  }> = [
    { cap: true, cmp: true, q1: full, q2: full },
    { cap: true, cmp: true, q1: full, q2: { reset: true, eta: false } },
    { cap: false, cmp: true, q1: full, q2: { reset: true, eta: false } },
    { cap: false, cmp: true, q1: full, q2: { reset: false, eta: false } },
    { cap: false, cmp: false, q1: full, q2: { reset: false, eta: false } },
    { cap: false, cmp: false, q1: full, q2: null },
    { cap: false, cmp: false, q1: { reset: false, eta: false }, q2: null },
  ];

  let line = '';
  for (const step of steps) {
    const items: string[] = [];
    if (config.segments.context) {
      const ctx = formatContext(input, step.cap, step.cmp);
      if (ctx.length > 0) items.push(ctx);
    }
    const quotas: string[] = [];
    if (primary && step.q1) quotas.push(formatQuotaWindow(primary, step.q1));
    if (secondary && step.q2) quotas.push(formatQuotaWindow(secondary, step.q2));
    if (quotas.length > 0) items.push(quotas.join(SUB_SEP));
    line = items.join(SEP);
    if (visibleLen(line) <= budget) return line;
  }
  return truncateToWidth(line, budget);
}
