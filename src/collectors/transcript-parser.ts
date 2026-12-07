import { isFiniteNum, isRecord, nonEmptyStr, posInt } from '../domain/guards.ts';
import { sanitizeTerminalLabel, truncateText } from '../domain/text.ts';
import type { AgentEntry, CountEntry, TodoItem, TodoStatus, TranscriptActivity } from '../domain/types.ts';
import {
  cacheAnomalyDropPp,
  emptyRequestPerf,
  decodeTokensPerSec,
  recordRequest,
  recordResponseBlock,
  type RequestPerfState,
  resetRequestBaseline,
} from './request-perf.ts';

export const PARSER_STATE_VERSION = 5;

const MAX_PENDING = 64;
const MAX_NAMES = 64;
const MAX_AGENTS = 20;
const MAX_LABEL_LEN = 64;
const MAX_TARGET_LEN = 40;
const MAX_TODOS = 100;
const MCP_TOOL_RE = /^mcp__(.+?)__(.+)$/;
const TASK_ID_RE = /<task-id>([^<]+)<\/task-id>/;
const TOOL_USE_ID_RE = /<tool-use-id>([^<]+)<\/tool-use-id>/;
const COMMAND_NAME_RE = /<command-name>\/?([^<]+)<\/command-name>/;
const SKILL_BODY_PREFIX = 'Base directory for this skill:';
const AGENT_TOOLS: ReadonlySet<string> = new Set(['Task', 'Agent']);
const TODO_TOOLS: ReadonlySet<string> = new Set(['TodoWrite', 'TaskCreate', 'TaskUpdate']);

interface PendingTool {
  name: string;
  target: string;
  startMs: number;
  mcp: string | null;
}

interface Counter {
  count: number;
  errors: number;
  lastMs: number;
}

interface McpCounter extends Counter {
  lastError: boolean;
}

interface MutableAgent {
  id: string;
  type: string;
  description: string;
  model: string;
  status: AgentEntry['status'];
  background: boolean;
  startMs: number;
  endMs: number | null;
}

/** JSON-serializable parser state, persisted between statusline ticks. */
export interface ParserState {
  v: number;
  pending: Record<string, PendingTool>;
  tools: Record<string, Counter>;
  skills: Record<string, Counter>;
  /** Slash command from the latest prompt; counted as a skill only if a skill body follows. */
  slashCommand: string | null;
  mcps: Record<string, McpCounter>;
  agents: MutableAgent[];
  agentIds: Record<string, string>;
  todos: TodoItem[];
  taskIds: Record<string, number>;
  effort: string | null;
  contextTokens: number | null;
  cacheHitPct: number | null;
  compactions: number;
  perf: RequestPerfState;
}

export function emptyParserState(): ParserState {
  return {
    v: PARSER_STATE_VERSION,
    pending: {},
    tools: {},
    skills: {},
    slashCommand: null,
    mcps: {},
    agents: [],
    agentIds: {},
    todos: [],
    taskIds: {},
    effort: null,
    contextTokens: null,
    cacheHitPct: null,
    compactions: 0,
    perf: emptyRequestPerf(),
  };
}

function label(value: unknown, max: number = MAX_LABEL_LEN): string {
  return typeof value === 'string' ? truncateText(sanitizeTerminalLabel(value), max) : '';
}

function baseName(filePath: string): string {
  return filePath.split(/[\\/]/).filter(Boolean).pop() ?? filePath;
}

function toolTarget(name: string, input: Record<string, unknown>): string {
  switch (name) {
    case 'Read':
    case 'Write':
    case 'Edit':
    case 'NotebookEdit':
      return label(baseName(nonEmptyStr(input.file_path) ?? nonEmptyStr(input.notebook_path) ?? ''), MAX_TARGET_LEN);
    case 'Grep':
    case 'Glob':
      return label(input.pattern, MAX_TARGET_LEN);
    case 'Bash':
      return label(input.command, MAX_TARGET_LEN);
    case 'WebFetch': {
      const url = nonEmptyStr(input.url);
      if (url === undefined) return '';
      try {
        return label(new URL(url).hostname, MAX_TARGET_LEN);
      } catch {
        return '';
      }
    }
    case 'WebSearch':
      return label(input.query, MAX_TARGET_LEN);
    default:
      return '';
  }
}

