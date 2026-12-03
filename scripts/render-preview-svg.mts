import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { defaultConfig, type PresetId } from '../src/domain/config.ts';
import { isMainEntry } from '../src/platform/main-entry.ts';
import { formatHud } from '../src/render/format-hud.ts';
import { previewFixture } from '../src/render/preview-fixture.ts';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Fixed clock so the committed asset is reproducible.
const PREVIEW_NOW_MS = Date.UTC(2026, 11, 3, 12, 0, 0);
const PREVIEW_WIDTH_COLS = 120;
const PREVIEW_PRESETS: readonly PresetId[] = ['full', 'compact'];
const LINE_HEIGHT_PX = 22;
const PAD_TOP_PX = 56;
const PAD_BOTTOM_PX = 24;
const SVG_WIDTH_PX = 1080;
const DEFAULT_FILL = '#e2e8f0';
const PROMPT_FILL = '#38bdf8';
const SGR_RE = new RegExp(`${String.fromCharCode(0x1b)}\\[([0-9;]*)m`, 'g');
const SGR_FILLS: Readonly<Record<string, string>> = {
  '32': '#4ade80',
  '33': '#facc15',
  '35': '#c084fc',
  '36': '#22d3ee',
  '90': '#64748b',
  '91': '#f87171',
  '92': '#86efac',
  '93': '#fde047',
  '94': '#60a5fa',
  '95': '#e879f9',
  '96': '#67e8f9',
  '97': '#f8fafc',
};

function escapeXml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

/** Converts one ANSI-colored line into SVG tspans, keeping the HUD's own palette. */
function ansiLineToTspans(line: string): string {
  let fill = DEFAULT_FILL;
  let bold = false;
  let out = '';
  let cursor = 0;
  const flush = (text: string): void => {
    if (text.length === 0) return;
    out += `<tspan fill="${fill}"${bold ? ' font-weight="700"' : ''}>${escapeXml(text)}</tspan>`;
  };
  for (const match of line.matchAll(SGR_RE)) {
    flush(line.slice(cursor, match.index));
    cursor = match.index + match[0].length;
    for (const code of (match[1] ?? '').split(';')) {
      if (code === '' || code === '0') {
        fill = DEFAULT_FILL;
        bold = false;
      } else if (code === '1') {
        bold = true;
      } else {
        fill = SGR_FILLS[code] ?? fill;
      }
    }
  }
  flush(line.slice(cursor));
  return out;
}

export function buildPreviewSvg(): string {
  const fixture = previewFixture(PREVIEW_NOW_MS);
  const displayLines: string[] = [];
  for (const preset of PREVIEW_PRESETS) {
    if (displayLines.length > 0) displayLines.push('');
    displayLines.push(`$ claude-hud preview --preset ${preset}`);
    const input = { ...fixture, config: defaultConfig(preset), termWidth: PREVIEW_WIDTH_COLS, nowMs: PREVIEW_NOW_MS };
    displayLines.push(...formatHud(input, { color: true }));
  }

  const width = SVG_WIDTH_PX;
  const height = PAD_TOP_PX + displayLines.length * LINE_HEIGHT_PX + PAD_BOTTOM_PX;
  const textNodes = displayLines
    .map((line, i) => {
      const y = PAD_TOP_PX + (i + 1) * LINE_HEIGHT_PX;
      const body = line.startsWith('$ ')
        ? `<tspan fill="${PROMPT_FILL}">${escapeXml(line)}</tspan>`
        : ansiLineToTspans(line);
      return `  <text x="24" y="${y}" font-family="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace" font-size="13.5" xml:space="preserve">${body}</text>`;
    })
    .join('\n');

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="claude-hud terminal preview">`,
    `  <rect width="${width}" height="${height}" rx="12" fill="#0f172a" stroke="#1e293b" stroke-width="1.5"/>`,
    '  <circle cx="24" cy="22" r="5.5" fill="#f87171"/>',
    '  <circle cx="42" cy="22" r="5.5" fill="#facc15"/>',
    '  <circle cx="60" cy="22" r="5.5" fill="#4ade80"/>',
    `  <text x="${width / 2}" y="26" text-anchor="middle" fill="#94a3b8" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="12">claude-hud — Claude Code status line HUD</text>`,
    `  <line x1="0" y1="40" x2="${width}" y2="40" stroke="#1e293b" stroke-width="1"/>`,
    textNodes,
    '</svg>',
    '',
  ].join('\n');
}

if (isMainEntry(import.meta.url)) {
  const outPath = path.join(REPO_ROOT, 'assets', 'preview.svg');
  mkdirSync(path.dirname(outPath), { recursive: true });
  writeFileSync(outPath, buildPreviewSvg(), 'utf8');
  process.stdout.write(`[OK] wrote ${outPath}\n`);
}
