import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';

import {
  checkExecutableModes,
  compareDistTrees,
  EXPECTED_DIST_FILES,
  parseGitLsFilesModes,
  verifyDistDeclarations,
} from '../scripts/dist-check.mts';
import { validatePackageHygiene } from '../scripts/validate-package-hygiene.mts';
import { evaluateClaudePluginValidationReport } from '../scripts/validate-plugin-cli.mts';
import { createTempDirTracker, REPO_ROOT, writeJson } from './helpers.ts';

const tracker = createTempDirTracker();

afterEach(() => {
  tracker.cleanup();
});

const PLUGIN_ROOT_FILES: readonly string[] = [
  'package.json',
  'pnpm-workspace.yaml',
  '.claude-plugin/plugin.json',
  '.claude-plugin/marketplace.json',
  '.mcp.json',
  'skills/hud/SKILL.md',
];

function copyPluginFixture(rootDir: string): void {
  for (const rel of PLUGIN_ROOT_FILES) {
    mkdirSync(path.dirname(path.join(rootDir, rel)), { recursive: true });
    writeFileSync(path.join(rootDir, rel), readFileSync(path.join(REPO_ROOT, rel)));
  }
}

function readFixtureJson(rootDir: string, rel: string): Record<string, unknown> {
  return JSON.parse(readFileSync(path.join(rootDir, rel), 'utf8')) as Record<string, unknown>;
}

void describe('dist:check tree and executable mode verification', () => {
  void it('passes on matching 5-file standalone trees and catches missing, stale, or drifted files', () => {
    const root = tracker.makeTempDir('claude-hud-dist-cmp-');
    const actual = path.join(root, 'actual');
    const expected = path.join(root, 'expected');
    mkdirSync(actual, { recursive: true });
    mkdirSync(expected, { recursive: true });

    for (const rel of EXPECTED_DIST_FILES) {
      writeFileSync(path.join(actual, rel), `// ${rel}\n`, 'utf8');
      writeFileSync(path.join(expected, rel), `// ${rel}\n`, 'utf8');
    }

    // Positive control: identical 5-file trees pass.
    assert.deepEqual(compareDistTrees(actual, expected), []);

    // Negative: byte drift on one file.
    writeFileSync(path.join(actual, 'hud.mjs'), '// drifted\n', 'utf8');
    const driftErrors = compareDistTrees(actual, expected);
    assert.ok(driftErrors.some((e) => e.includes('dist/hud.mjs') && e.includes('out of date')));
    writeFileSync(path.join(actual, 'hud.mjs'), '// hud.mjs\n', 'utf8');

    // Negative: stale chunk file left behind.
    mkdirSync(path.join(actual, 'chunks'), { recursive: true });
    writeFileSync(path.join(actual, 'chunks', 'old-abc.mjs'), 'export {};\n', 'utf8');
    const staleErrors = compareDistTrees(actual, expected);
    assert.ok(staleErrors.some((e) => e.includes('chunks/old-abc.mjs') && e.includes('unexpected or stale')));
    rmSync(path.join(actual, 'chunks'), { recursive: true, force: true });

    // Negative: missing tracked file.
    rmSync(path.join(actual, 'cli.mjs'));
    const missingErrors = compareDistTrees(actual, expected);
    assert.ok(missingErrors.some((e) => e.includes('dist/cli.mjs') && e.includes('missing')));
    writeFileSync(path.join(actual, 'cli.mjs'), '// cli.mjs\n', 'utf8');

    // Negative: extra 6th file emitted in both actual and fresh build must still fail.
    writeFileSync(path.join(actual, 'extra.mjs'), 'export {};\n', 'utf8');
    writeFileSync(path.join(expected, 'extra.mjs'), 'export {};\n', 'utf8');
    const extraErrors = compareDistTrees(actual, expected);
    assert.ok(extraErrors.some((e) => e.includes('dist/extra.mjs') && e.includes('strictly 5 standalone files')));
    rmSync(path.join(actual, 'extra.mjs'));
    rmSync(path.join(expected, 'extra.mjs'));

    // Negative: stray symlink or empty directory inside dist/ must fail.
    if (process.platform !== 'win32') {
      symlinkSync(path.join(actual, 'hud.mjs'), path.join(actual, 'alias.mjs'));
      const symErrors = compareDistTrees(actual, expected);
      assert.ok(symErrors.some((e) => e.includes('symlink dist/alias.mjs')));
      rmSync(path.join(actual, 'alias.mjs'));
    }
    mkdirSync(path.join(actual, 'empty-dir'), { recursive: true });
    const dirErrors = compareDistTrees(actual, expected);
    assert.ok(dirErrors.some((e) => e.includes('directory dist/empty-dir')));
  });

  void it('verifies POSIX execute bits and parses git ls-files index modes', () => {
    const root = tracker.makeTempDir('claude-hud-dist-mode-');
    const hudRel = 'dist/hud.mjs';
    const hudAbs = path.join(root, hudRel);
    mkdirSync(path.dirname(hudAbs), { recursive: true });
    writeFileSync(hudAbs, '#!/usr/bin/env node\n', 'utf8');
    if (process.platform !== 'win32') {
      chmodSync(hudAbs, 0o755);
      // Positive control: executable bit present.
      assert.deepEqual(checkExecutableModes(root, [hudRel], 'linux'), []);

      // Negative: execute bit stripped.
      chmodSync(hudAbs, 0o644);
      const modeErrors = checkExecutableModes(root, [hudRel], 'linux');
      assert.ok(modeErrors.some((e) => e.includes('missing POSIX execute bits')));
    }

    const parsed = parseGitLsFilesModes(
      [
        '100755 abcdef0123456789012345678901234567890123 0\tdist/hud.mjs',
        '100644 1234567890abcdef1234567890abcdef12345678 0\tdist/cli.mjs',
      ].join('\n'),
    );
    assert.equal(parsed.get('dist/hud.mjs'), '100755');
    assert.equal(parsed.get('dist/cli.mjs'), '100644');
  });

  void it('verifies standalone .d.mts declarations compile cleanly and catches unresolved .ts imports', () => {
    // Positive control: real built dist/ declarations have zero TypeScript diagnostics.
    assert.deepEqual(verifyDistDeclarations(path.join(REPO_ROOT, 'dist')), []);

    // Negative control: broken .ts specifier inside index.d.mts fails closed.
    const brokenDist = tracker.makeTempDir('claude-hud-broken-dts-');
    writeFileSync(path.join(brokenDist, 'types.d.mts'), 'export interface DemoOpts { show?: boolean; }\n', 'utf8');
    writeFileSync(
      path.join(brokenDist, 'index.d.mts'),
      'export { configureHud } from "./cli/configure.ts";\nexport * from "./types.mjs";\n',
      'utf8',
    );
    const dtsErrors = verifyDistDeclarations(brokenDist);
    assert.ok(dtsErrors.some((e) => e.includes('./cli/configure.ts')));

    // Negative control 2: missing type import inside index.d.mts (caught by skipLibCheck: false).
    writeFileSync(
      path.join(brokenDist, 'index.d.mts'),
      'export declare function demo(opts?: UndeclaredMissingType): void;\nexport * from "./types.mjs";\n',
      'utf8',
    );
    const undeclaredErrors = verifyDistDeclarations(brokenDist);
    assert.ok(undeclaredErrors.some((e) => e.includes('UndeclaredMissingType')));
  });
});

