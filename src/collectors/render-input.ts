import type { HudConfig } from '../domain/config.ts';
import { nonEmptyStr } from '../domain/guards.ts';
import type { HudRenderInput, StdinData } from '../domain/types.ts';
import { claudeConfigDir, hudCacheDir } from '../platform/paths.ts';
import { collectAgentProgress } from './agent-progress.ts';
import { readHudConfig } from './config-store.ts';
import { collectGit } from './git.ts';
import { collectTranscript } from './transcript.ts';

export interface CollectOptions {
  readonly env: NodeJS.ProcessEnv;
  readonly nowMs: number;
  readonly termWidth: number;
  readonly config?: HudConfig;
}

/** Runs the read-only collectors for one statusline tick. */
export function collectRenderInput(data: StdinData, options: CollectOptions): HudRenderInput {
  const { env, nowMs } = options;
  const config = options.config ?? readHudConfig(env);
  const cacheDir = hudCacheDir(env);
  const transcriptPath = nonEmptyStr(data.transcript_path);
  const activity =
    transcriptPath !== undefined
      ? collectTranscript({ transcriptPath, trustedRoot: claudeConfigDir(env), cacheDir, nowMs })
      : null;
  const cwd = nonEmptyStr(data.workspace?.current_dir) ?? nonEmptyStr(data.cwd);
  const git = config.segments.git && cwd !== undefined ? collectGit(cwd, cacheDir, nowMs) : null;
  const sessionDirs = [data.workspace?.current_dir, data.workspace?.project_dir, data.cwd].flatMap(
    (dir) => nonEmptyStr(dir) ?? [],
  );
  const agentProgress = collectAgentProgress(sessionDirs, nonEmptyStr(data.session_id), env);
  return { data, config, activity, git, agentProgress, termWidth: options.termWidth, nowMs };
}
