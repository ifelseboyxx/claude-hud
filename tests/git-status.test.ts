import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';

import { collectGit } from '../src/collectors/git.ts';
import { cacheKey } from '../src/platform/cache-key.ts';

const GIT_TIMEOUT_MS = 10_000;
const tempDirs: string[] = [];

function makeRepo(): { readonly repo: string; readonly cacheDir: string } {
  const root = mkdtempSync(path.join(os.tmpdir(), 'claude-hud-git-'));
  tempDirs.push(root);
  const repo = path.join(root, 'repo');
  mkdirSync(repo);
  execFileSync('git', ['init', '-q', '-b', 'main', repo], { timeout: GIT_TIMEOUT_MS });
  return { repo, cacheDir: path.join(root, 'cache') };
}

function gitIn(repo: string, args: readonly string[]): void {
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], {
    cwd: repo,
    timeout: GIT_TIMEOUT_MS,
  });
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

void describe('collectGit against live repositories', () => {
  void it('counts staged line additions on an unborn branch with no HEAD commit', () => {
    const { repo, cacheDir } = makeRepo();
    writeFileSync(path.join(repo, 'a.txt'), 'one\ntwo\nthree\n');
    gitIn(repo, ['add', 'a.txt']);
    const info = collectGit(repo, cacheDir, 1_000);
    assert.equal(info?.branch, 'main');
    assert.equal(info?.staged, 1);
    assert.equal(info?.diffAdded, 3);
    assert.equal(info?.diffDeleted, 0);
  });

  void it('diffs the working tree against the empty tree on an unborn branch', () => {
    const { repo, cacheDir } = makeRepo();
    writeFileSync(path.join(repo, 'a.txt'), 'one\ntwo\n');
    gitIn(repo, ['add', 'a.txt']);
    writeFileSync(path.join(repo, 'a.txt'), 'one\n2\nthree\n');
    const info = collectGit(repo, cacheDir, 1_000);
    assert.equal(info?.diffAdded, 3);
    assert.equal(info?.diffDeleted, 0);
  });

  void it('diffs tracked changes against HEAD and counts untracked text files including nested dirs and sub-cwds', () => {
    const { repo, cacheDir } = makeRepo();
    writeFileSync(path.join(repo, 'a.txt'), 'one\ntwo\n');
    gitIn(repo, ['add', 'a.txt']);
    gitIn(repo, ['commit', '-q', '-m', 'init']);
    writeFileSync(path.join(repo, 'a.txt'), 'one\n2\n');
    gitIn(repo, ['add', 'a.txt']);
    writeFileSync(path.join(repo, 'a.txt'), 'one\n2\n3\n');
    mkdirSync(path.join(repo, 'nested'));
    writeFileSync(path.join(repo, 'nested', 'new.txt'), 'x\ny\n');
    writeFileSync(path.join(repo, 'nested', 'bin.dat'), Buffer.from([0, 1, 2]));
    const info = collectGit(path.join(repo, 'nested'), cacheDir, 1_000);
    assert.equal(info?.changedFiles, 3);
    assert.equal(info?.staged, 1);
    assert.equal(info?.modified, 1);
    assert.equal(info?.untracked, 2);
    assert.equal(info?.diffAdded, 4);
    assert.equal(info?.diffDeleted, 1);
  });

  void it('counts intent-to-add (.A) tracked files and invalidates pre-upgrade disk cache missing changedFiles', () => {
    const { repo, cacheDir } = makeRepo();
    writeFileSync(path.join(repo, 'base.txt'), 'base\n');
    gitIn(repo, ['add', 'base.txt']);
    gitIn(repo, ['commit', '-q', '-m', 'init']);
    writeFileSync(path.join(repo, 'intent.txt'), 'line1\nline2\n');
    gitIn(repo, ['add', '-N', 'intent.txt']);

    mkdirSync(cacheDir, { recursive: true });
    const cacheFile = path.join(cacheDir, `git-${cacheKey(path.resolve(repo))}.json`);
    writeFileSync(cacheFile, JSON.stringify({ atMs: 1_000, info: { branch: 'main', dirty: true } }));

    const info = collectGit(repo, cacheDir, 1_500);
    assert.equal(info?.branch, 'main');
    assert.equal(info?.changedFiles, 1);
    assert.equal(info?.diffAdded, 2);
  });

  void it('neutralizes repo-configured core.fsmonitor and filter.*.clean commands', () => {
    const { repo, cacheDir } = makeRepo();
    writeFileSync(path.join(repo, '.gitattributes'), '*.txt filter=evil\n');
    writeFileSync(path.join(repo, 'a.txt'), 'one\n');
    gitIn(repo, ['add', '.gitattributes', 'a.txt']);
    gitIn(repo, ['commit', '-q', '-m', 'init']);

    // Positive control: baseline collection succeeds before configuring traps.
    assert.equal(collectGit(repo, cacheDir, 1_000)?.branch, 'main');

    const fsmonitorMarker = path.join(cacheDir, 'fsmonitor-ran');
    const filterMarker = path.join(cacheDir, 'filter-ran');
    gitIn(repo, ['config', 'core.fsmonitor', `touch "${fsmonitorMarker}"`]);
    gitIn(repo, ['config', 'filter.evil.clean', `sh -c "touch '${filterMarker}'; cat"`]);
    writeFileSync(path.join(repo, 'a.txt'), 'one\ntwo\n');

    const info = collectGit(repo, cacheDir, 10_000);
    assert.equal(info?.changedFiles, 1);
    assert.equal(info?.diffAdded, 1);
    assert.equal(existsSync(fsmonitorMarker), false);
    assert.equal(existsSync(filterMarker), false);
  });
});