function capRecord<T extends { lastMs: number }>(record: Record<string, T>, max: number): void {
  const keys = Object.keys(record);
  if (keys.length <= max) return;
  keys.sort((a, b) => (record[a]?.lastMs ?? 0) - (record[b]?.lastMs ?? 0));
  for (const key of keys.slice(0, keys.length - max)) delete record[key];
}

function bump<T extends Counter>(record: Record<string, T>, key: string, atMs: number, init: () => T): T {
  const entry = record[key] ?? init();
  entry.count += 1;
  entry.lastMs = atMs;
  record[key] = entry;
  capRecord(record, MAX_NAMES);
  return entry;
}

function todoStatus(raw: unknown): TodoStatus | null {
  switch (raw) {
    case 'pending':
    case 'not_started':
      return 'pending';
    case 'in_progress':
    case 'running':
      return 'in_progress';
    case 'completed':
    case 'complete':
    case 'done':
      return 'completed';
    default:
      return null;
  }
}

function parseTimeMs(raw: unknown, fallbackMs: number): number {
  const ms = typeof raw === 'string' ? Date.parse(raw) : Number.NaN;
  return Number.isFinite(ms) ? ms : fallbackMs;
}

/** Folds transcript JSONL lines into `ParserState`. Mutates `state` in place. */
export class TranscriptParser {
  readonly state: ParserState;
  private readonly nowMs: number;

  constructor(state: ParserState, nowMs: number) {
    this.state = state;
    this.nowMs = nowMs;
  }

  line(raw: string): void {
    if (raw.trim().length === 0) return;
    let entry: unknown;
    try {
      entry = JSON.parse(raw);
    } catch {
      return;
    }
    if (!isRecord(entry)) return;
    const atMs = parseTimeMs(entry.timestamp, this.nowMs);
    const type = entry.type;
    const message = isRecord(entry.message) ? entry.message : null;

    if (type === 'system' && entry.subtype === 'compact_boundary') {
      this.state.compactions += 1;
      const post = isRecord(entry.compactMetadata) ? entry.compactMetadata.postTokens : undefined;
      this.state.contextTokens = isFiniteNum(post) && post >= 0 ? post : null;
      resetRequestBaseline(this.state.perf);
      return;
    }
    this.completionNotice(entry, atMs);

    if (type === 'user' && entry.isSidechain !== true) this.state.perf.requestStartMs = atMs;
    if (type === 'assistant' && message) this.assistant(entry, message, atMs);
    if (type === 'user' && message && typeof message.content === 'string' && entry.isMeta !== true) {
      // A fresh prompt means anything still "running" in the main thread was abandoned.
      this.state.pending = {};
      const command = label(COMMAND_NAME_RE.exec(message.content)?.[1]);
      this.state.slashCommand = command.length > 0 ? command : null;
    }
    if (type === 'user' && message && entry.isMeta === true) this.slashSkillBody(entry, message, atMs);
    if ((type === 'assistant' || type === 'user') && message && Array.isArray(message.content)) {
      for (const block of message.content) {
        if (!isRecord(block)) continue;
        if (block.type === 'tool_use') this.toolUse(block, atMs);
        if (block.type === 'tool_result') this.toolResult(block, entry, atMs);
      }
    }
  }

  private assistant(entry: Record<string, unknown>, message: Record<string, unknown>, atMs: number): void {
    this.state.effort = nonEmptyStr(entry.effort) ?? this.state.effort;
    if (entry.isSidechain === true) return;
    recordResponseBlock(this.state.perf, entry, message, atMs);
    const usage = isRecord(message.usage) ? message.usage : null;
    if (!usage) return;
    const input = posInt(usage.input_tokens);
    const created = posInt(usage.cache_creation_input_tokens);
    const read = posInt(usage.cache_read_input_tokens);
    const total = input + created + read;
    // All-zero usage is a placeholder some gateways write per content block; keep the last real size.
    if (total <= 0) return;
    const hitPct = (read / total) * 100;
    this.state.contextTokens = total;
    this.state.cacheHitPct = hitPct;
    const id = nonEmptyStr(message.id);
    if (id !== undefined) {
      recordRequest(this.state.perf, {
        id,
        inputTokens: total,
        hitPct,
        model: nonEmptyStr(message.model) ?? null,
        atMs,
      });
    }
  }

