import { isFiniteNum, isRecord, nonEmptyStr } from '../domain/guards.ts';
import type { ContextUsage, RateLimitWindow, StdinData } from '../domain/types.ts';

function str(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function num(value: unknown): number | undefined {
  return isFiniteNum(value) ? value : undefined;
}

function rec(value: unknown): Record<string, unknown> | undefined {
  return isRecord(value) ? value : undefined;
}

function rateWindow(value: unknown): RateLimitWindow | null {
  const r = rec(value);
  return r ? { used_percentage: num(r.used_percentage) ?? null, resets_at: num(r.resets_at) ?? null } : null;
}

function usage(value: unknown): ContextUsage | null {
  const u = rec(value);
  if (!u) return null;
  return {
    input_tokens: num(u.input_tokens),
    output_tokens: num(u.output_tokens),
    cache_creation_input_tokens: num(u.cache_creation_input_tokens),
    cache_read_input_tokens: num(u.cache_read_input_tokens),
  };
}

/** The project a frame belongs to: Claude Code's launch directory, falling back to the current one. */
export function projectDirOf(data: StdinData): string | undefined {
  return nonEmptyStr(data.workspace?.project_dir) ?? nonEmptyStr(data.workspace?.current_dir) ?? nonEmptyStr(data.cwd);
}

/** Projects the untrusted stdin JSON onto `StdinData`, dropping anything with the wrong type. */
export function parseStdin(text: string): StdinData {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return {};
  }
  const d = rec(raw);
  if (!d) return {};
  const workspace = rec(d.workspace);
  const model = rec(d.model);
  const ctx = rec(d.context_window);
  const cost = rec(d.cost);
  const limits = rec(d.rate_limits);
  const effort = rec(d.effort);
  return {
    session_id: str(d.session_id),
    transcript_path: str(d.transcript_path),
    cwd: str(d.cwd),
    version: str(d.version),
    workspace: workspace ? { current_dir: str(workspace.current_dir), project_dir: str(workspace.project_dir) } : null,
    model: model ? { id: str(model.id), display_name: str(model.display_name) } : null,
    context_window: ctx
      ? {
          context_window_size: num(ctx.context_window_size) ?? null,
          current_usage: usage(ctx.current_usage),
          used_percentage: num(ctx.used_percentage) ?? null,
        }
      : null,
    cost: cost
      ? {
          total_cost_usd: num(cost.total_cost_usd) ?? null,
          total_duration_ms: num(cost.total_duration_ms) ?? null,
          total_api_duration_ms: num(cost.total_api_duration_ms) ?? null,
          total_lines_added: num(cost.total_lines_added) ?? null,
          total_lines_removed: num(cost.total_lines_removed) ?? null,
        }
      : null,
    rate_limits: limits ? { five_hour: rateWindow(limits.five_hour), seven_day: rateWindow(limits.seven_day) } : null,
    effort: effort ? { level: str(effort.level) } : null,
    exceeds_200k_tokens: d.exceeds_200k_tokens === true,
  };
}
