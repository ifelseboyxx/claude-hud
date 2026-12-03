import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { readLatestFrame, readProjectFrame, rememberFrame } from '../last-frame.ts';

let root: string;
let env: NodeJS.ProcessEnv;

void describe('last frame store', () => {
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-hud-frames-'));
    env = { XDG_CACHE_HOME: root };
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  void it('keeps one frame per project and returns the newest across projects', () => {
    rememberFrame({ stdin: 'a', termWidth: 100, atMs: 1 }, '/work/a', env);
    rememberFrame({ stdin: 'b', termWidth: 80, atMs: 2 }, '/work/b', env);
    rememberFrame({ stdin: 'a2', termWidth: 120, atMs: 3 }, '/work/a', env);
    assert.equal(readProjectFrame('/work/a', env)?.stdin, 'a2');
    assert.equal(readProjectFrame('/work/b', env)?.stdin, 'b');
    assert.equal(readProjectFrame('/work/c', env), null);
    assert.equal(readLatestFrame(env)?.stdin, 'a2');
  });

  void it('writes owner-only files and skips corrupt frames', () => {
    rememberFrame({ stdin: 'ok', termWidth: 100, atMs: 5 }, '/work/a', env);
    const dir = path.join(root, 'claude-hud', 'frames');
    const [name] = fs.readdirSync(dir);
    if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(dir, name ?? '')).mode & 0o777, 0o600);
    fs.writeFileSync(path.join(dir, 'corrupt.json'), '{"stdin": 1, "atMs": 99}');
    assert.equal(readLatestFrame(env)?.stdin, 'ok');
  });
});