void describe('offline Claude plugin package hygiene validator', () => {
  void it('passes on the real repository root', () => {
    assert.deepEqual(validatePackageHygiene(REPO_ROOT), []);
  });

  void it('rejects version drift, extra manifest keys, foreign components, MCP drift, and runtime deps', () => {
    const root = tracker.makeTempDir('claude-hud-plugin-');
    copyPluginFixture(root);
    assert.deepEqual(validatePackageHygiene(root), []);

    const plugin = readFixtureJson(root, '.claude-plugin/plugin.json');
    writeJson(path.join(root, '.claude-plugin/plugin.json'), {
      ...plugin,
      version: '9.9.9',
      hooks: './hooks.json',
      keywords: ['Status Line'],
    });
    const market = readFixtureJson(root, '.claude-plugin/marketplace.json');
    const [entry] = market.plugins as Array<Record<string, unknown>>;
    writeJson(path.join(root, '.claude-plugin/marketplace.json'), {
      ...market,
      plugins: [{ ...entry, source: '../elsewhere', version: '0.1.0' }],
    });
    writeJson(path.join(root, '.mcp.json'), {
      mcpServers: { 'claude-hud': { command: 'node', args: ['./dist/mcp.mjs'], env: { ANTHROPIC_API_KEY: 'x' } } },
    });
    const pkg = readFixtureJson(root, 'package.json');
    writeJson(path.join(root, 'package.json'), { ...pkg, dependencies: { chalk: '^5.0.0' } });
    mkdirSync(path.join(root, 'commands'));

    const errors = validatePackageHygiene(root);
    const expectations: ReadonlyArray<readonly [string, RegExp]> = [
      ['plugin version parity', /plugin\.json: version '9\.9\.9' must match/],
      ['manifest key allowlist', /unexpected key 'hooks'/],
      ['kebab-case keywords', /keyword 'Status Line'/],
      ['marketplace source', /plugin source must be '\.\/'/],
      ['marketplace version', /omit plugin version/],
      ['mcp entry', /must run exactly `node \$\{CLAUDE_PLUGIN_ROOT\}\/dist\/mcp\.mjs`/],
      ['mcp env', /must not set 'env'/],
      ['runtime deps', /dependencies must be empty/],
      ['component dirs', /commands\/: unexpected plugin component directory/],
    ];
    for (const [label, re] of expectations) {
      assert.ok(
        errors.some((e) => re.test(e)),
        `${label} must be reported; got:\n${errors.join('\n')}`,
      );
    }
  });

  void it('rejects a weakened pnpm supply-chain policy', () => {
    const root = tracker.makeTempDir('claude-hud-ws-');
    copyPluginFixture(root);
    writeFileSync(path.join(root, 'pnpm-workspace.yaml'), 'minimumReleaseAge: 60\n', 'utf8');
    const errors = validatePackageHygiene(root);
    assert.ok(errors.some((e) => e.includes('minimumReleaseAge')));
    assert.ok(errors.some((e) => e.includes('blockExoticSubdeps')));
    assert.ok(errors.some((e) => e.includes('allowBuilds')));
  });
});

