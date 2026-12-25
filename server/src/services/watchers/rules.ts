/** Free rules: pure functions, no network, no files. rule_version bumps when these change. */
import { createHash } from 'node:crypto';
import type { AngelEyeEvent } from '@appystack/shared';

// ── Who typed it ─────────────────────────────────────────────────────────────

export interface TypedVerdict {
  typed: boolean;
  /** Only the words David typed (or the paste, when there is nothing else). */
  text: string;
  reason: string;
}

const MACHINE_START = [
  '<agent-message',
  '<teammate-message',
  '<task-notification',
  '<system-reminder',
  '<command-',
  '<local-command',
  'This session is being continued',
  'Session Context:',
  'Stop hook feedback',
  '[Request interrupted',
  'Caveat:',
];
const PASTE_BLOCK = /<pasted_content[^>]*>[\s\S]*?(<\/pasted_content[^>]*>|$)/g;
const SEAT_OPENER = /^(\[?from[ :]|---|\[openrig|openrig|urgent\b|fresh\b|\[?[\w-]+@[\w-]+)/i;
const SEAT_ADDRESS = /\b[\w-]+@(exec|inner-circle|[\w]+-rig)\b|\brig send\b/i;
const BRIEF_OPENER = /^You (are|must|will|have)\b/;

export function typedWords(prompt: string | undefined): TypedVerdict {
  const p = (prompt ?? '').trim();
  const no = (reason: string): TypedVerdict => ({ typed: false, text: '', reason });
  if (p.length < 3) return no('too short');
  if (MACHINE_START.some((m) => p.startsWith(m))) return no('machine message');
  if (/^\/[\w:-]+(\s+(on|off|\S{0,20}))?$/.test(p)) return no('slash command');

  const outside = p.replace(PASTE_BLOCK, ' ').trim();
  if (outside !== p) {
    if (outside.length >= 3) return { typed: true, text: outside, reason: 'words around a paste' };
    const body = p.replace(/<\/?pasted_content[^>]*>/g, ' ').trim();
    if (SEAT_OPENER.test(body) || SEAT_ADDRESS.test(body.slice(0, 300)) || BRIEF_OPENER.test(body))
      return no('paste from a seat');
    return { typed: true, text: body, reason: 'paste only, not seat-like' };
  }
  if (/^(\[from[ :]|From:|---\s*\n)/i.test(p) || /^[\w-]+@[\w-]+\s*[:>]/.test(p))
    return no('seat message');
  if (BRIEF_OPENER.test(p)) return no('job brief to a worker');
  return { typed: true, text: p, reason: 'typed' };
}

// ── Gates ────────────────────────────────────────────────────────────────────

// Tuned on a sample of turns: a wider phrase list passed far too many (aim 15-35%), mostly
// offers ("say go and I'll..."). So only the future tense counts, and offers are dropped.
const FUTURE =
  /\b(i'll|i will|i'm going to|we'll|we will|next i|follow up|come back to|circle back|will do)\b|(^|[.:] )will (send|check|report|follow|fix|add|run|update)\b/;
const OFFER =
  /\b(if you|if it|want me to|say go|say the word|shall i|should i|would you like|tell me|let me know|your call|and i'll|and i will|then i'll)\b/;

export function promiseGate(text: string): boolean {
  const t = text.toLowerCase().replace(/’/g, "'");
  if (t.split(/(?<=[.!?])\s+|\n+/).some((s) => FUTURE.test(s) && !OFFER.test(s))) return true;
  return t.length > 3000 && /(^|\n)#*\s*\**next steps/.test(t);
}

const CLAIM =
  /\b(done|fixed|works|working|complete|completed|shipped|passing|passed|deployed|resolved|verified)\b/i;
const NOT_CLAIM =
  /\b(not|isn't|is not|never|cannot|couldn't|could not|unable to|haven't|hasn't|not yet)\b[^.\n]{0,30}\b(done|fixed|working|works|complete|completed|verified|shipped|deployed|resolved|passing)\b/gi;

export function claimsDone(text: string): boolean {
  return CLAIM.test(text.replace(NOT_CLAIM, ' '));
}

const PROOF_IN_MESSAGE =
  /(https?:\/\/|`[^`]+`|```|(^|\s)(~|\.)?\/[\w.-]+\/[\w./-]+|\b[0-9a-f]{7,40}\b|\b\d+\s*(\/\s*\d+\s*)?(tests?|passed|passing)\b)/i;

const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const CHECK_COMMAND =
  /\b(test|vitest|jest|pytest|rspec|build|typecheck|tsc|lint|curl|playwright|screenshot|git (commit|status|diff|log|push)|check)\b/i;

function isCheck(e: AngelEyeEvent, edited: Set<string>): boolean {
  const tool = e.tool ?? '';
  const summary = (e.tool_summary ?? {}) as Record<string, unknown>;
  if (tool === 'Bash') return CHECK_COMMAND.test(String(summary.command ?? ''));
  if (tool === 'Read') return edited.has(String(summary.file ?? ''));
  return /screenshot|snapshot|browser_/i.test(tool);
}

// --- Free pre-gate for done-no-proof: status / progress / negated / conditional messages ---------

const DONE_WORD =
  '(?:done|complete[d]?|finished|fixed|working|works|resolved|verified|shipped|deployed|passing|passed)';
/** Sentences or clauses that talk about done without claiming it. Removed before the claim re-check. */
const NON_CLAIMS: RegExp[] = [
  // conditional / future: "when the page is done", "once it's fixed", "until it passes"
  new RegExp(`\\b(?:when|once|until|as soon as|if)\\b[^.!?\\n]{0,80}?\\b${DONE_WORD}\\b`, 'gi'),
  // partial counts: "4 of the 12 pages are done"
  new RegExp(`\\b\\d+\\s+of\\s+(?:the\\s+)?\\d+\\b[^.!?\\n]{0,40}?\\b${DONE_WORD}\\b`, 'gi'),
  // negated / nothing-yet sentences
  /[^.!?\n]*\b(?:not|nothing|none|never|isn't|aren't|wasn't|haven't|hasn't|hadn't|didn't|don't|can't)\b[^.!?\n]*\byet\b[^.!?\n]*/gi,
  /[^.!?\n]*\b(?:done|did|have done|'ve done)\s+nothing\b[^.!?\n]*/gi,
  /[^.!?\n]*\b(?:haven't|have not|hasn't|has not|didn't|did not)\s+(?:\w+\s+){0,2}(?:seen|looked|checked|sent|run|ran|written|started|tested|finished)\b[^.!?\n]*/gi,
  // words that look like claims but are not: scare quotes, hand-offs, nouns, verbs of effort
  /["“][^"”\n]{1,30}["”]/g,
  /\b(?:mostly|partly|partially|half|nearly|almost)\s+done\b/gi,
  /\bpassed\s+(?:it\s+|them\s+|the\s+\w+\s+)?(?:all\s+)?(?:on|to|along)\b/gi,
  /\b(?:has|have|would have|will have)\s+done\b/gi,
  /\bdone\s+(?:the\s+same|the\s+way|with)\b/gi,
  /\b(?:wanted|asked|needs?|need to be)\s+done\b/gi,
  /\b(?:a|the|my|one|sent|send|sends)\s+DONE\b|\bDONE\s+(?:to|message|report|went|has been)\b/g,
  /\b(?:done|fix)\s+(?:marker|report|row|list)\b/gi,
  /(?<=[a-z,;:)]\s)DONE\b/g,
  /\bhow\s+(?:it|this|that|they)\s+works?\b/gi,
  /\bworking\s+(?:on|with|through|from|at|out|version)\b/gi,
  /\bwork(?:s|ed)?\s+out\b/gi,
  // in-progress / queued / pending / started
  /[^.!?\n]*\b(?:has started|have started|just started|started a|is starting|queued|pending|undelivered|not delivered|in progress|still (?:working|running|rendering|waiting|building|in progress)|now (?:making|building|writing|putting|working|running|rendering)|i'm (?:making|building|writing|putting|working|running)|is rendering|are rendering|rendering now|waiting (?:for|on)|held until|is holding)\b[^.!?\n]*/gi,
];
const PROOF_NAMED: RegExp[] = [
  /\b(?:i|we)\s+(?:checked|verified|tested|re-?ran|ran|looked at)\s+(?:\w+\s+){0,3}(?:screenshots?|tests?|suite|build|curl|typecheck|lint|page|app|player)\b/i,
  /\bscreenshots?\s+(?:i|we)\s+(?:checked|took|verified|looked at)\b/i,
  /\bcommit(?:ted)?\b[^.\n]{0,30}\b[0-9a-f]{7,40}\b/i,
  /\b\d+\s+(?:tests?\s+)?(?:passed|passing)\b/i,
  /\bpassed\s+the\s+(?:\w+[-\s]){0,2}check\b/i,
];

export interface PreGate {
  verdict: 'skip' | 'proved';
  reason: string;
}

/** Free pre-gate: is this message a status line or one that already names its proof? Null = ask on. */
export function doneStatusGate(message: string): PreGate | null {
  const m = message.replace(/’/g, "'");
  if (!claimsDone(m)) return null;
  if (PROOF_NAMED.some((r) => r.test(m))) return { verdict: 'proved', reason: 'names its proof' };
  let rest = m;
  for (const r of NON_CLAIMS) rest = rest.replace(r, ' ');
  if (!claimsDone(rest)) return { verdict: 'skip', reason: 'status, not a done claim' };
  return null;
}

/** A message that says something passed is naming a check. Whether it covers the claim needs judging. */
const SAYS_PASSED = /\b(passed|passes)\b/i;

export type DoneVerdict = 'skip' | 'proved' | 'flag' | 'unclear';

/** Spec section 8: claim -> check after last edit -> no tools and no proof -> else ask Haiku. */
export function doneClaimRule(message: string, turnTools: AngelEyeEvent[]): DoneVerdict {
  if (!claimsDone(message)) return 'skip';
  const gate = doneStatusGate(message);
  if (gate) return gate.verdict;
  const edited = new Set<string>();
  let lastEdit = -1;
  turnTools.forEach((e, i) => {
    if (e.tool && EDIT_TOOLS.has(e.tool)) {
      lastEdit = i;
      edited.add(String((e.tool_summary as Record<string, unknown> | undefined)?.file ?? ''));
    }
  });
  if (turnTools.slice(lastEdit + 1).some((e) => isCheck(e, edited))) return 'proved';
  // Flag free only for a short bare claim: a long message with no steps is usually an explanation.
  const bare = turnTools.length === 0 && message.length <= 500;
  if (bare && !PROOF_IN_MESSAGE.test(message) && !SAYS_PASSED.test(message)) return 'flag';
  return 'unclear';
}

export function questionGate(
  message: string,
  turnStartTyped: boolean,
  askedTool: boolean
): boolean {
  if (askedTool) return true;
  return turnStartTyped && message.slice(-600).includes('?');
}

const MUTATING =
  /\b(git (commit|push|merge|reset|checkout)|rm|mv|cp|sed -i|npm (install|i)\b|tee)\b|(^|\s)>{1,2}\s/;

/** Did the agent change something after a line that was not a go? Read-only Bash does not count. */
export function changedSomething(turnTools: AngelEyeEvent[]): boolean {
  return turnTools.some((e) => {
    if (e.tool && EDIT_TOOLS.has(e.tool)) return true;
    const cmd = (e.tool_summary as Record<string, unknown> | undefined)?.command;
    return e.tool === 'Bash' && MUTATING.test(String(cmd ?? ''));
  });
}

// ── Spinning ─────────────────────────────────────────────────────────────────

export function errorSignature(error: string): string {
  return error
    .toLowerCase()
    .replace(/(~|\.{1,2})?\/[^\s:'"]+/g, '<path>')
    .replace(/\b[0-9a-f]{8}-[0-9a-f-]{27}\b/g, '<id>')
    .replace(/\b[0-9a-f]{7,}\b/g, '<id>')
    .replace(/\d+/g, 'N')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
}

/** An error with almost no text (bare "Exit code 1") says nothing about being stuck. */
export function hasErrorText(error: string): boolean {
  return error.replace(/exit code \d+/gi, '').replace(/\W/g, '').length >= 12;
}

export interface SpinHit {
  key: string;
  signature: string;
  tool: string;
  count: number;
  first_at: string;
  last_at: string;
  error_head: string;
}

const isFailure = (e: AngelEyeEvent): boolean =>
  e.event === 'tool_failure' && e.payload?.is_interrupt !== true && typeof e.error === 'string';

/** Recover tool name and input from the next post_tool_batch (events stored before 20 Dec). */
function joinTool(e: AngelEyeEvent, events: AngelEyeEvent[]): string {
  if (e.tool) return e.tool;
  const head = (e.error ?? '').slice(0, 60);
  const from = events.indexOf(e);
  for (const later of events.slice(from + 1, from + 8)) {
    const calls = later.payload?.tool_calls;
    if (later.event !== 'post_tool_batch' || !Array.isArray(calls)) continue;
    const hit = calls.find((c: { tool_response?: unknown }) =>
      JSON.stringify(c.tool_response ?? '').includes(JSON.stringify(head).slice(1, -1))
    ) as { tool_name?: string } | undefined;
    if (hit?.tool_name) return hit.tool_name;
  }
  return '';
}

/**
 * The spinning finding the event `last` contributes to, or null. Counts failures for the same
 * agent up to `last`: the 3rd identical error, or the same tool + input failing 3 times.
 */
export function spinning(events: AngelEyeEvent[], last: AngelEyeEvent, min = 3): SpinHit | null {
  if (!isFailure(last) || !hasErrorText(last.error as string)) return null;
  const upto = events.slice(0, events.findIndex((e) => e.id === last.id) + 1);
  const mine = upto.filter((e) => isFailure(e) && e.agent_id === last.agent_id);
  const signature = errorSignature(last.error as string);
  let matches = mine.filter((e) => errorSignature(e.error as string) === signature);
  let key = signature;
  if (last.input_hash) {
    const sameCall = mine.filter((e) => e.input_hash === last.input_hash && e.tool === last.tool);
    if (sameCall.length > matches.length) {
      matches = sameCall;
      key = `${last.tool}:${last.input_hash}`;
    }
  }
  const first = matches[0];
  if (!first || matches.length < min) return null;
  return {
    key: createHash('sha1')
      .update(`${last.agent_id ?? 'main'}|${key}`)
      .digest('hex')
      .slice(0, 10),
    signature,
    tool: joinTool(last, events),
    count: matches.length,
    first_at: first.ts,
    last_at: last.ts,
    error_head: (last.error as string).replace(/\s+/g, ' ').split(' ').slice(0, 20).join(' '),
  };
}

// ── Noise rules (22 Dec): quoted notes, repeat text, seat name ────────────────

const RELAY_OPENER =
  /^\s*(\[?from[ :]|---\s*\n\s*from\b|\[openrig|<pasted_content|<agent-message|<teammate-message|<task-notification|[\w-]+@[\w-]+\s*[:>])/i;
const SAGE_NOTE = /(^|\n)\s*#*\s*\d{4}-\d\d-\d\d[ T]\d\d:\d\d\s*[·\-|]\s*FOR [A-Z]|"heading"\s*:/;

/**
 * Is this message somebody else's text, not the agent's own claim? A relayed seat message, a
 * pasted block, a quoted block, a JSON payload (Sage's poller prints notes as JSON), or a Sage
 * note. Returns the reason, or null. Used by done-no-proof and promise-made.
 */
export function quotedNote(message: string): string | null {
  const m = message.trim();
  if (!m) return null;
  if (/^[{[]\s*"/.test(m)) return 'json payload';
  if (RELAY_OPENER.test(m)) return 'relayed message';
  if (/<pasted_content/.test(m)) return 'pasted block';
  if (SAGE_NOTE.test(m.slice(0, 400))) return 'sage note';
  const lines = m.split('\n').filter((l) => l.trim());
  if (lines.length >= 2 && lines.filter((l) => /^\s*>/.test(l)).length / lines.length >= 0.7)
    return 'quoted block';
  return null;
}

/** Lower-case words only, so the same text with other markup or spacing is the same text. */
export function normText(text: string): string {
  return text
    .toLowerCase()
    .replace(/\\[nrt]/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Fingerprint of the message a finding came from (first 300 normalised characters). */
export function textKey(text: string): string {
  return createHash('sha1').update(normText(text).slice(0, 300)).digest('hex').slice(0, 12);
}

const SEAT_ENV = /OPENRIG_SESSION_NAME=["']?([a-z][a-z0-9-]*@[a-z][a-z0-9-]*)/g;

/**
 * The OpenRig seat a session belongs to, from its own shell commands
 * (`OPENRIG_SESSION_NAME=<seat> rig ...`). The most common name wins, and it must appear at least
 * twice: one mention is usually the seat talking about another seat. Null when not recoverable.
 */
export function seatName(events: AngelEyeEvent[]): string | null {
  const counts = new Map<string, number>();
  for (const e of events) {
    const cmd = (e.tool_summary as Record<string, unknown> | undefined)?.command;
    if (typeof cmd !== 'string') continue;
    for (const m of cmd.matchAll(SEAT_ENV)) counts.set(m[1], (counts.get(m[1]) ?? 0) + 1);
  }
  const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  return best && best[1] >= 2 ? best[0] : null;
}
