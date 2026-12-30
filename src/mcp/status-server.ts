import { readProjectFrame } from '../collectors/last-frame.ts';
import { collectRenderInput } from '../collectors/render-input.ts';
import { parseStdin } from '../collectors/stdin.ts';
import { fmtDuration, MS_PER_SEC } from '../domain/format.ts';
import { CLAUDE_HUD_VERSION, isFiniteNum, isRecord } from '../domain/guards.ts';
import { formatHud } from '../render/format-hud.ts';
import {
  INVALID_PARAMS,
  JsonRpcError,
  METHOD_NOT_FOUND,
  startStdioRpcServer,
  type StdioRpcServerHandle,
} from './stdio-rpc.ts';

export const MCP_PROTOCOL_VERSION: string = '2025-06-18';
export const STATUS_TOOL_NAME: string = 'hud_status';
const MIN_WIDTH = 40;
const MAX_WIDTH = 240;

export interface StatusServerContext {
  readonly env: NodeJS.ProcessEnv;
  /** Directory Claude Code started this server in; frames are looked up by it. */
  readonly projectDir: string;
  readonly nowMs: () => number;
}

interface ToolDefinition {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly inputSchema: Readonly<Record<string, unknown>>;
  readonly annotations: { readonly readOnlyHint: boolean; readonly openWorldHint: boolean };
}

const STATUS_TOOL: ToolDefinition = {
  name: STATUS_TOOL_NAME,
  title: 'Claude HUD status',
  description:
    "Read-only snapshot of this project's Claude Code session as last rendered by the claude-hud status line: model and effort, context fill, 5h/7d quota, cost, Git, and active tools, skills, MCPs, agents and todos. With several windows open in one project, it shows the one that rendered last.",
  inputSchema: {
    type: 'object',
    properties: {
      width: { type: 'integer', minimum: MIN_WIDTH, maximum: MAX_WIDTH, description: 'Render width in columns' },
    },
    additionalProperties: false,
  },
  annotations: { readOnlyHint: true, openWorldHint: false },
};

interface InitializeResult {
  readonly protocolVersion: string;
  readonly capabilities: { readonly tools: { readonly listChanged: boolean } };
  readonly serverInfo: { readonly name: string; readonly version: string };
}

interface ToolsListResult {
  readonly tools: readonly ToolDefinition[];
}

interface ToolCallResult {
  readonly content: readonly { readonly type: 'text'; readonly text: string }[];
  readonly isError: boolean;
}

type EmptyResult = Record<string, never>;

export type StatusRpcResult = InitializeResult | ToolsListResult | ToolCallResult | EmptyResult;

function parseWidth(args: Record<string, unknown>): number | null {
  const width = args.width;
  if (width === undefined) return null;
  if (!isFiniteNum(width) || !Number.isInteger(width) || width < MIN_WIDTH || width > MAX_WIDTH) {
    throw new JsonRpcError(INVALID_PARAMS, `width must be an integer ${MIN_WIDTH}..${MAX_WIDTH}`);
  }
  return width;
}

/** Plain-text HUD for the project's latest frame; read-only apart from the collectors' own caches. */
function renderStatusText(ctx: StatusServerContext, args: Record<string, unknown>): string {
  const width = parseWidth(args);
  const frame = readProjectFrame(ctx.projectDir, ctx.env);
  if (frame === null) {
    return `claude-hud: no status line frame for ${ctx.projectDir} yet. Run /terminal-hud:hud setup, then let Claude Code render the status line once.`;
  }
  const nowMs = ctx.nowMs();
  const termWidth = width ?? frame.termWidth;
  const input = collectRenderInput(parseStdin(frame.stdin), { env: ctx.env, nowMs, termWidth });
  const lines = formatHud(input, { color: false });
  const age = fmtDuration(Math.max(0, nowMs - frame.atMs) / MS_PER_SEC);
  return [`claude-hud status (frame ${age} old, ${termWidth} cols):`, ...lines].join('\n');
}

export function handleStatusRpc(
  ctx: StatusServerContext,
  method: string,
  params: Record<string, unknown>,
): StatusRpcResult {
  switch (method) {
    case 'initialize':
      return {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'claude-hud', version: CLAUDE_HUD_VERSION },
      };
    case 'ping':
      return {};
    case 'tools/list':
      return { tools: [STATUS_TOOL] };
    case 'tools/call': {
      if (params.name !== STATUS_TOOL_NAME)
        throw new JsonRpcError(INVALID_PARAMS, `Unknown tool: ${String(params.name)}`);
      const text = renderStatusText(ctx, isRecord(params.arguments) ? params.arguments : {});
      return { content: [{ type: 'text', text }], isError: false };
    }
    default:
      throw new JsonRpcError(METHOD_NOT_FOUND, `Method not found: ${method}`);
  }
}

export function startStatusServer(
  ctx: StatusServerContext,
  stdin: NodeJS.ReadableStream,
  stdout: NodeJS.WritableStream,
): StdioRpcServerHandle {
  return startStdioRpcServer({
    stdin,
    stdout,
    handleRequest: (method, params) => handleStatusRpc(ctx, method, params),
  });
}