void describe('claude plugin validate --strict --json evaluator', () => {
  void it('passes a clean report and fails on any error or warning', () => {
    const clean = JSON.stringify({
      success: true,
      manifest: { file: '/repo/.claude-plugin/plugin.json', errors: [], warnings: [] },
      contents: [{ file: '/repo/skills/hud/SKILL.md', errors: [], warnings: [] }],
    });
    assert.deepEqual(evaluateClaudePluginValidationReport(clean, '.'), []);

    const dirty = JSON.stringify({
      success: false,
      manifest: { file: '/repo/.claude-plugin/plugin.json', errors: [{ path: 'name', message: 'bad' }], warnings: [] },
      contents: [
        { file: '/repo/skills/hud/SKILL.md', errors: [], warnings: [{ path: 'description', message: 'long' }] },
      ],
    });
    assert.deepEqual(evaluateClaudePluginValidationReport(dirty, '.'), [
      '[error] plugin.json name: bad',
      '[warning] SKILL.md description: long',
    ]);
    assert.match(evaluateClaudePluginValidationReport('not json', '.')[0] ?? '', /invalid JSON/);
    assert.match(evaluateClaudePluginValidationReport('{"success":false}', '.')[0] ?? '', /without details/);
  });
});

void describe('CI and Release workflow security and gate contracts', () => {
  void it('enforces dist:check before verify, plugin validation, least-privilege permissions, and safe tag handling', () => {
    const ciYml = readFileSync(path.join(REPO_ROOT, '.github', 'workflows', 'ci.yml'), 'utf8');
    const releaseYml = readFileSync(path.join(REPO_ROOT, '.github', 'workflows', 'release.yml'), 'utf8');
    const validateActionYml = readFileSync(
      path.join(REPO_ROOT, '.github', 'actions', 'claude-plugin-validate', 'action.yml'),
      'utf8',
    );

    for (const [label, yml] of [
      ['ci.yml', ciYml],
      ['release.yml', releaseYml],
    ] as const) {
      assert.match(yml, /^permissions:\r?\n\s+contents:\s*read/m, `${label} must set read-only top-level permissions`);
      assert.match(yml, /^concurrency:/m, `${label} must declare concurrency`);
      assert.match(yml, /timeout-minutes:/, `${label} must declare job timeouts`);
      const distCheckIdx = yml.indexOf('pnpm dist:check');
      const verifyIdx = yml.indexOf('pnpm verify');
      assert.ok(distCheckIdx > 0 && verifyIdx > distCheckIdx, `${label} must run pnpm dist:check before pnpm verify`);
      assert.ok(
        yml.includes('uses: ./.github/actions/claude-plugin-validate'),
        `${label} must invoke the shared ./.github/actions/claude-plugin-validate action`,
      );
      assert.ok(
        !yml.includes('echo "${{ github.ref_name }}"'),
        `${label} must not interpolate ref_name directly in shell`,
      );
      for (const match of yml.matchAll(/^\s+- uses:\s+([^\s#]+)/gm)) {
        const ref = match[1] ?? '';
        if (ref.startsWith('./')) continue;
        assert.match(ref, /@[0-9a-f]{40}$/, `${label} action must be pinned to a full commit SHA: ${ref}`);
      }
      const checkouts = yml.match(/actions\/checkout@/g)?.length ?? 0;
      const noPersist = yml.match(/persist-credentials: false/g)?.length ?? 0;
      assert.equal(noPersist, checkouts, `${label} checkouts must not persist credentials`);
    }

    assert.ok(validateActionYml.includes('pnpm validate:plugin'), 'shared action must run pnpm validate:plugin');
    assert.ok(validateActionYml.includes('pnpm smoke:plugin'), 'shared action must smoke-test an isolated install');
    assert.ok(ciYml.includes('ubuntu-latest') && ciYml.includes('macos-latest') && ciYml.includes('windows-latest'));
    assert.ok(ciYml.includes('pnpm audit --audit-level=high'), 'ci.yml must audit dependencies');
    assert.match(
      ciYml,
      /push:\r?\n\s+branches:\r?\n\s+-\s*main\r?\n\s+pull_request:/,
      'ci.yml must scope push trigger to main while keeping pull_request',
    );
    assert.ok(releaseYml.includes('RELEASE_TAG: ${{ github.ref_name }}'));
    assert.ok(releaseYml.includes('scripts/release.mts verify-tag "$RELEASE_TAG"'));
    assert.ok(releaseYml.includes('scripts/release.mts notes') && releaseYml.includes('--with-install-header'));
  });
});
