import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { type HudHome, sweepHudHome } from '../sweep.ts';

let root: string;

function seed(): HudHome {
  const cacheDir = path.join(root, 'cache', 'claude-hud');
  const configDir = path.join(root, 'config', 'claude-hud');
  fs.mkdirSync(path.join(cacheDir, 'frames'), { recursive: true });
  fs.mkdirSync(configDir, { recursive: true });
  fs.writeFileSync(path.join(configDir, 'config.json'), '{}');
  return { cacheDir, configDir, backupPath: path.join(cacheDir, 'statusline-backup.json') };
}

void describe('sweepHudHome', () => {
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-hud-sweep-'));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  void it('removes caches but keeps the config by default', () => {
    const home = seed();
    assert.deepEqual(sweepHudHome(home, false), [home.cacheDir]);
    assert.equal(fs.existsSync(home.cacheDir), false);
    assert.equal(fs.existsSync(home.configDir), true);
  });

  void it('keeps an orphaned statusLine backup unless purging', () => {
    const home = seed();
    fs.writeFileSync(home.backupPath, '{"statusLine":{"type":"command","command":"x"}}');
    sweepHudHome(home, false);
    assert.equal(fs.existsSync(home.backupPath), true);
    assert.equal(fs.existsSync(path.join(home.cacheDir, 'frames')), false);
    sweepHudHome(home, true);
    assert.equal(fs.existsSync(home.cacheDir), false);
  });

  void it('also removes the config with purge', () => {
    const home = seed();
    assert.deepEqual(sweepHudHome(home, true), [home.cacheDir, home.configDir]);
    assert.equal(fs.existsSync(home.configDir), false);
  });

  void it('refuses to delete a directory that is not a claude-hud directory', () => {
    assert.throws(
      () => sweepHudHome({ cacheDir: root, configDir: root, backupPath: path.join(root, 'b.json') }, true),
      /not a claude-hud directory/,
    );
    assert.equal(fs.existsSync(root), true);
  });
});
