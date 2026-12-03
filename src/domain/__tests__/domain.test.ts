import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { resolveConfig } from '../config.ts';
import { fmtCountdown, fmtDuration, fmtLatencyMs, fmtTokens } from '../format.ts';
import { normalizeEffort, shortModelName } from '../model.ts';
import { formatRemainingPct, resolveQuotaWindows } from '../quota.ts';
import { sanitizeTerminalLabel } from '../text.ts';

const NOW_SEC = 1_800_000_000;

void describe('quota pace', () => {
  void it('flags a window projected to run out before reset', () => {
    const [w] = resolveQuotaWindows(
      { rate_limits: { five_hour: { used_percentage: 80, resets_at: NOW_SEC + 2 * 3600 } } },
      NOW_SEC,
    );
    assert.equal(w?.remainingPct, 20);
    assert.equal(w?.pace?.status, 'depleting');
    // 80% in 3h -> 20% left lasts 45m.
    assert.equal(w?.pace?.etaToZeroSec, 2700);
  });

  void it('stays settling early in a window and resets expired windows to 100%', () => {
    const [early] = resolveQuotaWindows(
      { rate_limits: { five_hour: { used_percentage: 5, resets_at: NOW_SEC + 4.9 * 3600 } } },
      NOW_SEC,
    );
    assert.equal(early?.pace?.status, 'settling');
    const [expired] = resolveQuotaWindows(
      { rate_limits: { seven_day: { used_percentage: 90, resets_at: NOW_SEC - 10 } } },
      NOW_SEC,
    );
    assert.deepEqual([expired?.label, expired?.remainingPct, expired?.expired], ['7d', 100, true]);
  });

  void it('formats edge percentages honestly', () => {
    assert.equal(formatRemainingPct(100).text, '100%');
    assert.equal(formatRemainingPct(99.4).text, '99%');
    assert.equal(formatRemainingPct(0.3).text, '<1%');
  });
});

void describe('formatting', () => {
  void it('formats durations, countdowns and token counts', () => {
    assert.deepEqual([fmtDuration(45), fmtDuration(720), fmtDuration(3900)], ['45s', '12m', '1h 5m']);
    assert.deepEqual([fmtCountdown(600), fmtCountdown(11_640), fmtCountdown(367_200)], ['10m', '3h14m', '4d6h']);
    assert.deepEqual(
      [fmtTokens(812), fmtTokens(68_006), fmtTokens(1_000_000), fmtTokens(1_500_000)],
      ['812', '68k', '1M', '1.5M'],
    );
  });
});

void describe('model identity', () => {
  void it('shortens display names and falls back to the model id', () => {
    assert.equal(shortModelName({ model: { display_name: 'Claude Opus 5.5 (1M context)' } }), 'Opus 5.5 1M');
    assert.equal(shortModelName({ model: { id: 'claude-sonnet-5-5' } }), 'Sonnet 5.5');
    assert.equal(normalizeEffort('XHigh'), 'xhigh');
    assert.equal(normalizeEffort('turbo'), null);
  });
});

void describe('config', () => {
  void it('drops invalid values and keeps valid overrides', () => {
    const config = resolveConfig({
      preset: 'compact',
      lines: ['identity', 'bogus', 'identity', 'todos'],
      segments: { cost: false, nope: true },
      costCurrency: 'eur',
      maxAgentChips: 99,
    });
    assert.equal(config.preset, 'compact');
    assert.deepEqual(config.lines, ['identity', 'todos']);
    assert.equal(config.segments.cost, false);
    assert.equal(config.costCurrency, 'usd');
    assert.equal(config.maxAgentChips, 8);
    assert.equal(resolveConfig('garbage').preset, 'full');
  });
});

void describe('sanitizeTerminalLabel', () => {
  void it('strips CSI, OSC, C1 and bidi controls', () => {
    const esc = String.fromCharCode(0x1b);
    const raw = `a${esc}[31mb${esc}]8;;http://evil${esc}\\c‮d\u009b2Je\n f`;
    assert.equal(sanitizeTerminalLabel(raw), 'abcde f');
  });
});

void describe('fmtLatencyMs', () => {
  void it('formats milliseconds, seconds, and minutes compactly', () => {
    assert.deepEqual([0.2, 831, 1_000, 1_640, 59_900, 125_000].map(fmtLatencyMs), [
      '1ms',
      '831ms',
      '1s',
      '1.6s',
      '59.9s',
      '2m5s',
    ]);
  });
});
