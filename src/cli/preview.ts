import { readHudConfig } from '../collectors/config-store.ts';
import { readLatestFrame } from '../collectors/last-frame.ts';
import { collectRenderInput } from '../collectors/render-input.ts';
import { parseStdin } from '../collectors/stdin.ts';
import { defaultConfig, type HudConfig, PRESET_IDS, type PresetId } from '../domain/config.ts';
import { BOLD, GRAY, RESET } from '../render/ansi.ts';
import { formatHud } from '../render/format-hud.ts';
import { previewFixture } from '../render/preview-fixture.ts';

export interface PreviewOptions {
  readonly preset: PresetId | null;
  readonly all: boolean;
  readonly live: boolean;
  /** `null` uses the live frame's host width (or the terminal width for fixtures). */
  readonly width: number | null;
  readonly fallbackWidth: number;
  readonly color: boolean;
  readonly env: NodeJS.ProcessEnv;
  readonly nowMs: number;
}

function renderOnce(config: HudConfig, options: PreviewOptions): { lines: string[]; width: number } {
  if (options.live) {
    const frame = readLatestFrame(options.env);
    if (frame === null) throw new Error('No live frame yet: wire the HUD and let Claude Code render it once.');
    const width = options.width ?? frame.termWidth;
    const input = collectRenderInput(parseStdin(frame.stdin), {
      env: options.env,
      nowMs: options.nowMs,
      termWidth: width,
      config,
    });
    return { lines: formatHud(input, { color: options.color }), width };
  }
  const width = options.width ?? options.fallbackWidth;
  const fixture = previewFixture(options.nowMs);
  return {
    lines: formatHud({ ...fixture, config, termWidth: width, nowMs: options.nowMs }, { color: options.color }),
    width,
  };
}

export function runPreview(options: PreviewOptions): string {
  const presets: readonly (PresetId | null)[] = options.all ? PRESET_IDS : [options.preset];
  const blocks = presets.map((preset) => {
    const config = preset === null ? readHudConfig(options.env) : defaultConfig(preset);
    const { lines, width } = renderOnce(config, options);
    if (!options.all) return lines.join('\n');
    const title = options.color
      ? `${BOLD}${preset}${RESET} ${GRAY}(${width} cols)${RESET}`
      : `${preset} (${width} cols)`;
    return [title, ...lines].join('\n');
  });
  return blocks.join('\n\n');
}
