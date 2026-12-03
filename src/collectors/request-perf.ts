import { MS_PER_SEC } from '../domain/format.ts';
import { isFiniteNum, isRecord, nonEmptyStr, posInt } from '../domain/guards.ts';

const CACHE_ANOMALY_MIN_INPUT_TOKENS = 10_000;
const CACHE_ANOMALY_DROP_PP = 25;
// Default prompt-cache TTL; a drop after a longer pause is expiry, not an anomaly.
const CACHE_ANOMALY_MAX_IDLE_MS = 5 * 60 * 1000;
const DECODE_MIN_DURATION_MS = 200;
const DECODE_MIN_TOKENS = 16;

/** One main-thread API request's prompt, deduplicated by message id. */
export interface RequestSample {
  readonly id: string;
  readonly inputTokens: number;
  readonly hitPct: number;
  readonly model: string | null;
  readonly atMs: number;
}

/** Streaming timeline of the latest main-thread response. */
interface ResponseStream {
  readonly id: string;
  /** `null` when the response opens with a text block, which carries no stream time. */
  readonly firstTokenMs: number | null;
  lastBlockMs: number;
  outputTokens: number;
}

/** JSON-serializable per-request telemetry, part of the persisted parser state. */
export interface RequestPerfState {
  /** Latest main-thread user entry (prompt or tool result); the next request starts here. */
  requestStartMs: number | null;
  ttftMs: number | null;
  stream: ResponseStream | null;
  last: RequestSample | null;
  prev: RequestSample | null;
}

export function emptyRequestPerf(): RequestPerfState {
  return { requestStartMs: null, ttftMs: null, stream: null, last: null, prev: null };
}

/**
 * Claude Code logs each content block once it finishes streaming, with the block's own stream time
 * (`thinkingDurationMs` / `toolInputStreamMs`), so the first block's log time minus that is the first token.
 */
function firstTokenMs(entry: Record<string, unknown>, message: Record<string, unknown>, atMs: number): number | null {
  if (entry.apiBlockIndex !== 0 || !Array.isArray(message.content)) return null;
  const first: unknown = message.content[0];
  if (!isRecord(first)) return null;
  const streamMs =
    first.type === 'thinking'
      ? entry.thinkingDurationMs
      : first.type === 'tool_use'
        ? entry.toolInputStreamMs
        : undefined;
  return isFiniteNum(streamMs) && streamMs >= 0 ? atMs - streamMs : null;
}

/** Folds one main-thread content block into the latest response's TTFT and decode timeline. */
export function recordResponseBlock(
  perf: RequestPerfState,
  entry: Record<string, unknown>,
  message: Record<string, unknown>,
  atMs: number,
): void {
  const id = nonEmptyStr(message.id);
  if (id === undefined) return;
  if (perf.stream?.id !== id) {
    const firstMs = firstTokenMs(entry, message, atMs);
    const start = perf.requestStartMs;
    perf.ttftMs = firstMs !== null && start !== null && firstMs >= start ? firstMs - start : null;
    perf.stream = { id, firstTokenMs: firstMs, lastBlockMs: atMs, outputTokens: 0 };
  }
  perf.stream.lastBlockMs = atMs;
  const usage = isRecord(message.usage) ? message.usage : null;
  // Every block of a response repeats its usage; the largest output count is the latest.
  if (usage) perf.stream.outputTokens = Math.max(perf.stream.outputTokens, posInt(usage.output_tokens));
}

export function recordRequest(perf: RequestPerfState, sample: RequestSample): void {
  if (perf.last?.id === sample.id) {
    perf.last = sample;
    return;
  }
  perf.prev = perf.last;
  perf.last = sample;
}

/** A compaction rewrites the prompt, so the next request legitimately misses the cache. */
export function resetRequestBaseline(perf: RequestPerfState): void {
  perf.last = null;
  perf.prev = null;
}

/** Decode speed of the latest response: output tokens over first token to last block. */
export function decodeTokensPerSec(perf: RequestPerfState): number | null {
  const stream = perf.stream;
  if (stream === null || stream.firstTokenMs === null) return null;
  const durationMs = stream.lastBlockMs - stream.firstTokenMs;
  if (durationMs < DECODE_MIN_DURATION_MS || stream.outputTokens < DECODE_MIN_TOKENS) return null;
  return stream.outputTokens / (durationMs / MS_PER_SEC);
}

/**
 * Percentage-point drop in prompt-cache hits between consecutive same-model requests, when it is large,
 * both prompts are big enough to be cached, and the gap is within the cache TTL; otherwise `null`.
 */
export function cacheAnomalyDropPp(perf: RequestPerfState): number | null {
  const { last, prev } = perf;
  if (last === null || prev === null) return null;
  if (last.inputTokens < CACHE_ANOMALY_MIN_INPUT_TOKENS || prev.inputTokens < CACHE_ANOMALY_MIN_INPUT_TOKENS) {
    return null;
  }
  if (last.model === null || last.model !== prev.model) return null;
  const idleMs = last.atMs - prev.atMs;
  if (idleMs < 0 || idleMs > CACHE_ANOMALY_MAX_IDLE_MS) return null;
  const drop = prev.hitPct - last.hitPct;
  return drop > CACHE_ANOMALY_DROP_PP ? Math.round(drop) : null;
}
