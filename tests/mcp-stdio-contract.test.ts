import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

const MCP_ENTRY = path.resolve('src/mcp-entry.ts');
const SPAWN_TIMEOUT_MS = 10_000;
const SIGNAL_EXIT_TIMEOUT_MS = 5_000;

function isolatedMcpEnv(home: string): NodeJS.ProcessEnv {
  return {
    PATH: process.env.PATH,
    HOME: home,
    USERPROFILE: home,
    XDG_CACHE_HOME: path.join(home, 'cache'),
    AGENT_PROGRESS_DIR: path.join(home, 'agent-progress'),
    XDG_CONFIG_HOME: path.join(home, 'config'),
    CLAUDE_CONFIG_DIR: path.join(home, 'claude'),
    NODE_NO_WARNINGS: '1',
  };
}

function rpc(lines: readonly string[]): { readonly frames: Array<Record<string, unknown>>; readonly stderr: string } {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-hud-mcp-stdio-'));
  try {
    const res = spawnSync(process.execPath, [MCP_ENTRY], {
      input: `${lines.join('\n')}\n`,
      encoding: 'utf8',
      timeout: SPAWN_TIMEOUT_MS,
      cwd: home,
      env: isolatedMcpEnv(home),
    });
    const frames = res.stdout
      .split('\n')
      .filter((line) => line.trim().length > 0)
      .map((line) => JSON.parse(line) as Record<string, unknown>);
    return { frames, stderr: res.stderr };
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
}

void describe('MCP stdio contract', () => {
  void it('answers requests in order, ignores notifications, and writes only JSON-RPC frames to stdout', () => {
    const { frames, stderr } = rpc([
      '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18"}}',
      '{"jsonrpc":"2.0","method":"notifications/initialized"}',
      '{"jsonrpc":"2.0","id":2,"method":"tools/list"}',
      '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"hud_status","arguments":{}}}',
    ]);
    assert.equal(stderr, '');
    assert.deepEqual(
      frames.map((frame) => frame.id),
      [1, 2, 3],
    );
    assert.ok(frames.every((frame) => frame.jsonrpc === '2.0' && 'result' in frame));
  });

  void it('reports parse errors, invalid requests, and unknown methods without exiting', () => {
    const { frames } = rpc(['{not json', '{"jsonrpc":"2.0","id":6}', '{"jsonrpc":"2.0","id":7,"method":"nope"}']);
    assert.deepEqual(
      frames.map((frame) => (frame.error as { code: number }).code),
      [-32700, -32600, -32601],
    );
  });

  void it(
    'exits on SIGTERM while the host still holds stdin open',
    { skip: process.platform === 'win32' },
    async () => {
      const home = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-hud-mcp-signal-'));
      const child = spawn(process.execPath, [MCP_ENTRY], {
        cwd: home,
        env: isolatedMcpEnv(home),
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      try {
        child.stdin.write('{"jsonrpc":"2.0","id":1,"method":"ping"}\n');
        await once(child.stdout, 'data');
        const exited = once(child, 'exit');
        child.kill('SIGTERM');
        const timeout = new Promise<'timeout'>((resolve) => {
          setTimeout(() => resolve('timeout'), SIGNAL_EXIT_TIMEOUT_MS).unref();
        });
        assert.notEqual(await Promise.race([exited, timeout]), 'timeout', 'MCP server must exit after SIGTERM');
      } finally {
        child.kill('SIGKILL');
        fs.rmSync(home, { recursive: true, force: true });
      }
    },
  );

  void it(
    'exits cleanly without unhandled EPIPE when stdout closes before a response write',
    { skip: process.platform === 'win32' },
    async () => {
      const home = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-hud-mcp-epipe-'));
      const child = spawn(process.execPath, [MCP_ENTRY], {
        cwd: home,
        env: isolatedMcpEnv(home),
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      let stderr = '';
      child.stderr.setEncoding('utf8');
      child.stderr.on('data', (chunk: string) => {
        stderr += chunk;
      });
      try {
        child.stdin.write('{"jsonrpc":"2.0","id":1,"method":"ping"}\n');
        await once(child.stdout, 'data');
        const exited = once(child, 'exit');
        child.stdout.destroy();
        child.stdin.write('{"jsonrpc":"2.0","id":2,"method":"ping"}\n');
        const timeout = new Promise<'timeout'>((resolve) => {
          setTimeout(() => resolve('timeout'), SIGNAL_EXIT_TIMEOUT_MS).unref();
        });
        const outcome = await Promise.race([exited, timeout]);
        assert.notEqual(outcome, 'timeout', 'MCP server must exit after stdout EPIPE');
        const [code] = outcome as [number | null, NodeJS.Signals | null];
        assert.equal(code, 0, `expected clean exit on EPIPE, stderr: ${stderr}`);
        assert.equal(stderr, '');
      } finally {
        child.kill('SIGKILL');
        fs.rmSync(home, { recursive: true, force: true });
      }
    },
  );
});
