/**
 * One flag, one finding. The store stays append-only; these functions decide what counts as the
 * same flag, both when a new finding is about to be written and when the old rows are read.
 */
import type { AngelEyeEvent, Finding } from '@appystack/shared';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { _archiveDir, _sessionsDir } from '../registry.service.js';
import { doneStatusGate, quotedNote, seatName, textKey } from './rules.js';
import { ALERT_SCORE, promptText } from './evaluate.js';
import { normText } from './rules.js';

/**
 * A session's events from BOTH the live file and the archive. A session that was archived and
 * then went on lives in two files (measured 22 Dec: 173 live + 622 archived events), and the
 * seat name or the judged message may sit in either.
 */
export async function allSessionEvents(sessionId: string): Promise<AngelEyeEvent[]> {
  const seen = new Set<string>();
  const out: AngelEyeEvent[] = [];
  for (const dir of [_archiveDir(), _sessionsDir()]) {
    let raw = '';
    try {
      raw = await readFile(join(dir, `session-${sessionId}.jsonl`), 'utf-8');
    } catch {
      continue;
    }
    for (const line of raw.split('\n')) {
      if (!line.trim()) continue;
      try {
        const e = JSON.parse(line) as AngelEyeEvent;
        if (!seen.has(e.id)) {
          seen.add(e.id);
          out.push(e);
        }
      } catch {
        /* a torn line must not hide the rest */
      }
    }
  }
  return out.sort((a, b) => a.ts.localeCompare(b.ts));
}

/** An identical text this long is one flag even when it shows up in different sessions. */
export const CROSS_SESSION_MIN_CHARS = 200;
const MIN_EVIDENCE_CHARS = 8;

/** Keys that make two findings "the same flag". Same watcher always; same text in the same
 * session; or the same long text anywhere (a relayed note re-read by many sessions). */
export function dedupeKeys(f: Finding): string[] {
  if (f.watcher === 'spinning') return [f.id];
  const text = f.text_key ?? '';
  const evidence = normText(f.evidence ?? '');
  const keys: string[] = [];
  if (text) {
    keys.push(`${f.watcher}|${f.session_id}|t:${text}`);
    if ((f.msg_len ?? 0) >= CROSS_SESSION_MIN_CHARS) keys.push(`${f.watcher}|x|t:${text}`);
  }
  if (evidence.length >= MIN_EVIDENCE_CHARS)
    keys.push(`${f.watcher}|${f.session_id}|e:${evidence}`);
  return keys.length ? keys : [f.id];
}

/** Collapse repeats. Oldest wins, but a marked row beats an unmarked one. Newest first out. */
export function dedupeFindings(findings: Finding[]): Finding[] {
  const sorted = [...findings].sort((a, b) => a.ts.localeCompare(b.ts));
  const rep = new Map<string, Finding>();
  const owner = new Map<string, string>(); // key -> representative id
  const out = new Map<string, Finding>();
  for (const f of sorted) {
    const hit = dedupeKeys(f)
      .map((k) => owner.get(k))
      .find((id): id is string => Boolean(id));
    if (!hit) {
      const own = { ...f, repeats: 1 };
      out.set(f.id, own);
      rep.set(f.id, own);
      for (const k of dedupeKeys(f)) owner.set(k, f.id);
      continue;
    }
    const kept = out.get(hit) as Finding;
    kept.repeats = (kept.repeats ?? 1) + 1;
    if (!kept.mark && f.mark) {
      Object.assign(kept, { mark: f.mark, marked_at: f.marked_at, mark_note: f.mark_note });
    }
    for (const k of dedupeKeys(f)) if (!owner.has(k)) owner.set(k, hit);
  }
  return [...out.values()].sort((a, b) => b.ts.localeCompare(a.ts));
}

export interface Enriched {
  text_key?: string;
  msg_len?: number;
  seat?: string | null;
  quoted?: string | null;
}

const enrichCache = new Map<string, Enriched>();
const seatCache = new Map<string, string | null>();

/** Read-side: work out, from the stored events, what older findings did not record. */
export async function enrich(findings: Finding[]): Promise<Map<string, Enriched>> {
  const out = new Map<string, Enriched>();
  const bySession = new Map<string, Finding[]>();
  for (const f of findings) {
    const done = enrichCache.get(f.id);
    if (done) out.set(f.id, done);
    else bySession.set(f.session_id, [...(bySession.get(f.session_id) ?? []), f]);
  }
  for (const [sessionId, fs] of bySession) {
    let events: AngelEyeEvent[] | null = null;
    const load = async () => (events ??= await allSessionEvents(sessionId));
    for (const f of fs) {
      const info: Enriched = {};
      if (f.watcher !== 'spinning' && (!f.text_key || f.watcher !== 'frustration-go')) {
        const ev = (await load()).find((e) => e.id === f.event_id);
        const text = !ev
          ? undefined
          : f.watcher === 'frustration-go'
            ? promptText(ev)
            : ((ev.last_message as string | undefined) ?? undefined);
        if (text && !f.text_key) {
          info.text_key = textKey(text);
          info.msg_len = text.length;
        }
        if (text && (f.watcher === 'done-no-proof' || f.watcher === 'promise-made'))
          info.quoted = quotedNote(text);
        if (text && f.watcher === 'done-no-proof' && !info.quoted) {
          const g = doneStatusGate(text);
          if (g) info.quoted = `pre-gate: ${g.reason}`;
        }
      }
      if (f.project === 'brains' && !f.seat) {
        if (!seatCache.has(sessionId)) seatCache.set(sessionId, seatName(await load()));
        info.seat = seatCache.get(sessionId);
      }
      enrichCache.set(f.id, info);
      out.set(f.id, info);
    }
  }
  return out;
}

export interface FoldStats {
  raw: number;
  shown: number;
  duplicates: number;
  quoted_notes: number;
}

/** What the API serves: old rows enriched, quoted notes dropped, repeats folded, alerts set. */
export async function viewFindings(
  all: Finding[]
): Promise<{ findings: Finding[]; stats: FoldStats }> {
  const info = await enrich(all);
  let quoted = 0;
  const kept: Finding[] = [];
  for (const f of all) {
    const i = info.get(f.id) ?? {};
    if (i.quoted) {
      quoted++;
      continue;
    }
    const next: Finding = { ...f };
    if (!next.text_key && i.text_key)
      Object.assign(next, { text_key: i.text_key, msg_len: i.msg_len });
    if (i.seat) {
      next.seat = i.seat;
      next.project = i.seat;
    }
    if (next.watcher === 'frustration-go' && Number(next.answer?.frustration) >= ALERT_SCORE)
      next.alert = true;
    kept.push(next);
  }
  const findings = dedupeFindings(kept);
  return {
    findings,
    stats: {
      raw: all.length,
      shown: findings.length,
      duplicates: kept.length - findings.length,
      quoted_notes: quoted,
    },
  };
}

/** Test hook. */
export function _clearEnrichCache(): void {
  enrichCache.clear();
  seatCache.clear();
}
