import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { collectTranscript } from '../transcript.ts';

let root: string;
let cacheDir: string;
let file: string;

function use(id: string, name: string): string {
  return `${JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input: {} }] } })}\n`;
}

function result(id: string): string {
  return `${JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id }] } })}\n`;
}

function scan(transcriptPath: string = file): ReturnType<typeof collectTranscript> {
  return collectTranscript({ transcriptPath, trustedRoot: root, cacheDir, nowMs: Date.now() });
}

void describe('collectTranscript', () => {
  beforeEach(() => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-hud-transcript-'));
    root = path.join(base, 'claude');
    cacheDir = path.join(base, 'cache');
    fs.mkdirSync(path.join(root, 'projects'), { recursive: true });
    file = path.join(root, 'projects', 's.jsonl');
  });

  afterEach(() => {
    fs.rmSync(path.dirname(root), { recursive: true, force: true });
  });

  void it('resumes from the cached offset and only consumes complete lines', () => {
    fs.writeFileSync(file, use('t1', 'Read'));
    assert.equal(scan()?.running.length, 1);

    // A half-written line must wait for its newline.
    const partial = result('t1');
    fs.appendFileSync(file, partial.slice(0, 20));
    assert.equal(scan()?.running.length, 1);
    fs.appendFileSync(file, partial.slice(20));
    const after = scan();
    assert.equal(after?.running.length, 0);
    assert.deepEqual(
      after?.completed.map((c) => [c.name, c.count]),
      [['Read', 1]],
    );

    fs.appendFileSync(file, use('t2', 'Read') + result('t2'));
    assert.deepEqual(
      scan()?.completed.map((c) => [c.name, c.count]),
      [['Read', 2]],
    );
  });

  void it('rescans from scratch when the transcript is replaced', () => {
    fs.writeFileSync(file, use('t1', 'Read') + result('t1') + use('t2', 'Edit') + result('t2'));
    assert.equal(scan()?.completed.length, 2);
    const replacement = `${file}.new`;
    fs.writeFileSync(replacement, use('t3', 'Grep') + result('t3'));
    fs.renameSync(replacement, file);
    assert.deepEqual(
      scan()?.completed.map((c) => c.name),
      ['Grep'],
    );
  });

  void it('ignores transcripts outside the trusted Claude directory', () => {
    const outside = path.join(path.dirname(root), 'outside.jsonl');
    fs.writeFileSync(outside, use('t1', 'Read'));
    assert.equal(scan(outside), null);
    assert.equal(scan(path.join(root, 'projects', 'missing.jsonl')), null);
  });
});
