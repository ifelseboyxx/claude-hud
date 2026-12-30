import type { LineId } from '../domain/config.ts';
import type { HudRenderInput } from '../domain/types.ts';
import {
  buildActivitySummaryLine,
  buildAgentsLine,
  buildMcpsLine,
  buildSkillsLine,
  buildTodosLine,
  buildToolsLine,
} from './activity.ts';
import { buildAgentProgressLines } from './agent-progress.ts';
import { stripAnsi } from './ansi.ts';
import { lineBudget } from './context.ts';
import { buildIdentityLine } from './identity.ts';
import { buildUsageLine } from './usage.ts';

type LineRenderer = (input: HudRenderInput, budget: number) => string;

const LINE_RENDERERS: Readonly<Record<LineId, LineRenderer>> = {
  identity: (input) => buildIdentityLine(input),
  usage: (input) => buildUsageLine(input),
  activity: (input, budget) => buildActivitySummaryLine(input, budget),
  tools: (input, budget) => buildToolsLine(input.activity, budget),
  skills: (input, budget) => buildSkillsLine(input.activity, budget),
  mcps: (input, budget) => buildMcpsLine(input.activity, budget),
  agents: (input, budget) => buildAgentsLine(input, budget),
  todos: (input, budget) => buildTodosLine(input.activity, budget),
};

export interface FormatOptions {
  readonly color: boolean;
}

/** Renders the configured line modules in order, then any dispatched agents; empty lines collapse. Pure. */
export function formatHud(input: HudRenderInput, options: FormatOptions = { color: true }): string[] {
  const budget = lineBudget(input.termWidth);
  const lines = [
    ...input.config.lines.map((id) => LINE_RENDERERS[id](input, budget)),
    ...buildAgentProgressLines(input, budget),
  ].filter((line) => line.length > 0);
  return options.color ? lines : lines.map(stripAnsi);
}
