import { fmtDuration } from '../domain/format.ts';
import { truncateText } from '../domain/text.ts';
import type {
  AgentEntry,
  CountEntry,
  HudRenderInput,
  McpServerEntry,
  RunningTool,
  TranscriptActivity,
} from '../domain/types.ts';
import {
  BRIGHT_MAGENTA,
  BRIGHT_RED,
  CYAN,
  GRAY,
  GREEN,
  RESET,
  SEP,
  SUB_SEP,
  truncateToWidth,
  visibleLen,
  YELLOW,
} from './ansi.ts';
import { packLine, type Packable, plainItem } from './pack-line.ts';

export const INDENT: string = '  ';
const MAX_RUNNING_TOOLS = 2;
const MAX_TOOL_ITEMS = 10;
const MAX_NAME_ITEMS = 8;
const MAX_TODO_LEN = 60;
const MAX_AGENT_DESC_LEN = 28;

export const RUNNING: string = `${YELLOW}◐${RESET}`;
export const DONE: string = `${GREEN}✓${RESET}`;
export const FAILED: string = `${BRIGHT_RED}✗${RESET}`;

function runningToolItem(tool: RunningTool): Packable {
  const name = `${CYAN}${tool.name}${RESET}`;
  const full = tool.target.length > 0 ? `${RUNNING} ${name}${GRAY}: ${tool.target}${RESET}` : `${RUNNING} ${name}`;
  return {
    full,
    fit: (maxCols) => {
      const nameCols = visibleLen(tool.name);
      if (tool.target.length > 0 && maxCols - nameCols - 4 >= 4) {
        return `${RUNNING} ${name}${GRAY}: ${truncateToWidth(tool.target, maxCols - nameCols - 4)}${RESET}`;
      }
      return `${RUNNING} ${CYAN}${truncateToWidth(tool.name, Math.max(1, maxCols - 2))}${RESET}`;
    },
  };
}

function completedToolItem(entry: CountEntry): Packable {
  const glyph = entry.errors > 0 && entry.errors === entry.count ? FAILED : DONE;
  return plainItem(`${glyph} ${entry.name} ${GRAY}×${entry.count}${RESET}`);
}

export function buildToolsLine(activity: TranscriptActivity | null, budget: number): string {
  if (!activity) return '';
  const items = [
    ...activity.running.slice(0, MAX_RUNNING_TOOLS).map(runningToolItem),
    ...activity.completed.map(completedToolItem),
  ];
  const hiddenRunning = Math.max(0, activity.running.length - MAX_RUNNING_TOOLS);
  const line = packLine(INDENT, SUB_SEP, items, budget, MAX_TOOL_ITEMS);
  return hiddenRunning > 0 && line.length > 0 ? `${line}${GRAY} (+${hiddenRunning} running)${RESET}` : line;
}

export function buildSkillsLine(activity: TranscriptActivity | null, budget: number): string {
  const skills = activity?.skills ?? [];
  if (skills.length === 0) return '';
  const items = skills.map((s) =>
    plainItem(`${CYAN}${s.name}${RESET}${s.count > 1 ? ` ${GRAY}×${s.count}${RESET}` : ''}`),
  );
  return packLine(`${INDENT}${DONE} Skills ${GRAY}(${skills.length}):${RESET} `, ', ', items, budget, MAX_NAME_ITEMS);
}

function mcpGlyph(server: McpServerEntry): string {
  if (server.running > 0) return `${RUNNING} `;
  return server.lastError ? `${FAILED} ` : '';
}

export function buildMcpsLine(activity: TranscriptActivity | null, budget: number): string {
  const mcps = activity?.mcps ?? [];
  if (mcps.length === 0) return '';
  const head = mcps.some((m) => m.running > 0) ? RUNNING : mcps.some((m) => m.lastError) ? FAILED : DONE;
  const items = mcps.map((m) => plainItem(`${mcpGlyph(m)}${CYAN}${m.name}${RESET}`));
  return packLine(`${INDENT}${head} MCPs ${GRAY}(${mcps.length}):${RESET} `, ', ', items, budget, MAX_NAME_ITEMS);
}

function agentGlyph(agent: AgentEntry): string {
  if (agent.status === 'running') return RUNNING;
  return agent.status === 'error' ? FAILED : DONE;
}

function agentItem(agent: AgentEntry, nowMs: number): Packable {
  const desc =
    agent.description.length > 0 ? `${GRAY}: ${truncateText(agent.description, MAX_AGENT_DESC_LEN)}${RESET}` : '';
  const elapsedMs = (agent.endMs ?? nowMs) - agent.startMs;
  const elapsed = elapsedMs >= 1000 ? ` ${GRAY}${fmtDuration(elapsedMs / 1000)}${RESET}` : '';
  const bg = agent.background ? `${GRAY}&${RESET}` : '';
  const name = `${BRIGHT_MAGENTA}${agent.type}${RESET}${bg}`;
  return {
    full: `${agentGlyph(agent)} ${name}${desc}${elapsed}`,
    fit: (maxCols) =>
      `${agentGlyph(agent)} ${BRIGHT_MAGENTA}${truncateToWidth(agent.type, Math.max(1, maxCols - 2))}${RESET}`,
  };
}

