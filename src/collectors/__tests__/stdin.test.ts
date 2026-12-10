import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { parseStdin } from '../stdin.ts';

void describe('parseStdin', () => {
  void it('drops negative current_usage token fields while preserving valid counts', () => {
    const validParsed = parseStdin(
      JSON.stringify({
        context_window: {
          context_window_size: 1_000_000,
          current_usage: { input_tokens: 200_000, cache_read_input_tokens: 100_000 },
          used_percentage: 60,
        },
      }),
    );
    assert.deepEqual(validParsed.context_window?.current_usage, {
      input_tokens: 200_000,
      output_tokens: undefined,
      cache_creation_input_tokens: undefined,
      cache_read_input_tokens: 100_000,
    });

    const malformedParsed = parseStdin(
      JSON.stringify({
        context_window: {
          context_window_size: 1_000_000,
          current_usage: { input_tokens: 500_000, cache_read_input_tokens: -400_000 },
          used_percentage: 50,
        },
      }),
    );
    assert.equal(malformedParsed.context_window?.current_usage, null);
  });

  void it('drops current_usage when finite token fields overflow to Infinity when summed', () => {
    const overflowParsed = parseStdin(
      JSON.stringify({
        context_window: {
          context_window_size: 1_000_000,
          current_usage: { input_tokens: 1e308, cache_read_input_tokens: 1e308 },
          used_percentage: 50,
        },
      }),
    );
    assert.equal(overflowParsed.context_window?.current_usage, null);
  });
});
