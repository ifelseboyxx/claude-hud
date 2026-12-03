export const RESET = '\x1b[0m';
export const BOLD = '\x1b[1m';
export const GREEN = '\x1b[32m';
export const YELLOW = '\x1b[33m';
export const MAGENTA = '\x1b[35m';
export const CYAN = '\x1b[36m';
export const GRAY = '\x1b[90m';
export const BRIGHT_RED = '\x1b[91m';
export const BRIGHT_GREEN = '\x1b[92m';
export const BRIGHT_YELLOW = '\x1b[93m';
export const BRIGHT_BLUE = '\x1b[94m';
export const BRIGHT_MAGENTA = '\x1b[95m';
export const BRIGHT_CYAN = '\x1b[96m';
export const BRIGHT_WHITE = '\x1b[97m';

export const SEP: string = ` ${GRAY}│${RESET} `;
export const SUB_SEP: string = ` ${GRAY}|${RESET} `;
export const DOT_SEP: string = ` ${GRAY}·${RESET} `;

const BAR_CELLS = 10;
const ESC = String.fromCharCode(0x1b);
const BEL = String.fromCharCode(0x07);
const ANSI_RE = new RegExp(`${ESC}(?:\\[[0-9;]*m|\\][\\s\\S]*?(?:${BEL}|${ESC}\\\\))`, 'g');
const ZERO_WIDTH_RE = /^[\p{Mn}\p{Me}\p{Cf}]$/u;

export function stripAnsi(text: string): string {
  return text.replace(ANSI_RE, '');
}

function isWideCodePoint(cp: number): boolean {
  return (
    cp >= 0x1100 &&
    (cp <= 0x115f ||
      cp === 0x2329 ||
      cp === 0x232a ||
      (cp >= 0x2e80 && cp <= 0x3247 && cp !== 0x303f) ||
      (cp >= 0x3250 && cp <= 0x4dbf) ||
      (cp >= 0x4e00 && cp <= 0xa4c6) ||
      (cp >= 0xa960 && cp <= 0xa97c) ||
      (cp >= 0xac00 && cp <= 0xd7a3) ||
      (cp >= 0xf900 && cp <= 0xfaff) ||
      (cp >= 0xfe10 && cp <= 0xfe19) ||
      (cp >= 0xfe30 && cp <= 0xfe6b) ||
      (cp >= 0xff01 && cp <= 0xff60) ||
      (cp >= 0xffe0 && cp <= 0xffe6) ||
      (cp >= 0x1f000 && cp <= 0x3fffd))
  );
}

function charWidth(ch: string): number {
  if (ZERO_WIDTH_RE.test(ch)) return 0;
  return isWideCodePoint(ch.codePointAt(0) ?? 0) ? 2 : 1;
}

export function visibleLen(text: string): number {
  let cols = 0;
  for (const ch of stripAnsi(text)) cols += charWidth(ch);
  return cols;
}

/** Truncates to `maxCols` visible columns with a trailing `…`; styling is dropped when truncation happens. */
export function truncateToWidth(text: string, maxCols: number): string {
  const limit = Math.floor(maxCols);
  if (!Number.isFinite(limit) || limit <= 0) return '';
  if (visibleLen(text) <= limit) return text;
  if (limit === 1) return '…';
  let out = '';
  let cols = 0;
  for (const ch of stripAnsi(text)) {
    const w = charWidth(ch);
    if (cols + w > limit - 1) break;
    out += ch;
    cols += w;
  }
  return `${out}…`;
}

export function colorForUsedPct(pct: number): string {
  if (pct >= 80) return BRIGHT_RED;
  if (pct >= 50) return BRIGHT_YELLOW;
  return BRIGHT_CYAN;
}

export function colorForRemainingPct(pct: number): string {
  if (pct < 20) return BRIGHT_RED;
  if (pct < 50) return BRIGHT_YELLOW;
  return BRIGHT_GREEN;
}

export function renderBar(pct: number): string {
  const clamped = Math.max(0, Math.min(100, pct));
  let filled = Math.round((clamped / 100) * BAR_CELLS);
  if (clamped > 0 && filled === 0) filled = 1;
  return `${colorForUsedPct(clamped)}${'█'.repeat(filled)}${GRAY}${'░'.repeat(BAR_CELLS - filled)}${RESET}`;
}
