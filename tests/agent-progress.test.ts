import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { collectRenderInput } from '../src/collectors/render-input.ts';
import { defaultConfig, PRESET_IDS, type PresetId } from '../src/domain/config.ts';
import { visibleLen } from '../src/render/ansi.ts';
import { formatHud } from '../src/render/format-hud.ts';
import { createTempDirTracker, writeJson } from './helpers.ts';

const NOW_SEC = 1_798_600_000;
const ESC = String.fromCharCode(0x1b);
const BEL = String.fromCharCode(0x07);
const temp = createTempDirTracker();

let root: string;
let project: string;
let progressDir: string;
let fileSeq = 0;

type Json = Record<string, unknown>;

function job(overrides: Json = {}): Json {
  return {
    id: 'intro',
    agent: 'gemini',
    name: 'Gemini',
    title: 'Rewrite intro',
    state: 'running',
    started_at: NOW_SEC - 222,
    last_at: NOW_SEC - 4,
    ended_at: null,
    action: { kind: 'run', target: 'pnpm test' },
    steps: 17,
    reason: '',
    ...overrides,
  };
}

function finished(state: string, overrides: Json = {}): Json {
  return job({ state, started_at: NOW_SEC - 75, last_at: NOW_SEC - 10, ended_at: NOW_SEC - 10, ...overrides });
}

function progressFile(jobs: readonly Json[], overrides: Json = {}): Json {
  return {
    version: 1,
    source: 'example-runner',
    pid: process.pid,
    caller: 'claude',
    cwd: project,
    started_at: NOW_SEC - 300,
    closed_at: null,
    jobs,
    ...overrides,
  };
}

function nextFilePath(): string {
  fileSeq += 1;
  return path.join(progressDir, `${NOW_SEC * 1000 + fileSeq}-${process.pid}.json`);
}

function publish(jobs: readonly Json[], overrides: Json = {}): void {
  writeJson(nextFilePath(), progressFile(jobs, overrides));
}

function render(termWidth = 120, preset: PresetId = 'full', dir = progressDir, sessionId?: string): string[] {
  const env = {
    AGENT_PROGRESS_DIR: dir,
    XDG_CONFIG_HOME: path.join(root, 'config'),
    XDG_CACHE_HOME: path.join(root, 'cache'),
    CLAUDE_CONFIG_DIR: path.join(root, 'claude'),
  };
  const data = { cwd: project, session_id: sessionId, model: { display_name: 'Opus 5.5' } };
  const config = defaultConfig(preset);
  return formatHud(collectRenderInput(data, { env, nowMs: NOW_SEC * 1000, termWidth, config }), { color: false });
}

/** Only the dispatched-agent rows: everything after what the same session renders without them. */
function agentRows(termWidth = 120): string[] {
  const rows = render(termWidth);
  const base = render(termWidth, 'full', path.join(root, 'nowhere')).length;
  return rows.slice(base);
}

function exitedPid(): number {
  return spawnSync(process.execPath, ['-e', ''], { timeout: 10_000, windowsHide: true }).pid;
}

