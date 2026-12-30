export declare function parseStdin(text: string): StdinData;

export declare const LINE_IDS: readonly ["identity", "usage", "activity", "tools", "skills", "mcps", "agents", "todos"];

export type LineId = (typeof LINE_IDS)[number];

export declare const SEGMENT_IDS: readonly ["model", "git", "duration", "badges", "cost", "perf", "context", "quota"];

export type SegmentId = (typeof SEGMENT_IDS)[number];

export type Segments = Readonly<Record<SegmentId, boolean>>;

export declare const PRESET_IDS: readonly ["full", "compact", "minimal", "zen"];

export type PresetId = (typeof PRESET_IDS)[number];

export declare const COST_CURRENCIES: readonly ["usd", "cny", "both"];

export type CostCurrency = (typeof COST_CURRENCIES)[number];

export interface HudConfig {
	readonly preset: PresetId;
	readonly lines: readonly LineId[];
	readonly segments: Segments;
	readonly costCurrency: CostCurrency;
	readonly usdToCnyRate: number;
	readonly maxAgentChips: number;
}

export declare const DEFAULT_TERM_WIDTH = 120;

export declare const NARROW_WIDTH = 100;

export interface PresetSpec {
	readonly lines: readonly LineId[];
	readonly segments: Segments;
}

export declare const PRESETS: Readonly<Record<PresetId, PresetSpec>>;

export declare function defaultConfig(preset?: PresetId): HudConfig;

export declare function isLineId(value: unknown): value is LineId;

export declare function isSegmentId(value: unknown): value is SegmentId;

export declare function isPresetId(value: unknown): value is PresetId;

export declare function isCostCurrency(value: unknown): value is CostCurrency;

export declare function resolveConfig(raw: unknown): HudConfig;

export interface RateLimitWindow {
	readonly used_percentage?: number | null;
	readonly resets_at?: number | null;
}

export interface ContextUsage {
	readonly input_tokens?: number;
	readonly output_tokens?: number;
	readonly cache_creation_input_tokens?: number;
	readonly cache_read_input_tokens?: number;
}

export interface StdinData {
	readonly session_id?: string;
	readonly transcript_path?: string;
	readonly cwd?: string;
	readonly version?: string;
	readonly workspace?: {
		readonly current_dir?: string;
		readonly project_dir?: string;
	} | null;
	readonly model?: {
		readonly id?: string;
		readonly display_name?: string;
	} | null;
	readonly context_window?: {
		readonly context_window_size?: number | null;
		readonly current_usage?: ContextUsage | null;
		readonly used_percentage?: number | null;
	} | null;
	readonly cost?: {
		readonly total_cost_usd?: number | null;
		readonly total_duration_ms?: number | null;
		readonly total_api_duration_ms?: number | null;
		readonly total_lines_added?: number | null;
		readonly total_lines_removed?: number | null;
	} | null;
	readonly rate_limits?: {
		readonly five_hour?: RateLimitWindow | null;
		readonly seven_day?: RateLimitWindow | null;
	} | null;
	readonly effort?: {
		readonly level?: string;
	} | null;
	readonly exceeds_200k_tokens?: boolean;
}

export type ToolStatus = "running" | "completed" | "error";

export interface RunningTool {
	readonly id: string;
	readonly name: string;
	readonly target: string;
	readonly startMs: number;
}

export interface CountEntry {
	readonly name: string;
	readonly count: number;
	readonly errors: number;
	readonly lastMs: number;
}

export interface McpServerEntry {
	readonly name: string;
	readonly calls: number;
	readonly running: number;
	readonly lastError: boolean;
	readonly lastMs: number;
}

export interface AgentEntry {
	readonly id: string;
	readonly type: string;
	readonly description: string;
	readonly model: string;
	readonly status: ToolStatus;
	readonly background: boolean;
	readonly startMs: number;
	readonly endMs: number | null;
}

export type TodoStatus = "pending" | "in_progress" | "completed";

export interface TodoItem {
	readonly content: string;
	readonly status: TodoStatus;
}

export interface TranscriptActivity {
	readonly running: readonly RunningTool[];
	readonly completed: readonly CountEntry[];
	readonly skills: readonly CountEntry[];
	readonly mcps: readonly McpServerEntry[];
	readonly agents: readonly AgentEntry[];
	readonly todos: readonly TodoItem[];
	readonly effort: string | null;
	readonly contextTokens: number | null;
	readonly cacheHitPct: number | null;
	/** Prompt-cache hit drop (percentage points) versus the previous request, when anomalous. */
	readonly cacheDropPp: number | null;
	/** Time to first token of the latest main-thread request. */
	readonly ttftMs: number | null;
	readonly compactions: number;
	/** Decode speed of the latest main-thread response (output incl. thinking, first token to last block). */
	readonly decodeTokensPerSec: number | null;
}

export interface GitStatusInfo {
	readonly branch: string;
	readonly dirty: boolean;
	readonly changedFiles: number;
	readonly staged: number;
	readonly modified: number;
	readonly deleted: number;
	readonly renamed: number;
	readonly untracked: number;
	readonly conflicted: number;
	readonly stash: number;
	readonly ahead: number;
	readonly behind: number;
	readonly diffAdded: number;
	readonly diffDeleted: number;
}

export interface ProgressAction {
	readonly kind: "read" | "search" | "edit" | "run" | "tool" | "think" | "reply";
	readonly target: string;
}

export interface ProgressJobBase {
	readonly name: string;
	readonly title: string;
	readonly startedAtMs: number;
	/** Last sign of life from the agent. */
	readonly lastAtMs: number;
	readonly action: ProgressAction | null;
	readonly steps: number;
	readonly reason: string;
}

export type ProgressJob = ProgressJobBase & ({
	readonly state: "queued" | "running";
	readonly endedAtMs: null;
} | {
	readonly state: "success" | "failed" | "timeout" | "timeout_partial" | "cancelled";
	readonly endedAtMs: number;
});

export interface ProgressFile {
	readonly pid: number;
	/** Dispatching client, or an empty string when the writer could not tell. */
	readonly caller: string;
	readonly sessionId: string | undefined;
	readonly cwd: string;
	readonly closedAtMs: number | null;
	readonly jobs: readonly ProgressJob[];
}

export interface ProgressRun extends ProgressFile {
	readonly isDispatcherAlive: boolean;
}

export interface HudRenderInput {
	readonly data: StdinData;
	readonly config: HudConfig;
	readonly activity: TranscriptActivity | null;
	readonly git: GitStatusInfo | null;
	/** Optional so `formatHud` callers written before it keep compiling. */
	readonly agentProgress?: readonly ProgressRun[];
	readonly termWidth: number;
	readonly nowMs: number;
}

export interface FormatOptions {
	readonly color: boolean;
}

export declare function formatHud(input: HudRenderInput, options?: FormatOptions): string[];
