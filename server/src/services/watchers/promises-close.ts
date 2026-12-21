/**
 * Close open promises by free rules (no model). A promise is due once its time word has passed
 * (`tomorrow` = end of the next local day; anything else = 24 h). When due, it is KEPT if the
 * seat's STATE.md, the exec fix-watch file or a later turn of the same session shows the promised
 * thing done; with no evidence a day after it fell due, it is BROKEN. Never touches a promise
 * that is not open. The store stays append-only (a new row per state change).
 */
import { readFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { AngelEyeEvent, PromiseRecord } from '@appystack/shared';
import { allSessionEvents } from './dedupe.js';
import { seatName } from './rules.js';
import { readPromises, updatePromise } from './store.js';

const DAY_MS = 86_400_000;
export const GRACE_MS = DAY_MS;
const RIGS = '/Users/davidcruwys/dev/ad/brains/openrig/rigs/exec';

/** Seat name -> folder under rigs/exec, where it is not just the name without -orch/-lead. */
const SEAT_DIR: Record<string, string> = {
  'bruce-boss': 'coord',
  'ops-orch': 'ops',
  'fli-developer': 'flivideo',
  'superrig-orch': 'superrig',
  'openrig-orch': 'openrig',
  'skills-orch': 'skills',
  'fli-calendar': 'content-calendar',
  'captains-log-orch': 'captains-log',
  'architect-lead': 'architect',
};

export function seatDir(seat: string | null, rigsDir = RIGS): string | null {
  if (!seat) return null;
  const bare = seat.split('@')[0];
  for (const name of [SEAT_DIR[bare], bare, bare.replace(/-(orch|lead)$/, '')]) {
    if (name && existsSync(join(rigsDir, name))) return join(rigsDir, name);
  }
  return null;
}

export function dueAt(p: Pick<PromiseRecord, 'when' | 'created_at'>): Date {
  const created = new Date(p.created_at);
  if (/tomorrow/i.test(p.when)) {
    const d = new Date(created.getFullYear(), created.getMonth(), created.getDate() + 2);
    return d;
  }
  return new Date(created.getTime() + DAY_MS);
}

const STOP = new Set(
  (
    'check send tell after about tomorrow next that with from this will make then plus read confirm ' +
    'before again also when what have into over their there they them been ones more some ' +
    'tonight later today seat seats note notes item items'
  ).split(' ')
);

export function keyTerms(what: string): string[] {
  return [
    ...new Set(
      what
        .toLowerCase()
        .replace(/[^a-z0-9.\- ]+/g, ' ')
        .split(/\s+/)
        .map((w) => w.replace(/^[.-]+|[.-]+$/g, ''))
        .filter((w) => w.length >= 4 && !STOP.has(w))
    ),
  ];
}

const DONE_WORD =
  /\b(done|sent|checked|confirmed|passed|fixed|closed|shipped|wrote|written|queued|delivered|verified|merged|installed|kept|complete[d]?|resolved|answered|reported|filed)\b/i;

/**
 * Enough of the promise's key words, with a done word, inside one short stretch of text (a table
 * cell, a line or a sentence, and the one after it). Matching a whole file or message is far too
 * generous: a long fix-watch row mentions most words by chance.
 */
export function showsDone(text: string, terms: string[]): boolean {
  if (terms.length < 2) return false;
  const need = Math.max(2, Math.ceil(terms.length * 0.6));
  const has = (chunk: string) => {
    const c = chunk.toLowerCase();
    return terms.filter((t) => c.includes(t)).length >= need && DONE_WORD.test(chunk);
  };
  const segments = text.split(/\n|\||(?<=[.!?;])\s/).filter((x) => x.trim());
  for (let i = 0; i < segments.length; i++)
    if (
      has(
        segments
          .slice(i, i + 2)
          .join(' ')
          .slice(0, 400)
      )
    )
      return true;
  return false;
}

export interface CloseDeps {
  now?: Date;
  rigsDir?: string;
  fixWatchPath?: string;
  sessionEvents?: (sessionId: string) => Promise<AngelEyeEvent[]>;
  /** Decide and report, write nothing. */
  dryRun?: boolean;
}

async function textIfNewer(path: string, after: Date): Promise<string> {
  try {
    if ((await stat(path)).mtime < after) return '';
    return await readFile(path, 'utf-8');
  } catch {
    return '';
  }
}

export interface CloseResult {
  checked: number;
  kept: number;
  broken: number;
  still_open: number;
  not_due: number;
  unverifiable: number;
  /** Per promise: what was decided and on what evidence (filled in dry runs and real runs). */
  decisions: { id: string; what: string; decision: string; source: string | null }[];
}

export async function closePromises(deps: CloseDeps = {}): Promise<CloseResult> {
  const now = deps.now ?? new Date();
  const rigsDir = deps.rigsDir ?? RIGS;
  const fixWatch = deps.fixWatchPath ?? join(rigsDir, 'fix-watch.md');
  const events = deps.sessionEvents ?? allSessionEvents;
  const out: CloseResult = {
    checked: 0,
    kept: 0,
    broken: 0,
    still_open: 0,
    not_due: 0,
    unverifiable: 0,
    decisions: [],
  };
  const save = (id: string, state: 'kept' | 'broken', note: string) =>
    deps.dryRun ? Promise.resolve(null) : updatePromise(id, state, note);
  for (const p of (await readPromises()).filter((x) => x.state === 'open')) {
    out.checked++;
    const due = dueAt(p);
    if (now < due) {
      out.not_due++;
      continue;
    }
    const terms = keyTerms(p.what);
    if (terms.length < 2) {
      out.unverifiable++;
      continue;
    }
    const created = new Date(p.created_at);
    const session = await events(p.session_id);
    let source: string | null = null;
    for (const e of session) {
      if (e.event === 'stop' && e.last_message && Date.parse(e.ts) > created.getTime()) {
        if (e.id !== p.event_id && showsDone(e.last_message, terms)) source = 'a later turn';
        if (source) break;
      }
    }
    if (!source) {
      const dir = seatDir(p.project.includes('@') ? p.project : seatName(session), rigsDir);
      const sources: [string, string][] = [
        ['seat STATE.md', dir ? await textIfNewer(join(dir, 'STATE.md'), created) : ''],
        ['fix-watch.md', await textIfNewer(fixWatch, created)],
      ];
      source = sources.find(([, text]) => text && showsDone(text, terms))?.[0] ?? null;
    }
    if (source) {
      out.decisions.push({ id: p.id, what: p.what, decision: 'kept', source });
      await save(p.id, 'kept', `auto: evidence in ${source} (${now.toISOString().slice(0, 10)})`);
      out.kept++;
    } else if (now.getTime() - due.getTime() >= GRACE_MS) {
      out.decisions.push({ id: p.id, what: p.what, decision: 'broken', source: null });
      await save(
        p.id,
        'broken',
        `auto: due ${due.toISOString().slice(0, 10)}, no evidence in STATE.md, fix-watch.md or later turns`
      );
      out.broken++;
    } else out.still_open++;
  }
  return out;
}

/** Share of due promises (kept or broken) that were kept; null when none are due. */
export function keptRate(promises: PromiseRecord[]): {
  due: number;
  kept: number;
  rate: number | null;
} {
  const closed = promises.filter((p) => p.state === 'kept' || p.state === 'broken');
  const kept = closed.filter((p) => p.state === 'kept').length;
  return { due: closed.length, kept, rate: closed.length ? kept / closed.length : null };
}
