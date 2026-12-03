import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { defaultConfig, PRESET_IDS } from '../../domain/config.ts';
import { stripAnsi, visibleLen } from '../ansi.ts';
import { lineBudget } from '../context.ts';
import { formatHud } from '../format-hud.ts';
import { previewFixture } from '../preview-fixture.ts';

const NOW = Date.parse('2026-12-03T10:00:00.000Z');

function render(preset: (typeof PRESET_IDS)[number], termWidth: number, color = true): string[] {
  const fixture = previewFixture(NOW);
  return formatHud({ ...fixture, config: defaultConfig(preset), termWidth, nowMs: NOW }, { color });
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
});
