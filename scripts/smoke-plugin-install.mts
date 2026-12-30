import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { errorMessage, isRecord } from '../src/domain/guards.ts';
import { isMainEntry } from '../src/platform/main-entry.ts';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PLUGIN_ID = 'terminal-hud@claude-hud';
const STEP_TIMEOUT_MS = 120_000;
const INSTALLED_FILES: readonly string[] = ['dist/hud.mjs', 'dist/cli.mjs', 'dist/mcp.mjs', 'skills/hud/SKILL.md'];

function runStep(command: string, args: readonly string[], env: NodeJS.ProcessEnv, input?: string): string {
  const res = spawnSync(command, args, {
    cwd: REPO_ROOT,
    env,
    input,
    encoding: 'utf8',
    timeout: STEP_TIMEOUT_MS,
    windowsHide: true,
  });
  if (res.error || res.status !== 0) {
    const detail = res.error ? res.error.message : `${res.stderr}${res.stdout}`.trim();
    throw new Error(`${command} ${args.join(' ')} failed: ${detail}`);
  }
  return res.stdout;
}

/** `claude plugin list --json` may be preceded by wrapper banners; the JSON array starts at the first `[`. */
function findInstalledPlugin(listOutput: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(listOutput.slice(listOutput.indexOf('[')));
  const entry = Array.isArray(parsed) ? parsed.find((item) => isRecord(item) && item.id === PLUGIN_ID) : undefined;
  if (!isRecord(entry)) throw new Error(`${PLUGIN_ID} is not listed after install`);
  return entry;
}

/** Installs the plugin into a throwaway Claude config dir and exercises setup, the status line, and the MCP server. */
export function smokePluginInstall(): void {
  const home = mkdtempSync(path.join(os.tmpdir(), 'claude-hud-plugin-smoke-'));
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    CLAUDE_CONFIG_DIR: path.join(home, 'claude'),
    XDG_CACHE_HOME: path.join(home, 'cache'),
    XDG_CONFIG_HOME: path.join(home, 'config'),
    AGENT_PROGRESS_DIR: path.join(home, 'agent-progress'),
    NO_COLOR: '1',
  };
  try {
    runStep('claude', ['plugin', 'marketplace', 'add', './'], env);
    runStep('claude', ['plugin', 'install', PLUGIN_ID], env);
    const plugin = findInstalledPlugin(runStep('claude', ['plugin', 'list', '--json'], env));
    const pkg: unknown = JSON.parse(readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
    const pkgVersion = isRecord(pkg) ? pkg.version : undefined;
    if (plugin.version !== pkgVersion) {
      throw new Error(`installed version ${String(plugin.version)} != package.json ${String(pkgVersion)}`);
    }
    if (!isRecord(plugin.mcpServers) || !('claude-hud' in plugin.mcpServers)) {
      throw new Error('installed plugin does not register the claude-hud MCP server');
    }
    const root = typeof plugin.installPath === 'string' ? plugin.installPath : '';
    for (const rel of INSTALLED_FILES) {
      if (!existsSync(path.join(root, rel))) throw new Error(`installed plugin is missing ${rel}`);
    }
    runStep(process.execPath, [path.join(root, 'dist/cli.mjs'), 'wire'], env);
    const status = runStep(process.execPath, [path.join(root, 'dist/cli.mjs'), 'status'], env);
    if (!status.includes('claude-hud (this install)')) throw new Error(`wire did not take effect:\n${status}`);
    const frame = JSON.stringify({ workspace: { project_dir: home }, model: { display_name: 'Smoke' } });
    const hud = runStep(process.execPath, [path.join(root, 'dist/hud.mjs')], env, frame);
    if (!hud.startsWith('[Smoke]')) throw new Error(`status line did not render:\n${hud}`);
    const rpc = runStep(
      process.execPath,
      [path.join(root, 'dist/mcp.mjs')],
      { ...env, CLAUDE_PROJECT_DIR: home },
      ['{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"hud_status"}}', ''].join('\n'),
    );
    if (!rpc.includes('[Smoke]')) throw new Error(`hud_status did not return the frame:\n${rpc}`);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}

if (isMainEntry(import.meta.url)) {
  try {
    smokePluginInstall();
    process.stdout.write('[OK] smoke:plugin installed, wired, rendered, and queried the plugin in isolation\n');
  } catch (err) {
    process.stderr.write(`smoke:plugin failed: ${errorMessage(err)}\n`);
    process.exitCode = 1;
  }
}
