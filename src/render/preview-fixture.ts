import type { GitStatusInfo, StdinData, TranscriptActivity } from '../domain/types.ts';

const MIN = 60_000;

/** Deterministic sample session used by `preview` and render tests. */
export function previewFixture(nowMs: number): {
  readonly data: StdinData;
  readonly activity: TranscriptActivity;
  readonly git: GitStatusInfo;
} {
  const nowSec = nowMs / 1000;
  return {
    data: {
      session_id: 'preview',
      cwd: '/Users/me/work/claude-hud',
      workspace: { current_dir: '/Users/me/work/claude-hud', project_dir: '/Users/me/work/claude-hud' },
      model: { id: 'claude-opus-5-5', display_name: 'Opus 5.5' },
      effort: { level: 'xhigh' },
      context_window: {
        context_window_size: 200_000,
        current_usage: { input_tokens: 6, cache_creation_input_tokens: 3_900, cache_read_input_tokens: 64_100 },
        used_percentage: 34,
      },
      cost: {
        total_cost_usd: 4.186,
        total_duration_ms: 47 * MIN,
        total_api_duration_ms: 920_000,
        total_lines_added: 503,
        total_lines_removed: 149,
      },
      rate_limits: {
        five_hour: { used_percentage: 24, resets_at: Math.floor(nowSec + 3 * 3600 + 15 * 60) },
        seven_day: { used_percentage: 58, resets_at: Math.floor(nowSec + 4 * 86_400 + 7 * 3600) },
      },
    },
    activity: {
      running: [{ id: 't9', name: 'Bash', target: 'pnpm verify', startMs: nowMs - 12_000 }],
      completed: [
        { name: 'Read', count: 14, errors: 0, lastMs: nowMs - MIN },
        { name: 'Edit', count: 6, errors: 0, lastMs: nowMs - 2 * MIN },
        { name: 'Grep', count: 5, errors: 0, lastMs: nowMs - 3 * MIN },
        { name: 'Bash', count: 4, errors: 1, lastMs: nowMs - 4 * MIN },
        { name: 'Write', count: 2, errors: 0, lastMs: nowMs - 5 * MIN },
        { name: 'WebFetch', count: 1, errors: 0, lastMs: nowMs - 9 * MIN },
      ],
      skills: [
        { name: 'tdd', count: 2, errors: 0, lastMs: nowMs - 6 * MIN },
        { name: 'codebase-design', count: 1, errors: 0, lastMs: nowMs - 20 * MIN },
      ],
      mcps: [
        { name: 'context7', calls: 3, running: 1, lastError: false, lastMs: nowMs },
        { name: 'github', calls: 2, running: 0, lastError: false, lastMs: nowMs - 8 * MIN },
      ],
      agents: [
        {
          id: 'a1',
          type: 'Explore',
          description: 'Map transcript host contract',
          model: 'claude-haiku-5-5',
          status: 'running',
          background: false,
          startMs: nowMs - 2 * MIN,
          endMs: null,
        },
        {
          id: 'a2',
          type: 'general-purpose',
          description: 'Audit settings writer',
          model: 'claude-sonnet-5-5',
          status: 'completed',
          background: true,
          startMs: nowMs - 15 * MIN,
          endMs: nowMs - 9 * MIN,
        },
      ],
      todos: [
        { content: 'Scaffold collectors', status: 'completed' },
        { content: 'Render identity and usage rows', status: 'completed' },
        { content: 'Wire statusLine with backup', status: 'in_progress' },
        { content: 'Write README', status: 'pending' },
      ],
      effort: 'xhigh',
      contextTokens: 68_006,
      cacheHitPct: 94.3,
      cacheDropPp: null,
      ttftMs: 1_600,
      compactions: 1,
      decodeTokensPerSec: 118.4,
    },
    git: {
      branch: 'main',
      dirty: true,
      changedFiles: 6,
      staged: 2,
      modified: 3,
      deleted: 0,
      renamed: 0,
      untracked: 1,
      conflicted: 0,
      stash: 1,
      ahead: 1,
      behind: 0,
      diffAdded: 503,
      diffDeleted: 149,
    },
  };
}
