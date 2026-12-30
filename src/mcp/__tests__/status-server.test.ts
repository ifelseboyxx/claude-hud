import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { rememberFrame } from '../../collectors/last-frame.ts';
import { handleStatusRpc, MCP_PROTOCOL_VERSION, STATUS_TOOL_NAME, type StatusServerContext } from '../status-server.ts';
import { JsonRpcError } from '../stdio-rpc.ts';

const NOW_MS = 1_800_000_000_000;
let root: string;
let ctx: StatusServerContext;

function callStatus(args: Record<string, unknown> = {}): string {
  const result = handleStatusRpc(ctx, 'tools/call', { name: STATUS_TOOL_NAME, arguments: args });
  assert.ok('content' in result, 'tools/call must return a content result');
  return result.content[0]?.text ?? '';
}

void describe('MCP status server', () => {
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-hud-mcp-'));
    const env = {
      XDG_CACHE_HOME: path.join(root, 'cache'),
      XDG_CONFIG_HOME: path.join(root, 'config'),
      AGENT_PROGRESS_DIR: path.join(root, 'agent-progress'),
    };
    ctx = { env, projectDir: path.join(root, 'project'), nowMs: () => NOW_MS };
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  void it('advertises one read-only tool after initialize', () => {
    const init = handleStatusRpc(ctx, 'initialize', {});
    assert.ok('protocolVersion' in init);
    assert.equal(init.protocolVersion, MCP_PROTOCOL_VERSION);
    const list = handleStatusRpc(ctx, 'tools/list', {});
    assert.ok('tools' in list);
    assert.deepEqual(
      list.tools.map((tool) => [tool.name, tool.annotations.readOnlyHint]),
      [[STATUS_TOOL_NAME, true]],
    );
  });

  void it('explains how to get a frame when the project has none yet', () => {
    assert.match(callStatus(), /no status line frame for .*project/);
  });

  void it("re-renders the project's latest frame as plain text at the requested width", () => {
    const stdin = JSON.stringify({
      workspace: { current_dir: ctx.projectDir, project_dir: ctx.projectDir },
      model: { display_name: 'Opus 5.5' },
      context_window: { context_window_size: 200_000, used_percentage: 40 },
    });
    rememberFrame({ stdin, termWidth: 120, atMs: NOW_MS - 65_000 }, ctx.projectDir, ctx.env);
    const text = callStatus({ width: 80 });
    assert.match(text, /^claude-hud status \(frame 1m old, 80 cols\):/);
    assert.match(text, /Opus 5\.5/);
    assert.match(text, /Context .* 40%/);
    assert.equal(text.includes(String.fromCharCode(0x1b)), false);
  });

  void it('rejects unknown tools, bad widths, and unknown methods with JSON-RPC errors', () => {
    assert.throws(() => handleStatusRpc(ctx, 'tools/call', { name: 'nope' }), JsonRpcError);
    assert.throws(() => callStatus({ width: 10 }), /width must be an integer/);
    assert.throws(() => handleStatusRpc(ctx, 'resources/list', {}), /Method not found/);
  });
});
