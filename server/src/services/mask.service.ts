/**
 * Secret values are masked before AngelEye writes them; names are kept and the shape stays.
 * A port of secret_guard.py (appyrigs, secret-guard 24 Dec 2026): change the two together.
 */
import { logger } from '../config/logger.js';

export const MASK = '[MASKED]';
export const COULD_NOT_MASK = '[could not be masked]';

/** What Python's `\s` matches; JavaScript's own takes in U+FEFF and leaves out U+001C-1F and U+0085. */
const WS = String.raw`\t-\r\x1c-\x20\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000`;
const START = String.raw`(?<![A-Za-z0-9_\-])`;

const PREFIXED = [
  String.raw`(sk-ant-)[A-Za-z0-9_\-]{12,}`,
  // plain sk-: needs a digit and a capital, so kebab-case names are left alone
  String.raw`(sk-(?:proj-|svcacct-|admin-)?)(?!ant-)(?=[A-Za-z0-9_\-]*\p{Nd})(?=[A-Za-z0-9_\-]*[A-Z])[A-Za-z0-9_\-]{20,}`,
  String.raw`(gh[pousr]_)[A-Za-z0-9]{20,}`,
  String.raw`(github_pat_)[A-Za-z0-9_]{20,}`,
  String.raw`(gsk_)[A-Za-z0-9]{20,}`,
  String.raw`(AKIA)[0-9A-Z]{16}(?![0-9A-Z])`,
  String.raw`(xox[abposr]-)[A-Za-z0-9\-]{10,}`,
].map((p) => new RegExp(START + p, 'gu'));

const NAME = String.raw`(?:token|secret|password|api[_\-]?key)`;
const QUOTE = String.raw`\\?["']`;
const QUOTED = String.raw`([^"'${WS}\\]{16,})`;
/** Each is (kept)(value). `i` only reaches the names and "bearer": nothing else has letters to fold. */
const NAMED = [
  // "name": "value"  'name': 'value'  and the backslash-escaped form
  String.raw`(${NAME}${QUOTE}[${WS}]*:[${WS}]*${QUOTE})${QUOTED}`,
  // NAME="value"  name = 'value'
  String.raw`(${NAME}[${WS}]*=[${WS}]*${QUOTE})${QUOTED}`,
  // Authorization: Bearer value
  String.raw`((?<![\p{L}\p{N}_])bearer[${WS}]+)([A-Za-z0-9_\-.=+\/]{16,})`,
  // NAME=value
  String.raw`(${NAME}=)([^${WS}"'${'`'};&|\(\)<>\[\]\\,]{16,})(?![\(\[])`,
].map((p) => new RegExp(p, 'giu'));

/** Values that are a reference or a placeholder, not a secret. */
const NOT_A_VALUE = [
  /^(?:[$<{%*/~]|\.{1,2}\/|https?:|\[MASKED)/, // variable, placeholder, path, url
  /^[A-Za-z_]+(?:\??\.[A-Za-z_][A-Za-z0-9_]*)+(?=\n?$)/, // process.env.X, config.apiKey
  /\[MASKED\]/,
];
/**
 * Names that end in "token" but only mark a place or a conversation; agents need these values
 * (OpenRig resume tokens, next-page and sync tokens from Gmail, Calendar and Drive).
 */
const HARMLESS = /(?:page|resume|sync|continuation|cursor)[_-]?(?:token)?(?=\n?$)/iu;
const SECRET_KEY = new RegExp(`${NAME}(?=\\n?$)`, 'iu');
const DIGIT = /[\p{Nd}²³¹⁰⁴-⁹₀-₉]/u;
const SPACE = new RegExp(`[${WS}]`);
/** An image or other binary payload. Text that is only called `data` does not look like this. */
const BASE64 = /^(?:data:[^,"'{}]{0,100},)?[A-Za-z0-9+/=\r\n]*$/;

const isValue = (v: string) => DIGIT.test(v) && !NOT_A_VALUE.some((rx) => rx.test(v));
/** Python counts characters, not UTF-16 units. */
const isShort = (s: string) => s.length < 32 && [...s].length < 16;

function named(match: string, keep: string, value: string, offset: number, whole: string) {
  const before = [...whole.slice(Math.max(0, offset - 40), offset)].slice(-20).join('');
  return HARMLESS.test(before) || !isValue(value) ? match : keep + MASK;
}

export function maskText(text: string): string {
  if (isShort(text)) return text;
  let out = text;
  for (const rx of PREFIXED) out = out.replace(rx, `$1${MASK}`);
  for (const rx of NAMED) out = out.replace(rx, named);
  return out;
}

/** Same shape back, strings masked. A key that names a secret masks its value. */
export function mask(value: unknown, key = ''): unknown {
  if (typeof value === 'string') {
    if (SECRET_KEY.test(key) && !HARMLESS.test(key) && !isShort(value)) {
      if (!SPACE.test(value) && isValue(value)) return MASK;
    }
    if ((key === 'base64' || key === 'data') && BASE64.test(value)) return value;
    return maskText(value);
  }
  if (Array.isArray(value)) return value.map((v) => mask(v));
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, mask(v, k)]));
}

/** Ids and paths: what is still needed to file an event whose texts had to go. */
const KEPT_WHEN_BLANKED = new Set(
  (
    'session_id hook_event_name cwd transcript_path tool_name tool_use_id prompt_id agent_id ' +
    'agent_type stop_hook_active id ts source event tool raw_uuid'
  ).split(' ')
);

function blank(value: unknown): unknown {
  if (value === null || typeof value !== 'object') {
    return typeof value === 'string' ? COULD_NOT_MASK : value;
  }
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [
      k,
      KEPT_WHEN_BLANKED.has(k) && typeof v !== 'object'
        ? v
        : v !== null && typeof v === 'object'
          ? COULD_NOT_MASK
          : blank(v),
    ])
  );
}

/**
 * mask(), and never a throw: what cannot be masked is replaced, so that an event is neither lost nor
 * stored as it came. The log line carries no text, and no error either: a message can quote its input.
 */
export function maskOrBlank<T>(value: T): T {
  try {
    return mask(value) as T;
  } catch {
    logger.error('Could not mask a value: its texts were replaced');
    return blank(value) as T;
  }
}