  // A user-typed `/skill` logs no Skill tool_use, only the prompt plus a meta skill body; model-invoked bodies carry sourceToolUseID.
  private slashSkillBody(entry: Record<string, unknown>, message: Record<string, unknown>, atMs: number): void {
    const name = this.state.slashCommand;
    if (name === null || entry.sourceToolUseID !== undefined || !Array.isArray(message.content)) return;
    const first: unknown = message.content[0];
    if (!isRecord(first) || typeof first.text !== 'string' || !first.text.startsWith(SKILL_BODY_PREFIX)) return;
    this.state.slashCommand = null;
    bump(this.state.skills, name, atMs, () => ({ count: 0, errors: 0, lastMs: atMs }));
  }

  private toolUse(block: Record<string, unknown>, atMs: number): void {
    const id = nonEmptyStr(block.id);
    const name = nonEmptyStr(block.name);
    if (id === undefined || name === undefined) return;
    const input = isRecord(block.input) ? block.input : {};

    if (AGENT_TOOLS.has(name)) {
      this.agentStart(id, input, atMs);
      return;
    }
    if (TODO_TOOLS.has(name)) {
      this.todoTool(name, id, input);
      return;
    }
    if (name === 'Skill') {
      const skill = label(input.skill);
      if (skill.length > 0) bump(this.state.skills, skill, atMs, () => ({ count: 0, errors: 0, lastMs: atMs }));
      return;
    }
    const mcp = MCP_TOOL_RE.exec(name);
    const server = mcp ? label(mcp[1]) : null;
    const displayName = mcp ? `${server}:${label(mcp[2])}` : label(name);
    this.state.pending[id] = { name: displayName, target: toolTarget(name, input), startMs: atMs, mcp: server };
    const ids = Object.keys(this.state.pending);
    for (const stale of ids.slice(0, Math.max(0, ids.length - MAX_PENDING))) delete this.state.pending[stale];
  }

  private toolResult(block: Record<string, unknown>, entry: Record<string, unknown>, atMs: number): void {
    const id = nonEmptyStr(block.tool_use_id);
    if (id === undefined) return;
    const isError = block.is_error === true;
    const pending = this.state.pending[id];
    if (pending) {
      delete this.state.pending[id];
      if (pending.mcp !== null) {
        const server = bump(this.state.mcps, pending.mcp, atMs, () => ({
          count: 0,
          errors: 0,
          lastMs: atMs,
          lastError: false,
        }));
        server.lastError = isError;
        if (isError) server.errors += 1;
      } else {
        const counter = bump(this.state.tools, pending.name, atMs, () => ({ count: 0, errors: 0, lastMs: atMs }));
        if (isError) counter.errors += 1;
      }
      return;
    }
    const agent = this.state.agents.find((a) => a.id === id);
    if (agent) this.agentResult(agent, entry, isError, atMs);
  }

  private agentStart(id: string, input: Record<string, unknown>, atMs: number): void {
    this.state.agents.push({
      id,
      type: label(input.subagent_type) || 'agent',
      description: label(input.description),
      model: label(input.model),
      status: 'running',
      background: input.run_in_background === true,
      startMs: atMs,
      endMs: null,
    });
    if (this.state.agents.length > MAX_AGENTS) {
      this.state.agents.splice(0, this.state.agents.length - MAX_AGENTS);
      const live = new Set(this.state.agents.map((a) => a.id));
      for (const [agentId, toolUseId] of Object.entries(this.state.agentIds)) {
        if (!live.has(toolUseId)) delete this.state.agentIds[agentId];
      }
    }
  }

  private agentResult(agent: MutableAgent, entry: Record<string, unknown>, isError: boolean, atMs: number): void {
    const result = isRecord(entry.toolUseResult) ? entry.toolUseResult : {};
    const agentId = nonEmptyStr(result.agentId);
    if (agentId !== undefined) this.state.agentIds[agentId] = agent.id;
    const resolved = label(result.resolvedModel);
    if (resolved.length > 0) agent.model = resolved;
    if (result.isAsync === true || result.status === 'async_launched') agent.background = true;
    if (isError) {
      agent.status = 'error';
      agent.endMs = atMs;
    } else if (!agent.background) {
      agent.status = 'completed';
      agent.endMs = atMs;
    }
  }

