import path from 'node:path';

import { NARROW_WIDTH } from '../domain/config.ts';
import { fmtDuration, fmtLatencyMs, fmtMoney, fmtPct, MS_PER_SEC } from '../domain/format.ts';
import { clampNum, isFiniteNum, nonEmptyStr } from '../domain/guards.ts';
import { type EffortTier, resolveModelIdentity } from '../domain/model.ts';
import { formatRemainingPct, resolveQuotaWindows } from '../domain/quota.ts';
import { sanitizeTerminalLabel } from '../domain/text.ts';
import type { GitStatusInfo, HudRenderInput, StdinData, TranscriptActivity } from '../domain/types.ts';
import {
  BOLD,
  BRIGHT_BLUE,
  BRIGHT_CYAN,
  BRIGHT_GREEN,
  BRIGHT_MAGENTA,
  BRIGHT_RED,
  BRIGHT_WHITE,
  BRIGHT_YELLOW,
  colorForRemainingPct,
  colorForUsedPct,
  CYAN,
  DOT_SEP,
  GRAY,
  GREEN,
  MAGENTA,
  RESET,
  SEP,
  YELLOW,
} from './ansi.ts';
import { formatCompactionTag, lineBudget, resolveCacheHitPct, resolveContext } from './context.ts';
import { fitParts, type Part } from './pack-line.ts';

const CACHE_GOOD_PCT = 80;
const FAST_TPS = 80;
const SLOW_TPS = 30;
const TTFT_GOOD_MS = 3_000;
const TTFT_WARN_MS = 8_000;
const TTFT_BAD_MS = 15_000;
/** Higher survives longer when the identity row has to drop segments to fit. */
const PRIORITY = {
  model: 100,
  git: 80,
  contextTail: 70,
  quotaTail: 60,
  contextCompaction: 55,
  duration: 50,
  badges: 40,
  cost: 30,
  perf: 20,
} as const;

const TIER_GLYPH: Readonly<Record<EffortTier, string>> = {
  low: '◔',
  medium: '◑',
  high: '◕',
  xhigh: '✦',
  max: '✦',
};

function tierStyle(tier: EffortTier): string {
  if (tier === 'xhigh' || tier === 'max') return `${BOLD}${BRIGHT_MAGENTA}`;
  if (tier === 'high') return YELLOW;
  if (tier === 'medium') return CYAN;
  return GRAY;
}

function formatModelSegment(data: StdinData, activity: TranscriptActivity | null): string {
  const { name, effort } = resolveModelIdentity(data, activity?.effort ?? null);
  if (name.length === 0) return '';
  const bracket = effort === 'xhigh' || effort === 'max' ? MAGENTA : GRAY;
  const nameToken = `${BRIGHT_CYAN}${BOLD}${name}${RESET}`;
  if (effort === null) return `${bracket}[${nameToken}${bracket}]${RESET}`;
  const style = tierStyle(effort);
  return `${bracket}[${nameToken} ${style}${TIER_GLYPH[effort]} ${effort}${RESET}${bracket}]${RESET}`;
}

function formatGitInnerSuffix(info: GitStatusInfo, isNarrow: boolean): string {
  const parts: string[] = [];
  if (info.conflicted > 0) parts.push(`${BRIGHT_RED}=${info.conflicted}`);
  if (!isNarrow) {
    const ab: string[] = [];
    if (info.ahead > 0) ab.push(`${BRIGHT_CYAN}↑${info.ahead}`);
    if (info.behind > 0) ab.push(`${BRIGHT_MAGENTA}↓${info.behind}`);
    if (ab.length > 0) parts.push(ab.join(''));
  }
  if (parts.length > 0) return ` ${parts.join(' ')}${RESET}`;
  return info.changedFiles === 0 && info.dirty ? `${BRIGHT_YELLOW}*` : '';
}

function formatGitSegment(data: StdinData, info: GitStatusInfo | null, termWidth: number): string {
  const dir = nonEmptyStr(data.workspace?.current_dir) ?? nonEmptyStr(data.cwd) ?? '';
  const dirName = dir.length > 0 ? sanitizeTerminalLabel(path.basename(dir.replace(/[\\/]+$/, ''))) : '';
  const items: string[] = [];
  if (dirName.length > 0) items.push(`${BRIGHT_BLUE}${BOLD}${dirName}${RESET}`);
  const branch = info !== null ? sanitizeTerminalLabel(info.branch) : '';
  if (info !== null && branch.length > 0) {
    const isNarrow = termWidth < NARROW_WIDTH;
    items.push(`${CYAN}git:(${GREEN}${branch}${formatGitInnerSuffix(info, isNarrow)}${CYAN})${RESET}`);
    if (info.changedFiles > 0) items.push(`${BRIGHT_YELLOW}${info.changedFiles}f${RESET}`);
    if (!isNarrow) {
      if (info.diffAdded > 0) items.push(`${GREEN}+${info.diffAdded}${RESET}`);
      if (info.diffDeleted > 0) items.push(`${BRIGHT_RED}-${info.diffDeleted}${RESET}`);
    }
  }
  return items.join(' ');
}

function formatBadges(activity: TranscriptActivity | null): string[] {
  const badges: string[] = [];
  const agents = activity?.agents ?? [];
  if (agents.length > 0) {
    const running = agents.filter((a) => a.status === 'running').length;
    badges.push(
      `${BRIGHT_MAGENTA}Agents ${running > 0 ? BRIGHT_YELLOW : GRAY}${running}${GRAY}/${agents.length}${RESET}`,
    );
  }
  const cacheDrop = activity?.cacheDropPp ?? null;
  if (cacheDrop !== null) badges.push(`${BOLD}${BRIGHT_RED}[! Cache -${cacheDrop}pp]${RESET}`);
  return badges;
}

