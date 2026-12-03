import {
  type HudConfig,
  isCostCurrency,
  isLineId,
  isPresetId,
  isSegmentId,
  LINE_IDS,
  type LineId,
  PRESET_IDS,
  resolveConfig,
  SEGMENT_IDS,
} from '../domain/config.ts';
import { isRecord } from '../domain/guards.ts';
import { readJsonStrict, writeFileAtomic } from '../platform/atomic-fs.ts';

export interface ConfigureRequest {
  readonly preset?: string;
  readonly enable: readonly string[];
  readonly disable: readonly string[];
  readonly set: readonly string[];
  readonly reset: boolean;
}

const NUMERIC_KEYS = ['usdToCnyRate', 'maxAgentChips'] as const;

function canonicalOrder(lines: readonly LineId[]): LineId[] {
  return LINE_IDS.filter((id) => lines.includes(id));
}

function applyToggle(next: Record<string, unknown>, effective: HudConfig, id: string, on: boolean): void {
  if (isLineId(id)) {
    const lines = Array.isArray(next.lines) ? next.lines.filter(isLineId) : [...effective.lines];
    const updated = on ? (lines.includes(id) ? lines : canonicalOrder([...lines, id])) : lines.filter((l) => l !== id);
    next.lines = updated;
    return;
  }
  if (isSegmentId(id)) {
    next.segments = { ...(isRecord(next.segments) ? next.segments : {}), [id]: on };
    return;
  }
  throw new Error(
    `Unknown line or segment "${id}". Lines: ${LINE_IDS.join(', ')}. Segments: ${SEGMENT_IDS.join(', ')}`,
  );
}

function applySet(next: Record<string, unknown>, assignment: string): void {
  const eq = assignment.indexOf('=');
  const key = assignment.slice(0, eq).trim();
  const value = assignment.slice(eq + 1).trim();
  if (eq <= 0 || value.length === 0) throw new Error(`Expected key=value, got "${assignment}"`);
  if (key === 'costCurrency') {
    if (!isCostCurrency(value)) throw new Error('costCurrency must be usd, cny or both');
    next.costCurrency = value;
    return;
  }
  if ((NUMERIC_KEYS as readonly string[]).includes(key)) {
    const num = Number(value);
    if (!Number.isFinite(num)) throw new Error(`${key} must be a number`);
    next[key] = num;
    return;
  }
  throw new Error(`Unknown key "${key}". Settable: costCurrency, ${NUMERIC_KEYS.join(', ')}`);
}

/** Applies a configure request to the stored config file and returns the new effective config. */
export function configureHud(configPath: string, request: ConfigureRequest): HudConfig {
  const stored = request.reset ? null : readJsonStrict(configPath);
  if (stored !== null && !isRecord(stored)) throw new Error(`Refusing to modify ${configPath}: not a JSON object`);
  let next: Record<string, unknown> = { ...stored };

  if (request.preset !== undefined) {
    if (!isPresetId(request.preset))
      throw new Error(`Unknown preset "${request.preset}". Presets: ${PRESET_IDS.join(', ')}`);
    // Switching preset discards line/segment overrides layered on the previous one.
    const { lines: _lines, segments: _segments, ...rest } = next;
    next = { ...rest, preset: request.preset };
  }
  for (const id of request.enable) applyToggle(next, resolveConfig(next), id, true);
  for (const id of request.disable) applyToggle(next, resolveConfig(next), id, false);
  for (const assignment of request.set) applySet(next, assignment);

  const effective = resolveConfig(next);
  for (const key of NUMERIC_KEYS) {
    if (key in next && next[key] !== effective[key]) throw new Error(`${key} is out of range`);
  }
  writeFileAtomic(configPath, `${JSON.stringify(next, null, 2)}\n`);
  return effective;
}