  // Background agents finish via a task-notification, logged as a queue enqueue or queued_command attachment.
  private completionNotice(entry: Record<string, unknown>, atMs: number): void {
    const attachment = isRecord(entry.attachment) ? entry.attachment : null;
    const notice =
      entry.type === 'queue-operation' && entry.operation === 'enqueue'
        ? entry.content
        : entry.type === 'attachment' && attachment?.type === 'queued_command'
          ? attachment.prompt
          : undefined;
    if (typeof notice !== 'string') return;
    const taskId = TASK_ID_RE.exec(notice)?.[1];
    if (taskId === undefined) return;
    const toolUseId = TOOL_USE_ID_RE.exec(notice)?.[1] ?? this.state.agentIds[taskId];
    const agent = this.state.agents.find((a) => a.id === toolUseId);
    if (agent && agent.status === 'running') {
      agent.status = /status>\s*(failed|error|killed)/i.test(notice) ? 'error' : 'completed';
      agent.endMs = atMs;
    }
  }

  private todoTool(name: string, id: string, input: Record<string, unknown>): void {
    if (name === 'TodoWrite') {
      if (!Array.isArray(input.todos)) return;
      this.state.todos = input.todos.flatMap((raw: unknown): TodoItem[] => {
        if (!isRecord(raw)) return [];
        const content = label(raw.content, 120);
        const status = todoStatus(raw.status);
        return content.length > 0 && status !== null ? [{ content, status }] : [];
      });
      this.state.taskIds = {};
      return;
    }
    if (name === 'TaskCreate') {
      if (this.state.todos.length >= MAX_TODOS) return;
      const content = label(input.subject, 120) || label(input.description, 120) || 'Untitled task';
      this.state.todos.push({ content, status: todoStatus(input.status) ?? 'pending' });
      const taskId = isFiniteNum(input.taskId) || typeof input.taskId === 'string' ? String(input.taskId) : id;
      this.state.taskIds[taskId] = this.state.todos.length - 1;
      return;
    }
    const key = isFiniteNum(input.taskId) || typeof input.taskId === 'string' ? String(input.taskId) : '';
    const mapped = this.state.taskIds[key];
    const index = mapped ?? (/^\d+$/.test(key) ? Number(key) - 1 : -1);
    const todo = this.state.todos[index];
    if (!todo) return;
    const content = label(input.subject, 120);
    this.state.todos[index] = {
      content: content.length > 0 ? content : todo.content,
      status: todoStatus(input.status) ?? todo.status,
    };
  }
}

function toCountEntries(record: Record<string, Counter>): CountEntry[] {
  return Object.entries(record)
    .map(([name, c]) => ({ name, count: c.count, errors: c.errors, lastMs: c.lastMs }))
    .sort((a, b) => b.lastMs - a.lastMs);
}

/** Read-only projection of parser state for the render layer. */
export function toActivity(state: ParserState): TranscriptActivity {
  const pending = Object.entries(state.pending);
  const runningByServer = new Map<string, number>();
  for (const [, tool] of pending) {
    if (tool.mcp !== null) runningByServer.set(tool.mcp, (runningByServer.get(tool.mcp) ?? 0) + 1);
  }
  const mcpNames = new Set([...Object.keys(state.mcps), ...runningByServer.keys()]);
  const mcps = [...mcpNames]
    .map((name) => {
      const c = state.mcps[name];
      return {
        name,
        calls: c?.count ?? 0,
        running: runningByServer.get(name) ?? 0,
        lastError: c?.lastError ?? false,
        lastMs: c?.lastMs ?? Number.MAX_SAFE_INTEGER,
      };
    })
    .sort((a, b) => b.lastMs - a.lastMs);

  return {
    running: pending
      .filter(([, t]) => t.mcp === null)
      .map(([id, t]) => ({ id, name: t.name, target: t.target, startMs: t.startMs }))
      .sort((a, b) => b.startMs - a.startMs),
    completed: toCountEntries(state.tools),
    skills: toCountEntries(state.skills),
    mcps,
    agents: state.agents.map((a) => ({ ...a })),
    todos: state.todos,
    effort: state.effort,
    contextTokens: state.contextTokens,
    cacheHitPct: state.cacheHitPct,
    cacheDropPp: cacheAnomalyDropPp(state.perf),
    ttftMs: state.perf.ttftMs,
    compactions: state.compactions,
    decodeTokensPerSec: decodeTokensPerSec(state.perf),
  };
}