void describe('dispatched agent rows', () => {
  beforeEach(() => {
    root = temp.makeTempDir('claude-hud-progress-');
    project = path.join(root, 'project');
    progressDir = path.join(root, 'agent-progress');
    mkdirSync(project);
  });

  afterEach(() => {
    temp.cleanup();
  });

  void it('shows a running job with its action, steps and last activity', () => {
    publish([job()]);
    assert.deepEqual(agentRows(), ['  ◐ Gemini Rewrite intro 03:42 · run pnpm test · 17 steps · 4s ago']);
  });

  void it('says active instead of counting the first seconds of silence', () => {
    publish([job({ last_at: NOW_SEC - 2, action: null, steps: 0 })]);
    assert.deepEqual(agentRows(), ['  ◐ Gemini Rewrite intro 03:42 · active']);
  });

  void it('escalates from quiet at 90s to no activity at 300s', () => {
    const silent = (sec: number): Json => job({ title: `s${sec}`, started_at: NOW_SEC - 500, last_at: NOW_SEC - sec });
    publish([silent(89), silent(90)]);
    assert.deepEqual(agentRows(), [
      '  ◐ Gemini s89 08:20 · run pnpm test · 17 steps · 1m29s ago',
      '  ◌ Gemini s90 08:20 · run pnpm test · quiet 1m30s',
    ]);
    rmSync(progressDir, { recursive: true });
    publish([silent(299), silent(300)]);
    assert.deepEqual(agentRows(), [
      '  ◌ Gemini s299 08:20 · run pnpm test · quiet 4m59s',
      '  ! Gemini s300 08:20 · run pnpm test · no activity 5m00s',
    ]);
  });

  void it('flags five minutes without activity', () => {
    publish([job({ started_at: NOW_SEC - 500, last_at: NOW_SEC - 302 })]);
    assert.deepEqual(agentRows(), ['  ! Gemini Rewrite intro 08:20 · run pnpm test · no activity 5m02s']);
  });

  void it('gives every outcome its own words', () => {
    const outcomes: readonly (readonly [string, RegExp])[] = [
      ['success', /✓ Gemini Rewrite intro 01:05 · done$/],
      ['failed', /✗ Gemini Rewrite intro 01:05 · failed: quota exhausted$/],
      ['timeout', /✗ .* · timed out: quota exhausted$/],
      ['timeout_partial', /✗ .* · timed out, partial result: quota exhausted$/],
      ['cancelled', /– .* · cancelled$/],
    ];
    for (const [state, expected] of outcomes) {
      publish([finished(state, { reason: 'quota exhausted' })]);
      assert.match(agentRows()[0] ?? '', expected);
      rmSync(progressDir, { recursive: true });
    }
  });

  void it('keeps results for 30s after the run closes', () => {
    publish([finished('success')], { closed_at: NOW_SEC - 29 });
    assert.equal(agentRows().length, 1);
    publish([finished('success')], { closed_at: NOW_SEC - 30 });
    assert.equal(agentRows().length, 1);
  });

  void it('marks unfinished jobs interrupted when the dispatcher is gone, for 10 minutes', () => {
    const pid = exitedPid();
    publish([job({ started_at: NOW_SEC - 700, last_at: NOW_SEC - 599 })], { pid });
    assert.deepEqual(agentRows(), ['  ✗ Gemini Rewrite intro 01:41 · interrupted']);
    publish([job({ title: 'expired', started_at: NOW_SEC - 700, last_at: NOW_SEC - 600 })], { pid });
    assert.equal(agentRows().length, 1);
  });

  void it('hides jobs that another client or another Claude Code session dispatched', () => {
    publish([job({ title: 'mine' })], { session_id: 's1' });
    publish([job({ title: 'unnamed' })], { caller: '', session_id: '' });
    publish([job({ title: 'codex' })], { caller: 'codex' });
    publish([job({ title: 'window' })], { session_id: 's2' });
    const shown = render(120, 'full', progressDir, 's1').join('\n');
    for (const title of ['mine', 'unnamed']) assert.match(shown, new RegExp(title));
    assert.doesNotMatch(shown, /codex|window|more/);
  });

  void it('shows every Claude Code job of the project while its own session is unknown', () => {
    publish([job({ title: 'first' })], { session_id: 's1' });
    publish([job({ title: 'second' })], { session_id: 's2' });
    publish([job({ title: 'codex' })], { caller: 'codex' });
    const shown = agentRows().join('\n');
    for (const title of ['first', 'second']) assert.match(shown, new RegExp(title));
    assert.doesNotMatch(shown, /codex/);
  });

  void it('shows jobs from the same, a parent or a child directory, and no other project', () => {
    const child = path.join(project, 'app');
    mkdirSync(child);
    publish([job({ title: 'same' })]);
    publish([job({ title: 'child' })], { cwd: child });
    publish([job({ title: 'parent' })], { cwd: root });
    publish([job({ title: 'sibling' })], { cwd: `${project}-other` });
    const shown = agentRows().join('\n');
    for (const title of ['same', 'child', 'parent']) assert.match(shown, new RegExp(title));
    assert.doesNotMatch(shown, /sibling|more/);
  });

  void it('orders running, queued, finished and states how many are hidden', () => {
    publish([
      finished('success', { title: 'older', ended_at: NOW_SEC - 20 }),
      finished('failed', { title: 'newer', ended_at: NOW_SEC - 5 }),
      job({ title: 'waiting', state: 'queued', action: null, steps: 0 }),
      job({ title: 'slow', last_at: NOW_SEC - 50 }),
      job({ title: 'busy', last_at: NOW_SEC - 1 }),
    ]);
    const rows = agentRows();
    assert.equal(rows.length, 4);
    assert.match(rows[0] ?? '', /busy/);
    assert.match(rows[1] ?? '', /slow/);
    assert.match(rows[2] ?? '', /○ Gemini waiting 03:42 · queued$/);
    assert.equal(rows[3], '  … +2 more');
  });

  void it('puts the latest finished job first', () => {
    publish([
      finished('success', { title: 'older', ended_at: NOW_SEC - 20 }),
      finished('failed', { title: 'newer', ended_at: NOW_SEC - 5 }),
    ]);
    assert.match(agentRows()[0] ?? '', /newer/);
  });

  void it('skips unusable files and still shows the valid one', () => {
    publish([job({ title: 'valid' })]);
    publish([job({ title: 'future' })], { version: 2 });
    publish([job({ title: 'untimed', last_at: 'soon' })]);
    publish([job({ title: 'unknown', state: 'paused' })]);
    publish([job({ title: 'pidless' })], { pid: 0 });
    publish([job({ title: 'huge', reason: 'x'.repeat(200_000) })]);
    writeFileSync(nextFilePath(), '{ broken');
    const outside = path.join(root, 'outside.json');
    writeJson(outside, progressFile([job({ title: 'linked' })]));
    if (process.platform !== 'win32') symlinkSync(outside, nextFilePath());
    const rows = agentRows();
    assert.equal(rows.length, 1);
    assert.match(rows[0] ?? '', /valid/);
  });

  void it('rejects a file whole when any field is missing, mistyped or out of range', () => {
    const badJobs: readonly Json[] = [
      { id: undefined },
      { agent: 7 },
      { steps: -1 },
      { steps: 1.5 },
      { action: {} },
      { action: { kind: 'dance', target: 'x' } },
      { action: { kind: 'run', target: 7 } },
      { started_at: -1 },
      { last_at: 1e300 },
    ];
    const badRuns: readonly Json[] = [
      { source: undefined },
      { cwd: `${project}/x\0y` },
      { caller: null },
      { session_id: 7 },
      { started_at: 'soon' },
      { closed_at: 1e300 },
      { pid: 2 ** 31 },
      { pid: 2 ** 40 },
    ];
    publish([job({ title: 'valid' })]);
    for (const bad of badJobs) publish([job(), job(bad)]);
    for (const bad of badRuns) publish([job()], bad);
    const rows = agentRows();
    assert.equal(rows.length, 1, rows.join('\n'));
    assert.match(rows[0] ?? '', /valid/);
  });

  void it('still shows a run that newer dispatches of other projects outnumber', () => {
    publish([job()]);
    for (let i = 0; i < 100; i += 1) publish([job({ title: 'elsewhere' })], { cwd: path.join(root, 'other') });
    assert.deepEqual(agentRows(), ['  ◐ Gemini Rewrite intro 03:42 · run pnpm test · 17 steps · 4s ago']);
  });

  void it('strips terminal escapes from every shown field', () => {
    const attack = `${ESC}[2J${ESC}]0;owned${BEL}\u202e`;
    publish([
      job({
        name: `Ge${attack}mini`,
        title: `Re${attack}write\nintro`,
        action: { kind: 'run', target: `pn${attack}pm` },
      }),
      finished('failed', { reason: `no${attack} quota` }),
    ]);
    assert.deepEqual(agentRows(), [
      '  ◐ Gemini Rewrite intro 03:42 · run pnpm · 17 steps · 4s ago',
      '  ✗ Gemini Rewrite intro 01:05 · failed: no quota',
    ]);
  });

  void it('drops steps, then the target, and keeps glyph, name and time at any width', () => {
    publish([job()]);
    assert.deepEqual(agentRows(60), ['  ◐ Gemini Rewrite intro 03:42 · run pnpm test · 4s ago']);
    assert.deepEqual(agentRows(50), ['  ◐ Gemini Rewrite intro 03:42 · run · 4s ago']);
    for (let width = 20; width <= 120; width += 1) {
      const [row = ''] = agentRows(width);
      assert.match(row, /^ {2}◐ Gemini .*03:42/);
      assert.ok(visibleLen(row) < width, `${width}: ${row}`);
    }
  });

  void it('cuts a long wide-character title before it can push the time off the row', () => {
    publish([job({ title: '重写开头'.repeat(20) })]);
    for (let width = 20; width <= 120; width += 1) {
      const [row = ''] = agentRows(width);
      assert.match(row, /^ {2}◐ Gemini .*03:42/);
      assert.ok(visibleLen(row) < width, `${width}: ${row}`);
    }
  });

  void it('appears under every preset and changes nothing when there is nothing to show', () => {
    const quietFrames = PRESET_IDS.map((preset) => render(120, preset));
    publish([job({ title: 'elsewhere' })], { cwd: path.join(root, 'other') });
    assert.deepEqual(
      PRESET_IDS.map((preset) => render(120, preset)),
      quietFrames,
    );
    publish([job()]);
    for (const [index, preset] of PRESET_IDS.entries()) {
      assert.deepEqual(render(120, preset).slice(0, -1), quietFrames[index]);
      assert.match(render(120, preset).at(-1) ?? '', /◐ Gemini Rewrite intro/);
    }
  });
});
