import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { defaultConfig, PRESET_IDS } from '../../domain/config.ts';
import type { StdinData, TranscriptActivity } from '../../domain/types.ts';
import { stripAnsi, visibleLen } from '../ansi.ts';
import { lineBudget, resolveCacheHitPct } from '../context.ts';
import { formatHud } from '../format-hud.ts';
import { previewFixture } from '../preview-fixture.ts';

const NOW = Date.parse('2026-12-03T10:00:00.000Z');

function render(preset: (typeof PRESET_IDS)[number], termWidth: number, color = true): string[] {
  const fixture = previewFixture(NOW);
  return formatHud({ ...fixture, config: defaultConfig(preset), termWidth, nowMs: NOW }, { color });
}

function renderContextOnly(
  contextWindow: NonNullable<StdinData['context_window']>,
  options: { preset?: (typeof PRESET_IDS)[number]; activity?: TranscriptActivity | null; termWidth?: number } = {},
): string[] {
  return formatHud(
    {
      data: { model: { id: 'claude-opus-5-5', display_name: 'Opus 5.5' }, context_window: contextWindow },
      config: defaultConfig(options.preset ?? 'full'),
      activity: options.activity ?? null,
      git: null,
      termWidth: options.termWidth ?? 120,
      nowMs: NOW,
    },
    { color: false },
  );
}

