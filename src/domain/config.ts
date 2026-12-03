import { isFiniteNum, isRecord } from './guards.ts';

export const LINE_IDS = ['identity', 'usage', 'activity', 'tools', 'skills', 'mcps', 'agents', 'todos'] as const;
export type LineId = (typeof LINE_IDS)[number];

export const SEGMENT_IDS = ['model', 'git', 'duration', 'badges', 'cost', 'perf', 'context', 'quota'] as const;
export type SegmentId = (typeof SEGMENT_IDS)[number];
export type Segments = Readonly<Record<SegmentId, boolean>>;

export const PRESET_IDS = ['full', 'compact', 'minimal', 'zen'] as const;
export type PresetId = (typeof PRESET_IDS)[number];

export const COST_CURRENCIES = ['usd', 'cny', 'both'] as const;
export type CostCurrency = (typeof COST_CURRENCIES)[number];

export interface HudConfig {
  readonly preset: PresetId;
  readonly lines: readonly LineId[];
  readonly segments: Segments;
  readonly costCurrency: CostCurrency;
  readonly usdToCnyRate: number;
  readonly maxAgentChips: number;
}

/** Fallback width when neither the host nor the terminal reports one. */
export const DEFAULT_TERM_WIDTH = 120;

/** Below this width git flags, context capacity and secondary quota degrade. */
export const NARROW_WIDTH = 100;

const ALL_SEGMENTS: Segments = {
  model: true,
  git: true,
  duration: true,
  badges: true,
  cost: true,
  perf: true,
  context: true,
  quota: true,
};

const CORE_SEGMENTS: Segments = {
  ...ALL_SEGMENTS,
  duration: false,
  badges: false,
  cost: false,
  perf: false,
};

export interface PresetSpec {
  readonly lines: readonly LineId[];
  readonly segments: Segments;
}

export const PRESETS: Readonly<Record<PresetId, PresetSpec>> = {
  full: { lines: ['identity', 'usage', 'tools', 'skills', 'mcps', 'agents', 'todos'], segments: ALL_SEGMENTS },
  compact: { lines: ['identity', 'usage', 'activity'], segments: ALL_SEGMENTS },
  minimal: { lines: ['identity', 'usage'], segments: CORE_SEGMENTS },
  zen: { lines: ['identity'], segments: CORE_SEGMENTS },
};

const DEFAULT_USD_TO_CNY = 7.25;
const DEFAULT_MAX_AGENT_CHIPS = 8;
const MAX_AGENT_CHIPS_LIMIT = 20;

export function defaultConfig(preset: PresetId = 'full'): HudConfig {
  const spec = PRESETS[preset];
  return {
    preset,
    lines: spec.lines,
    segments: spec.segments,
    costCurrency: 'usd',
    usdToCnyRate: DEFAULT_USD_TO_CNY,
    maxAgentChips: DEFAULT_MAX_AGENT_CHIPS,
  };
}

function isOneOf<T extends string>(options: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && (options as readonly string[]).includes(value);
}

export function isLineId(value: unknown): value is LineId {
  return isOneOf(LINE_IDS, value);
}

export function isSegmentId(value: unknown): value is SegmentId {
  return isOneOf(SEGMENT_IDS, value);
}

export function isPresetId(value: unknown): value is PresetId {
  return isOneOf(PRESET_IDS, value);
}

export function isCostCurrency(value: unknown): value is CostCurrency {
  return isOneOf(COST_CURRENCIES, value);
}

/** Tolerant parse: unknown keys and invalid values fall back to the preset defaults. */
export function resolveConfig(raw: unknown): HudConfig {
  if (!isRecord(raw)) return defaultConfig();
  const base = defaultConfig(isPresetId(raw.preset) ? raw.preset : 'full');

  const lines = Array.isArray(raw.lines) ? [...new Set(raw.lines.filter(isLineId))] : base.lines;

  const segments: Record<SegmentId, boolean> = { ...base.segments };
  if (isRecord(raw.segments)) {
    for (const [key, value] of Object.entries(raw.segments)) {
      if (isSegmentId(key) && typeof value === 'boolean') segments[key] = value;
    }
  }

  const rate = raw.usdToCnyRate;
  const chips = raw.maxAgentChips;
  return {
    preset: base.preset,
    lines,
    segments,
    costCurrency: isCostCurrency(raw.costCurrency) ? raw.costCurrency : base.costCurrency,
    usdToCnyRate: isFiniteNum(rate) && rate >= 0.01 && rate <= 1000 ? rate : base.usdToCnyRate,
    maxAgentChips:
      isFiniteNum(chips) && Number.isInteger(chips) && chips >= 0 && chips <= MAX_AGENT_CHIPS_LIMIT
        ? chips
        : base.maxAgentChips,
  };
}