function formatCostSegment(input: HudRenderInput): string {
  const usd = input.data.cost?.total_cost_usd;
  if (!isFiniteNum(usd) || usd < 0) return '';
  const compact = input.termWidth < NARROW_WIDTH;
  // Subscription sessions report an API-equivalent estimate, not a bill.
  const approx = input.data.rate_limits ? '~' : '';
  const cny = usd * input.config.usdToCnyRate;
  const { costCurrency } = input.config;
  const amount =
    costCurrency === 'cny'
      ? fmtMoney(cny, '¥', compact)
      : costCurrency === 'both'
        ? `${fmtMoney(usd, '$', compact)}${compact ? '/' : ' / '}${fmtMoney(cny, '¥', compact)}`
        : fmtMoney(usd, '$', compact);
  return `${GRAY}Cost ${BRIGHT_YELLOW}${approx}${amount}${RESET}`;
}

function ttftColor(ms: number): string {
  if (ms <= TTFT_GOOD_MS) return BRIGHT_GREEN;
  if (ms <= TTFT_WARN_MS) return BRIGHT_WHITE;
  return ms <= TTFT_BAD_MS ? BRIGHT_YELLOW : BRIGHT_RED;
}

function formatPerf(data: StdinData, activity: TranscriptActivity | null): string {
  const segs: string[] = [];
  const tps = activity?.decodeTokensPerSec ?? null;
  if (tps !== null) {
    const color = tps >= FAST_TPS ? BRIGHT_GREEN : tps < SLOW_TPS ? BRIGHT_YELLOW : BRIGHT_CYAN;
    segs.push(`${color}${tps.toFixed(1)}${RESET} ${GRAY}token/s${RESET}`);
  }
  const ttft = activity?.ttftMs ?? null;
  if (ttft !== null) segs.push(`${GRAY}TTFT ${ttftColor(ttft)}${fmtLatencyMs(ttft)}${RESET}`);
  const cache = resolveCacheHitPct(data, activity);
  if (cache !== null) {
    const anomaly = (activity?.cacheDropPp ?? null) !== null;
    // Red is reserved for an anomalous drop, so a merely low rate never reads as an alert.
    const color = anomaly ? BRIGHT_RED : cache >= CACHE_GOOD_PCT ? BRIGHT_GREEN : BRIGHT_YELLOW;
    segs.push(`${GRAY}Cache ${color}${Math.round(clampNum(cache, 0, 100))}%${anomaly ? '!' : ''}${RESET}`);
  }
  return segs.join(DOT_SEP);
}

/** `zen` folds context and 5h quota into the identity row when the usage row is off. */
function foldedUsageTails(input: HudRenderInput): Part[] {
  const { data, config, activity } = input;
  const tails: Part[] = [];
  const ctx = config.segments.context ? resolveContext(data, activity) : null;
  if (ctx !== null) {
    const cmpTag = formatCompactionTag(ctx.compactions);
    tails.push({
      text: `${GRAY}Ctx ${colorForUsedPct(ctx.pct)}${BOLD}${fmtPct(ctx.pct)}${RESET}`,
      priority: PRIORITY.contextTail,
      ...(cmpTag.length > 0 ? { suffix: { text: ` ${cmpTag}`, priority: PRIORITY.contextCompaction } } : {}),
    });
  }
  const fiveHour = config.segments.quota ? resolveQuotaWindows(data, input.nowMs / MS_PER_SEC)[0] : undefined;
  if (fiveHour !== undefined && fiveHour.label === '5h') {
    const bang = fiveHour.pace?.status === 'depleting' ? '!' : '';
    const pct = formatRemainingPct(fiveHour.remainingPct).text;
    tails.push({
      text: `${GRAY}5h ${colorForRemainingPct(fiveHour.remainingPct)}${pct}${bang}${RESET}`,
      priority: PRIORITY.quotaTail,
    });
  }
  return tails;
}

export function buildIdentityLine(input: HudRenderInput): string {
  const { data, config, activity } = input;
  const seg = config.segments;
  const parts: Part[] = [];
  if (seg.model) parts.push({ text: formatModelSegment(data, activity), priority: PRIORITY.model });
  if (seg.git) parts.push({ text: formatGitSegment(data, input.git, input.termWidth), priority: PRIORITY.git });
  if (!config.lines.includes('usage')) parts.push(...foldedUsageTails(input));
  const durationMs = data.cost?.total_duration_ms;
  if (seg.duration && isFiniteNum(durationMs) && durationMs > 0) {
    parts.push({
      text: `${GRAY}◷ ${BRIGHT_WHITE}${fmtDuration(durationMs / MS_PER_SEC)}${RESET}`,
      priority: PRIORITY.duration,
    });
  }
  if (seg.badges) parts.push(...formatBadges(activity).map((text) => ({ text, priority: PRIORITY.badges })));
  if (seg.cost) parts.push({ text: formatCostSegment(input), priority: PRIORITY.cost });
  if (seg.perf) parts.push({ text: formatPerf(data, activity), priority: PRIORITY.perf });
  return fitParts('', SEP, parts, lineBudget(input.termWidth));
}