/** Running agents first, then the most recently finished. */
function orderAgents(agents: readonly AgentEntry[]): AgentEntry[] {
  const running = agents.filter((a) => a.status === 'running').sort((a, b) => b.startMs - a.startMs);
  const finished = agents
    .filter((a) => a.status !== 'running')
    .sort((a, b) => (b.endMs ?? b.startMs) - (a.endMs ?? a.startMs));
  return [...running, ...finished];
}

export function buildAgentsLine(input: HudRenderInput, budget: number): string {
  const agents = input.activity?.agents ?? [];
  const max = input.config.maxAgentChips;
  if (agents.length === 0 || max <= 0) return '';
  const running = agents.filter((a) => a.status === 'running').length;
  const head = running > 0 ? RUNNING : agents.some((a) => a.status === 'error') ? FAILED : DONE;
  const prefix = `${INDENT}${head} Agents ${GRAY}(${running}/${agents.length}):${RESET} `;
  const items = orderAgents(agents).map((a) => agentItem(a, input.nowMs));
  return packLine(prefix, SUB_SEP, items, budget, max);
}

export function buildTodosLine(activity: TranscriptActivity | null, budget: number): string {
  const todos = activity?.todos ?? [];
  if (todos.length === 0) return '';
  const done = todos.filter((t) => t.status === 'completed').length;
  const progress = `${GRAY}(${done}/${todos.length})${RESET}`;
  const current = todos.find((t) => t.status === 'in_progress');
  if (current) {
    return truncateToWidth(
      `${INDENT}${YELLOW}▸${RESET} ${truncateText(current.content, MAX_TODO_LEN)} ${progress}`,
      budget,
    );
  }
  if (done === todos.length) return `${INDENT}${DONE} All todos complete ${progress}`;
  return `${INDENT}${YELLOW}▸${RESET} Todos ${progress}`;
}

interface SummaryChip {
  readonly text: string;
  readonly weight: number;
}

/** One-row summary for `compact`: chips ordered by attention (running, failed, then the rest). */
export function buildActivitySummaryLine(input: HudRenderInput, budget: number): string {
  const activity = input.activity;
  if (!activity) return '';
  const chips: SummaryChip[] = [];
  const toolCalls = activity.completed.reduce((sum, t) => sum + t.count, 0) + activity.running.length;
  if (toolCalls > 0) {
    const running = activity.running[0];
    const label = running ? `${GRAY}:${RESET} ${CYAN}${running.name}${RESET}` : '';
    chips.push({
      text: `${running ? RUNNING : DONE} Tools ${GRAY}(${toolCalls})${RESET}${label}`,
      weight: running ? 3 : 0,
    });
  }
  if (activity.mcps.length > 0) {
    const run = activity.mcps.some((m) => m.running > 0);
    const err = activity.mcps.some((m) => m.lastError);
    const glyph = run ? RUNNING : err ? FAILED : DONE;
    chips.push({ text: `${glyph} MCPs ${GRAY}(${activity.mcps.length})${RESET}`, weight: run ? 3 : err ? 2 : 0 });
  }
  if (activity.agents.length > 0) {
    const running = activity.agents.filter((a) => a.status === 'running').length;
    const err = activity.agents.some((a) => a.status === 'error');
    const glyph = running > 0 ? RUNNING : err ? FAILED : DONE;
    chips.push({
      text: `${glyph} Agents ${GRAY}(${running}/${activity.agents.length})${RESET}`,
      weight: running > 0 ? 3 : err ? 2 : 0,
    });
  }
  if (activity.skills.length > 0)
    chips.push({ text: `${DONE} Skills ${GRAY}(${activity.skills.length})${RESET}`, weight: 0 });
  const todos = activity.todos;
  if (todos.length > 0) {
    const done = todos.filter((t) => t.status === 'completed').length;
    const glyph = done === todos.length ? DONE : `${YELLOW}▸${RESET}`;
    chips.push({ text: `${glyph} Todos ${GRAY}${done}/${todos.length}${RESET}`, weight: done < todos.length ? 1 : 0 });
  }
  const ordered = chips.map((c, i) => ({ ...c, i })).sort((a, b) => b.weight - a.weight || a.i - b.i);
  return packLine(
    INDENT,
    SEP,
    ordered.map((c) => plainItem(c.text)),
    budget,
  );
}
