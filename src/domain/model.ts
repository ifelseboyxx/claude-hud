import { nonEmptyStr } from './guards.ts';
import { sanitizeTerminalLabel } from './text.ts';
import type { StdinData } from './types.ts';

const EFFORT_TIERS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export type EffortTier = (typeof EFFORT_TIERS)[number];

export interface ModelIdentity {
  readonly name: string;
  readonly effort: EffortTier | null;
}

const CLAUDE_ID_RE = /^claude-([a-z]+)-(\d+)-(\d+)/;
const MAX_NAME_LEN = 32;

function titleCase(word: string): string {
  return word.length > 0 ? `${word[0]?.toUpperCase() ?? ''}${word.slice(1)}` : word;
}

/** `Claude Opus 5.5 (1M context)` -> `Opus 5.5 1M`; falls back to a prettified model id. */
export function shortModelName(data: StdinData): string {
  const display = nonEmptyStr(data.model?.display_name);
  if (display !== undefined) {
    const cleaned = sanitizeTerminalLabel(display)
      .replace(/^claude\s+/i, '')
      .replace(/\(([^)]*?)\s*context\)/i, '$1')
      .replace(/\s+/g, ' ')
      .trim();
    if (cleaned.length > 0) return cleaned.slice(0, MAX_NAME_LEN);
  }
  const id = sanitizeTerminalLabel(nonEmptyStr(data.model?.id) ?? '');
  const match = CLAUDE_ID_RE.exec(id);
  if (match) return `${titleCase(match[1] ?? '')} ${match[2]}.${match[3]}`;
  return id.slice(0, MAX_NAME_LEN);
}

export function normalizeEffort(raw: unknown): EffortTier | null {
  const value = nonEmptyStr(raw)?.trim().toLowerCase();
  if (value === undefined) return null;
  if (value === 'ultracode' || value === 'ultra') return 'max';
  return (EFFORT_TIERS as readonly string[]).includes(value) ? (value as EffortTier) : null;
}

/** stdin effort wins; the transcript's per-turn effort fills in for older hosts. */
export function resolveModelIdentity(data: StdinData, transcriptEffort: string | null): ModelIdentity {
  return {
    name: shortModelName(data),
    effort: normalizeEffort(data.effort?.level) ?? normalizeEffort(transcriptEffort),
  };
}
