// Built from char codes so the source stays free of literal control characters.
const ESC = String.fromCharCode(0x1b);
const BEL = String.fromCharCode(0x07);

// CSI, OSC / DCS / SOS / PM / APC (terminated or not), and lone two-byte escapes.
const ESCAPE_SEQ_RE = new RegExp(
  `${ESC}(?:\\[[0-?]*[ -/]*[@-~]|[\\]PX^_][\\s\\S]*?(?:${BEL}|${ESC}\\\\|$)|[\\s\\S]?)`,
  'g',
);
// 8-bit C1 introducers carry payloads the same way.
const C1_SEQ_RE = new RegExp(
  '[\\u009b][0-?]*[ -/]*[@-~]|[\\u009d\\u0090\\u0098\\u009e\\u009f][\\s\\S]*?(?:\\u009c|$)',
  'g',
);
const chr = (code: number): string => String.fromCharCode(code);
const CONTROL_RE = new RegExp(`[${chr(0x00)}-${chr(0x08)}${chr(0x0b)}-${chr(0x1f)}${chr(0x7f)}-${chr(0x9f)}]`, 'g');
const BIDI_RE = new RegExp('[\\u061c\\u200e\\u200f\\u202a-\\u202e\\u2066-\\u2069]', 'g');

/** Strips terminal escape sequences, control characters and bidi overrides from untrusted text. */
function sanitizeTerminalText(raw: string): string {
  return raw.replace(ESCAPE_SEQ_RE, '').replace(C1_SEQ_RE, '').replace(CONTROL_RE, '').replace(BIDI_RE, '');
}

/** Single-line label: sanitized, whitespace collapsed, trimmed. */
export function sanitizeTerminalLabel(raw: string): string {
  return sanitizeTerminalText(raw).replace(/\s+/g, ' ').trim();
}

const GRAPHEMES = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** Truncates by user-perceived characters so emoji and combining sequences are never split. */
export function truncateText(text: string, max: number): string {
  const graphemes = Array.from(GRAPHEMES.segment(text), (part) => part.segment);
  return graphemes.length <= max ? text : `${graphemes.slice(0, Math.max(0, max - 1)).join('')}…`;
}
