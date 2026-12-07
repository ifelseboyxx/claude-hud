import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { emptyParserState, toActivity, TranscriptParser } from '../transcript-parser.ts';

const T0 = Date.parse('2026-12-03T10:00:00.000Z');

function at(sec: number): string {
  return new Date(T0 + sec * 1000).toISOString();
}

function toolUse(id: string, name: string, input: Record<string, unknown>, sec: number): string {
  return JSON.stringify({
    type: 'assistant',
    timestamp: at(sec),
    message: { content: [{ type: 'tool_use', id, name, input }] },
  });
}

function toolResult(id: string, sec: number, extra: Record<string, unknown> = {}, isError = false): string {
  return JSON.stringify({
    type: 'user',
    timestamp: at(sec),
    message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: isError }] },
    ...extra,
  });
}

function parse(lines: readonly string[]): ReturnType<typeof toActivity> {
  const parser = new TranscriptParser(emptyParserState(), T0 + 3_600_000);
  for (const line of lines) parser.line(line);
  return toActivity(parser.state);
}

void describe('TranscriptParser', () => {
  void it('tracks running tools and aggregates completed ones with errors', () => {
    const activity = parse([
      toolUse('t1', 'Read', { file_path: '/repo/src/a.ts' }, 1),
      toolResult('t1', 2),
      toolUse('t2', 'Read', { file_path: '/repo/src/b.ts' }, 3),
      toolResult('t2', 4, {}, true),
      toolUse('t3', 'Bash', { command: 'pnpm   verify' }, 5),
    ]);
    assert.deepEqual(
      activity.running.map((t) => [t.name, t.target]),
      [['Bash', 'pnpm verify']],
    );
    assert.deepEqual(activity.completed, [{ name: 'Read', count: 2, errors: 1, lastMs: T0 + 4000 }]);
  });

  void it('routes MCP, Skill, agent and todo tools to their own sections', () => {
    const activity = parse([
      toolUse('m1', 'mcp__context7__query-docs', {}, 1),
      toolUse('m2', 'mcp__github__get_pr', {}, 2),
      toolResult('m2', 3, {}, true),
      toolUse('s1', 'Skill', { skill: 'tdd' }, 4),
      toolUse('s2', 'Skill', { skill: 'tdd' }, 5),
      toolUse(
        'w1',
        'TodoWrite',
        {
          todos: [
            { content: 'A', status: 'completed' },
            { content: 'B', status: 'in_progress' },
          ],
        },
        6,
      ),
    ]);
    assert.equal(activity.running.length, 0);
    assert.equal(activity.completed.length, 0);
    assert.deepEqual(
      activity.mcps.map((m) => [m.name, m.running, m.lastError]),
      [
        ['context7', 1, false],
        ['github', 0, true],
      ],
    );
    assert.deepEqual(
      activity.skills.map((s) => [s.name, s.count]),
      [['tdd', 2]],
    );
    assert.deepEqual(activity.todos, [
      { content: 'A', status: 'completed' },
      { content: 'B', status: 'in_progress' },
    ]);
  });

  void it('counts user-typed slash skills once, skipping built-in commands and model-invoked skill bodies', () => {
    const prompt = (cmd: string, sec: number): string =>
      JSON.stringify({
        type: 'user',
        timestamp: at(sec),
        message: { content: `<command-message>${cmd}</command-message>\n<command-name>/${cmd}</command-name>` },
      });
    const skillBody = (sec: number, extra: Record<string, unknown> = {}): string =>
      JSON.stringify({
        type: 'user',
        isMeta: true,
        timestamp: at(sec),
        message: { content: [{ type: 'text', text: 'Base directory for this skill: /skills/x\n\n# X' }] },
        ...extra,
      });
    const activity = parse([
      prompt('diagnosing-bugs', 1),
      skillBody(1),
      prompt('model', 2),
      prompt('terminal-hud:hud', 3),
      skillBody(3),
      toolUse('s1', 'Skill', { skill: 'tdd' }, 4),
      skillBody(4, { sourceToolUseID: 's1' }),
    ]);
    assert.deepEqual(
      activity.skills.map((s) => [s.name, s.count]),
      [
        ['tdd', 1],
        ['terminal-hud:hud', 1],
        ['diagnosing-bugs', 1],
      ],
    );
  });

  void it('completes foreground agents on their result and background agents on the task notification', () => {
    const activity = parse([
      toolUse('a1', 'Agent', { subagent_type: 'Explore', description: 'scan' }, 1),
      toolUse('a2', 'Agent', { subagent_type: 'general-purpose', run_in_background: true }, 2),
      toolResult('a1', 10, { toolUseResult: { agentId: 'ag-1', resolvedModel: 'claude-haiku-5-5' } }),
      toolResult('a2', 3, { toolUseResult: { agentId: 'ag-2', isAsync: true, status: 'async_launched' } }),
    ]);
    assert.deepEqual(
      activity.agents.map((a) => [a.type, a.status, a.background]),
      [
        ['Explore', 'completed', false],
        ['general-purpose', 'running', true],
      ],
    );

    const done = parse([
      toolUse('a2', 'Agent', { subagent_type: 'general-purpose', run_in_background: true }, 2),
      toolResult('a2', 3, { toolUseResult: { agentId: 'ag-2', isAsync: true } }),
      JSON.stringify({
        type: 'queue-operation',
        operation: 'enqueue',
        timestamp: at(30),
        content: '<task-notification><task-id>ag-2</task-id><status>completed</status></task-notification>',
      }),
    ]);
    assert.equal(done.agents[0]?.status, 'completed');
    assert.equal(done.agents[0]?.endMs, T0 + 30_000);
  });

  void it('maps TaskCreate / TaskUpdate onto todos by id and by position', () => {
    const activity = parse([
      toolUse('c1', 'TaskCreate', { subject: 'First' }, 1),
      toolUse('c2', 'TaskCreate', { subject: 'Second', taskId: 'x' }, 2),
      toolUse('u1', 'TaskUpdate', { taskId: 'x', status: 'in_progress' }, 3),
      toolUse('u2', 'TaskUpdate', { taskId: '1', status: 'completed' }, 4),
    ]);
    assert.deepEqual(activity.todos, [
      { content: 'First', status: 'completed' },
      { content: 'Second', status: 'in_progress' },
    ]);
  });

  void it('reads effort, main-thread context and cache hit rate', () => {
    const activity = parse([
      JSON.stringify({
        type: 'assistant',
        effort: 'xhigh',
        message: { usage: { input_tokens: 10, cache_creation_input_tokens: 90, cache_read_input_tokens: 900 } },
      }),
      // Sidechain and all-zero placeholder usage must not overwrite the main-thread context.
      JSON.stringify({ type: 'assistant', isSidechain: true, message: { usage: { input_tokens: 5 } } }),
      JSON.stringify({ type: 'assistant', message: { usage: { input_tokens: 0 } } }),
    ]);
    assert.equal(activity.effort, 'xhigh');
    assert.equal(activity.contextTokens, 1000);
    assert.equal(activity.cacheHitPct, 90);
  });

  void it('drops abandoned running tools when a new prompt arrives and survives malformed lines', () => {
    const activity = parse([
      toolUse('t1', 'Bash', { command: 'sleep 999' }, 1),
      '{not json',
      '',
      JSON.stringify({ type: 'user', timestamp: at(5), message: { content: 'next prompt' } }),
    ]);
    assert.equal(activity.running.length, 0);
  });

  void it('sanitizes terminal escapes in model-written labels', () => {
    const activity = parse([toolUse('t1', 'Bash', { command: 'echo \u001b]8;;http://x\u0007hi\u001b[31m' }, 1)]);
    assert.equal(activity.running[0]?.target, 'echo hi');
  });
});