void describe('formatHud', () => {
  void it('never exceeds the line budget for any preset or width', () => {
    for (const preset of PRESET_IDS) {
      for (let width = 40; width <= 220; width += 7) {
        for (const line of render(preset, width)) {
          assert.ok(
            visibleLen(line) <= lineBudget(width),
            `${preset}@${width}: ${visibleLen(line)} cols > ${lineBudget(width)}: ${stripAnsi(line)}`,
          );
        }
      }
    }
  });

  void it('renders the full layout with every module at a wide width', () => {
    const lines = render('full', 200, false);
    assert.equal(lines.length, 7);
    assert.match(lines[0] ?? '', /^\[Opus 5\.5 ✦ xhigh\] │ claude-hud git:\(main ↑1\) 6f \+503 -149 │ ◷ 47m/);
    assert.match(lines[0] ?? '', /118\.4 token\/s · TTFT 1\.6s · Cache 94%$/);
    assert.equal(
      lines[1],
      'Context ███░░░░░░░ 34% (68k/200k) │ 5h: 76% left (3h15m) | 7d: 42% left (4d7h · ~0% 1d23h)',
    );
    assert.match(lines[2] ?? '', /^ {2}◐ Bash: pnpm verify \| ✓ Read ×14/);
    assert.match(lines[5] ?? '', /^ {2}◐ Agents \(1\/2\): ◐ Explore/);
    assert.equal(lines[6], '  ▸ Wire statusLine with backup (2/4)');
  });

  void it('marks an anomalous prompt-cache drop on the capsule and as a badge', () => {
    const fixture = previewFixture(NOW);
    const activity = fixture.activity === null ? null : { ...fixture.activity, cacheDropPp: 62 };
    const [identity] = formatHud(
      { ...fixture, activity, config: defaultConfig('full'), termWidth: 220, nowMs: NOW },
      { color: false },
    );
    assert.match(identity ?? '', /\[! Cache -62pp\]/);
    assert.match(identity ?? '', /Cache 94%!$/);
  });

  void it('degrades git and quota detail on narrow panes instead of wrapping', () => {
    const [identity, usage] = render('full', 80, false);
    assert.match(identity ?? '', /git:\(main\) 6f/);
    assert.doesNotMatch(identity ?? '', /\+503/);
    assert.doesNotMatch(usage ?? '', /~0%/);
  });

  void it('surfaces merge conflicts in both wide and narrow git views and stays quiet when clean', () => {
    const fixture = previewFixture(NOW);
    const conflictedGit = { ...fixture.git, conflicted: 2 };
    const [wideConflict] = formatHud(
      { ...fixture, git: conflictedGit, config: defaultConfig('full'), termWidth: 200, nowMs: NOW },
      { color: false },
    );
    const [narrowConflict] = formatHud(
      { ...fixture, git: conflictedGit, config: defaultConfig('full'), termWidth: 80, nowMs: NOW },
      { color: false },
    );
    assert.match(wideConflict ?? '', /claude-hud git:\(main =2 ↑1\) 6f \+503 -149/);
    assert.match(narrowConflict ?? '', /claude-hud git:\(main =2\) 6f/);

    const cleanGit = {
      ...fixture.git,
      dirty: false,
      changedFiles: 0,
      staged: 0,
      modified: 0,
      untracked: 0,
      stash: 0,
      ahead: 0,
      diffAdded: 0,
      diffDeleted: 0,
    };
    const [cleanLine] = formatHud(
      { ...fixture, git: cleanGit, config: defaultConfig('full'), termWidth: 200, nowMs: NOW },
      { color: false },
    );
    assert.match(cleanLine ?? '', /claude-hud git:\(main\) │/);
  });

  void it('folds context and 5h quota into the single zen row', () => {
    const lines = render('zen', 160, false);
    assert.equal(lines.length, 1);
    assert.match(lines[0] ?? '', /Ctx 34% │ 5h 76%$/);
  });

  void it('emits no escape sequences when color is off', () => {
    for (const line of render('full', 120, false)) assert.doesNotMatch(line, new RegExp(String.fromCharCode(0x1b)));
  });

  void it('stays quiet without a transcript or git and shows an empty context bar before the first turn', () => {
    const lines = formatHud(
      {
        data: { model: { display_name: 'Claude Sonnet 5.5' }, context_window: { context_window_size: 200_000 } },
        config: defaultConfig('full'),
        activity: null,
        git: null,
        termWidth: 120,
        nowMs: NOW,
      },
      { color: false },
    );
    assert.deepEqual(lines, ['[Sonnet 5.5]', 'Context ░░░░░░░░░░ 0% (0/200k)']);
  });

  void it('labels the context bar as compact when used_percentage exceeds the full-window ratio', () => {
    const lines = renderContextOnly({
      context_window_size: 1_000_000,
      current_usage: { input_tokens: 2, cache_creation_input_tokens: 447, cache_read_input_tokens: 214_239 },
      used_percentage: 54,
    });
    assert.equal(lines[1], 'Context █████░░░░░ 54% compact (215k/~400k)');
  });

  void it('keeps the estimated compact window stable across the integer rounding of used_percentage', () => {
    for (const autoCompactWindow of [400_000, 300_000]) {
      const shown = new Set<string>();
      for (let used = autoCompactWindow * 0.05; used <= autoCompactWindow * 0.98; used += 7_919) {
        const [, line] = renderContextOnly({
          context_window_size: 1_000_000,
          current_usage: { input_tokens: used },
          used_percentage: Math.round((used / autoCompactWindow) * 100),
        });
        shown.add(/\/(~\d+k)\)/.exec(line ?? '')?.[1] ?? `none: ${line}`);
      }
      assert.deepEqual([...shown], [`~${autoCompactWindow / 1_000}k`]);
    }
  });

  void it('omits the compact label when used_percentage matches the full-window ratio', () => {
    const lines = renderContextOnly({
      context_window_size: 1_000_000,
      current_usage: { input_tokens: 360_620 },
      used_percentage: 36,
    });
    assert.equal(lines[1], 'Context ████░░░░░░ 36% (361k/1M)');
  });

  void it('omits the compact label at or within the exact 1pp tolerance and labels strictly above 1pp', () => {
    const belowOnePp = renderContextOnly({
      context_window_size: 1_000_000,
      current_usage: { input_tokens: 10_100 },
      used_percentage: 2,
    });
    assert.equal(belowOnePp[1], 'Context █░░░░░░░░░ 2% (10k/1M)');

    // IEEE 754 edge: (29 / 100) * 100 === 28.999999999999996, yet exact gap is 1pp, not > 1pp.
    const exactOnePp = renderContextOnly({
      context_window_size: 100,
      current_usage: { input_tokens: 29 },
      used_percentage: 30,
    });
    assert.equal(exactOnePp[1], 'Context ███░░░░░░░ 30% (29/100)');

    const aboveOnePp = renderContextOnly({
      context_window_size: 100,
      current_usage: { input_tokens: 29 },
      used_percentage: 30.1,
    });
    assert.equal(aboveOnePp[1], 'Context ███░░░░░░░ 30% compact (29/~95)');
  });

  void it('does not label context as compact when current_usage is absent from stdin', () => {
    const fixture = previewFixture(NOW);
    const lines = renderContextOnly(
      { context_window_size: 200_000, current_usage: null, used_percentage: 40 },
      { activity: { ...fixture.activity, contextTokens: 20_000 } },
    );
    assert.equal(lines[1], 'Context ████░░░░░░ 40% (20k/200k)');
  });

  void it('keeps zen context percentage aligned with host used_percentage under a compact window', () => {
    const lines = renderContextOnly(
      {
        context_window_size: 1_000_000,
        current_usage: { input_tokens: 2, cache_creation_input_tokens: 447, cache_read_input_tokens: 214_239 },
        used_percentage: 54,
      },
      { preset: 'zen' },
    );
    assert.equal(lines.length, 1);
    assert.match(lines[0] ?? '', /Ctx 54%$/);
  });

  void it('drops the compact label together with capacity on narrow panes', () => {
    const fixture = previewFixture(NOW);
    const [, usage] = formatHud(
      {
        ...fixture,
        data: {
          ...fixture.data,
          context_window: {
            context_window_size: 1_000_000,
            current_usage: { input_tokens: 2, cache_creation_input_tokens: 447, cache_read_input_tokens: 214_239 },
            used_percentage: 54,
          },
        },
        config: defaultConfig('full'),
        termWidth: 68,
        nowMs: NOW,
      },
      { color: false },
    );
    assert.ok(usage !== undefined);
    assert.ok(visibleLen(usage) <= lineBudget(68), `${visibleLen(usage)} > ${lineBudget(68)}: ${usage}`);
    assert.match(usage, /^Context █████░░░░░ 54% │/);
    assert.doesNotMatch(usage, /compact|\(215k\//);
  });

  void it('degrades malformed negative current_usage without labeling compact in formatHud', () => {
    // Positive control: valid lower usage triggers compact when host used_percentage exceeds window ratio.
    const validLines = renderContextOnly({
      context_window_size: 1_000_000,
      current_usage: { input_tokens: 100_000 },
      used_percentage: 50,
    });
    assert.equal(validLines[1], 'Context █████░░░░░ 50% compact (100k/~200k)');

    const malformedLines = renderContextOnly({
      context_window_size: 1_000_000,
      current_usage: { input_tokens: 500_000, cache_read_input_tokens: -400_000 },
      used_percentage: 50,
    });
    assert.equal(malformedLines[1], 'Context █████░░░░░ 50% (500k/1M)');
  });

  void it('degrades negative current_usage in resolveCacheHitPct while computing valid hit rates', () => {
    // Positive control: valid non-negative tokens compute exact cache hit percentage.
    assert.equal(
      resolveCacheHitPct(
        {
          context_window: {
            context_window_size: 1_000_000,
            current_usage: { input_tokens: 100, cache_read_input_tokens: 100 },
          },
        },
        null,
      ),
      50,
    );
    assert.equal(
      resolveCacheHitPct(
        {
          context_window: {
            context_window_size: 1_000_000,
            current_usage: { input_tokens: 100, cache_read_input_tokens: -50 },
          },
        },
        null,
      ),
      null,
    );
  });

  void it('only infers compact when host used_percentage is within 0..100 before clamping', () => {
    // Positive control: in-range 100% against a smaller auto-compact window still labels compact.
    const inRange = renderContextOnly({
      context_window_size: 1_000_000,
      current_usage: { input_tokens: 200_000 },
      used_percentage: 100,
    });
    assert.equal(inRange[1], 'Context ██████████ 100% compact (200k/~200k)');

    const overMax = renderContextOnly({
      context_window_size: 1_000_000,
      current_usage: { input_tokens: 500_000 },
      used_percentage: 150,
    });
    assert.equal(overMax[1], 'Context ██████████ 100% (500k/1M)');

    const belowZero = renderContextOnly({
      context_window_size: 1_000_000,
      current_usage: { input_tokens: 500_000 },
      used_percentage: -5,
    });
    assert.equal(belowZero[1], 'Context ░░░░░░░░░░ 0% (500k/1M)');
  });

  void it('falls back cleanly when finite current_usage token fields overflow to Infinity on addition', () => {
    const fixture = previewFixture(NOW);
    const overflowWindow = {
      context_window_size: 1_000_000,
      current_usage: { input_tokens: 1e308, cache_read_input_tokens: 1e308 },
      used_percentage: 50,
    };
    const lines = renderContextOnly(overflowWindow, {
      activity: { ...fixture.activity, contextTokens: 120_000, cacheHitPct: 75 },
    });
    assert.equal(lines[1], 'Context █████░░░░░ 50% (120k/1M)');
    assert.equal(
      resolveCacheHitPct(
        { context_window: overflowWindow },
        { ...fixture.activity, contextTokens: 120_000, cacheHitPct: 75 },
      ),
      75,
    );
  });
});
