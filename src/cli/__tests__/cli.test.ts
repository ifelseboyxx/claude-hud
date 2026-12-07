import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { configureHud } from '../configure.ts';
import { buildStatusLineCommand, unwireStatusLine, type WireTarget, wireStatusLine } from '../wire.ts';

let dir: string;
let target: WireTarget;

function settings(): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(target.settingsPath, 'utf8')) as Record<string, unknown>;
}

void describe('wire / unwire', () => {
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-hud-wire-'));
    target = {
      settingsPath: path.join(dir, 'settings.json'),
      backupPath: path.join(dir, 'cache', 'statusline-backup.json'),
      nodePath: '/usr/bin/node',
      entryPath: "/opt/it's/claude-hud/src/hud-entry.ts",
    };
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  void it('backs up a foreign statusLine, preserves other keys, and restores it on unwire', () => {
    const foreign = { type: 'command', command: 'other-hud' };
    fs.writeFileSync(target.settingsPath, JSON.stringify({ model: 'opus', statusLine: foreign }), { mode: 0o600 });

    assert.equal(wireStatusLine(target), 'wired');
    assert.deepEqual(settings().statusLine, {
      type: 'command',
      command: buildStatusLineCommand(target.nodePath, target.entryPath),
    });
    assert.equal(settings().model, 'opus');
    if (process.platform !== 'win32') assert.equal(fs.statSync(target.settingsPath).mode & 0o777, 0o600);
    assert.equal(wireStatusLine(target), 'unchanged');

    assert.equal(unwireStatusLine(target), 'restored');
    assert.deepEqual(settings().statusLine, foreign);
    assert.equal(fs.existsSync(target.backupPath), false);
  });

  void it('removes its own statusLine when there was nothing to restore', () => {
    assert.equal(wireStatusLine(target), 'wired');
    assert.equal(unwireStatusLine(target), 'removed');
    assert.equal('statusLine' in settings(), false);
  });

  void it('treats an older claude-hud install as its own on upgrade instead of backing it up', () => {
    const foreign = { type: 'command', command: 'other-hud' };
    fs.writeFileSync(target.settingsPath, JSON.stringify({ statusLine: foreign }));
    const oldInstall: WireTarget = {
      ...target,
      entryPath: '/home/u/.claude/plugins/cache/claude-hud/terminal-hud/0.1.0/dist/hud.mjs',
    };
    assert.equal(wireStatusLine(oldInstall), 'wired');

    const upgraded: WireTarget = { ...oldInstall, entryPath: oldInstall.entryPath.replace('0.1.0', '0.2.0') };
    assert.equal(wireStatusLine(upgraded), 'updated');
    assert.equal(unwireStatusLine(upgraded), 'restored');
    assert.deepEqual(settings().statusLine, foreign);
  });

  void it('does not claim foreign commands that merely mention claude-hud', () => {
    const lookalike = { type: 'command', command: "bash -c 'node ~/.claude/plugins/cache/claude-hud/x/dist/index.js'" };
    fs.writeFileSync(target.settingsPath, JSON.stringify({ statusLine: lookalike }));
    assert.equal(unwireStatusLine(target), 'not-owned');
  });

  void it('never touches a statusLine it does not own, or corrupt settings', () => {
    fs.writeFileSync(target.settingsPath, JSON.stringify({ statusLine: { type: 'command', command: 'x' } }));
    assert.equal(unwireStatusLine(target), 'not-owned');

    fs.writeFileSync(target.settingsPath, '{ broken');
    assert.throws(() => wireStatusLine(target), /invalid JSON/);
    assert.equal(fs.readFileSync(target.settingsPath, 'utf8'), '{ broken');
  });
});

void describe('configureHud', () => {
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-hud-config-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  void it('switches presets, toggles lines and segments, and validates keys', () => {
    const file = path.join(dir, 'config.json');
    const none = { enable: [], disable: [], set: [], reset: false };
    configureHud(file, { ...none, enable: ['todos'], disable: ['cost'] });
    assert.equal(configureHud(file, { ...none }).segments.cost, false);

    const compact = configureHud(file, { ...none, preset: 'compact', enable: ['agents'] });
    assert.deepEqual(compact.lines, ['identity', 'usage', 'activity', 'agents']);
    assert.equal(compact.segments.cost, true);

    assert.equal(configureHud(file, { ...none, set: ['costCurrency=both'] }).costCurrency, 'both');
    assert.throws(() => configureHud(file, { ...none, set: ['maxAgentChips=99'] }), /out of range/);
    assert.throws(() => configureHud(file, { ...none, enable: ['nope'] }), /Unknown line or segment/);
    assert.throws(() => configureHud(file, { ...none, preset: 'huge' }), /Unknown preset/);
  });
});
