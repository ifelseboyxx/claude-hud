import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { emptyParserState, toActivity, TranscriptParser } from '../transcript-parser.ts';

const T0 = Date.parse('2026-12-03T10:00:00.000Z');
const MODEL = 'claude-opus-5-5';

function at(ms: number): string {
  return new Date(T0 + ms).toISOString();
}

function userPrompt(ms: number, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({ type: 'user', timestamp: at(ms), message: { content: 'go' }, ...extra });
}

interface BlockOptions {
  readonly id: string;
  readonly ms: number;
  readonly kind: 'thinking' | 'tool_use' | 'text';
  readonly index: number;
  readonly streamMs?: number;
  readonly outputTokens?: number;
}

/** One content block of a streamed response, logged when the block finishes. */
function block(opts: BlockOptions): string {
  const timing =
    opts.streamMs === undefined
      ? {}
      : opts.kind === 'thinking'
        ? { thinkingDurationMs: opts.streamMs }
        : { toolInputStreamMs: opts.streamMs };
  return JSON.stringify({
    type: 'assistant',
    timestamp: at(opts.ms),
    apiBlockIndex: opts.index,
    ...timing,
    message: { id: opts.id, content: [{ type: opts.kind }], usage: { output_tokens: opts.outputTokens ?? 1 } },
  });
}

function firstBlock(id: string, ms: number, kind: BlockOptions['kind'], streamMs?: number): string {
  return block(streamMs === undefined ? { id, ms, kind, index: 0 } : { id, ms, kind, index: 0, streamMs });
}

/** One finished request: `total` prompt tokens, `hitPct` of them read from cache. */
function request(id: string, ms: number, total: number, hitPct: number, model: string = MODEL): string {
  const read = Math.round((total * hitPct) / 100);
  return JSON.stringify({
    type: 'assistant',
    timestamp: at(ms),
    message: { id, model, usage: { input_tokens: total - read, cache_read_input_tokens: read, output_tokens: 10 } },
  });
}

function parse(lines: readonly string[]): ReturnType<typeof toActivity> {
  const parser = new TranscriptParser(emptyParserState(), T0 + 3_600_000);
  for (const line of lines) parser.line(line);
  return toActivity(parser.state);
}

void describe('time to first token', () => {
  void it('subtracts the first block stream time from its log time, measured from the latest user entry', () => {
    assert.equal(parse([userPrompt(0), firstBlock('m1', 5_000, 'thinking', 3_800)]).ttftMs, 1_200);
    assert.equal(parse([userPrompt(0), userPrompt(2_000), firstBlock('m1', 5_000, 'tool_use', 2_200)]).ttftMs, 800);
  });

  void it('measures each response once, ignoring its later blocks and sidechain entries', () => {
    const base = [userPrompt(0), firstBlock('m1', 5_000, 'thinking', 3_800)];
    const laterBlock = block({ id: 'm1', ms: 6_000, kind: 'tool_use', index: 1, streamMs: 10 });
    assert.equal(parse([...base, laterBlock]).ttftMs, 1_200);
    const sidechain = JSON.stringify({ ...JSON.parse(firstBlock('s1', 9_000, 'thinking', 10)), isSidechain: true });
    assert.equal(parse([...base, userPrompt(8_000, { isSidechain: true }), sidechain]).ttftMs, 1_200);
  });

  void it('clears instead of showing a stale value when a response opens with text or the result is negative', () => {
    const base = [userPrompt(0), firstBlock('m1', 5_000, 'thinking', 3_800)];
    assert.equal(parse([...base, userPrompt(10_000), firstBlock('m2', 12_000, 'text')]).ttftMs, null);
    assert.equal(parse([userPrompt(4_000), firstBlock('m1', 5_000, 'thinking', 3_800)]).ttftMs, null);
  });
});

void describe('decode speed', () => {
  void it('divides the latest response output by first token to last block', () => {
    const activity = parse([
      userPrompt(0),
      block({ id: 'm1', ms: 3_000, kind: 'thinking', index: 0, streamMs: 2_000, outputTokens: 50 }),
      block({ id: 'm1', ms: 5_000, kind: 'tool_use', index: 1, streamMs: 1_500, outputTokens: 400 }),
    ]);
    // First token at 1s, last block at 5s: 400 tokens over 4s.
    assert.equal(activity.decodeTokensPerSec, 100);
  });

  void it('needs a measurable first token and a long enough sample', () => {
    assert.equal(
      parse([block({ id: 'm1', ms: 3_000, kind: 'text', index: 0, outputTokens: 400 })]).decodeTokensPerSec,
      null,
    );
    const tooShort = block({ id: 'm1', ms: 3_000, kind: 'thinking', index: 0, streamMs: 100, outputTokens: 400 });
    assert.equal(parse([tooShort]).decodeTokensPerSec, null);
  });
});

void describe('prompt-cache anomaly', () => {
  void it('flags a large same-model drop between consecutive requests', () => {
    // Positive control: a steady hit rate is not an anomaly.
    assert.equal(parse([request('m1', 0, 50_000, 95), request('m2', 30_000, 52_000, 94)]).cacheDropPp, null);
    assert.equal(parse([request('m1', 0, 50_000, 95), request('m2', 30_000, 52_000, 10)]).cacheDropPp, 85);
  });

  void it('treats repeated content blocks of one request as the same sample', () => {
    const lines = [request('m1', 0, 50_000, 95), request('m2', 30_000, 52_000, 10), request('m2', 31_000, 52_000, 10)];
    assert.equal(parse(lines).cacheDropPp, 85);
  });

  void it('does not flag small prompts, model switches, idle expiry, or a compaction in between', () => {
    assert.equal(parse([request('m1', 0, 5_000, 95), request('m2', 30_000, 5_200, 10)]).cacheDropPp, null);
    assert.equal(parse([request('m1', 0, 50_000, 95), request('m2', 30_000, 52_000, 10, 'other')]).cacheDropPp, null);
    assert.equal(parse([request('m1', 0, 50_000, 95), request('m2', 6 * 60_000, 52_000, 10)]).cacheDropPp, null);
    const compact = JSON.stringify({ type: 'system', subtype: 'compact_boundary', compactMetadata: { postTokens: 9 } });
    assert.equal(parse([request('m1', 0, 50_000, 95), compact, request('m2', 30_000, 52_000, 10)]).cacheDropPp, null);
  });
});
