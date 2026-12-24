/** Flat-file store: rows are only appended; the latest row for an id wins. */
import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type {
  Finding,
  PromiseRecord,
  PromiseState,
  WatcherMark,
  WatcherRun,
} from '@appystack/shared';
import { watchersDir } from './config.js';
import { maskOrBlank } from '../mask.service.js';

/** Local calendar day, YYYY-MM-DD. */
export function localDay(iso: string | number | Date = new Date()): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

async function append(file: string, row: unknown): Promise<void> {
  await mkdir(watchersDir(), { recursive: true });
  await appendFile(join(watchersDir(), file), JSON.stringify(maskOrBlank(row)) + '\n', 'utf-8');
}

async function rows<T>(file: string): Promise<T[]> {
  const path = join(watchersDir(), file);
  if (!existsSync(path)) return [];
  const out: T[] = [];
  for (const line of (await readFile(path, 'utf-8')).split('\n')) {
    if (!line.trim()) continue;
    try {
      out.push(JSON.parse(line) as T);
    } catch {
      /* a torn line must not hide the rest */
    }
  }
  return out;
}

interface MarkRow {
  row: 'mark';
  id: string;
  mark: WatcherMark | null;
  marked_at: string;
  mark_note: string | null;
  marked_in: string | null;
}
export interface MissedRow {
  row: 'missed';
  watcher: string;
  session_id: string;
  event_id: string;
  note: string;
  ts: string;
}
type FindingRow = (Finding & { row?: undefined }) | MarkRow | MissedRow;

export async function saveFinding(finding: Finding): Promise<void> {
  await append('findings.jsonl', finding);
}

export async function readFindings(): Promise<Finding[]> {
  const byId = new Map<string, Finding>();
  const marks = new Map<string, MarkRow>();
  for (const r of await rows<FindingRow>('findings.jsonl')) {
    if (r.row === 'mark') marks.set(r.id, r);
    else if (!r.row) byId.set(r.id, { ...r, ts: byId.get(r.id)?.ts ?? r.ts });
  }
  for (const [id, m] of marks) {
    const f = byId.get(id);
    if (f) Object.assign(f, { mark: m.mark, marked_at: m.marked_at, mark_note: m.mark_note });
  }
  return [...byId.values()].sort((a, b) => b.ts.localeCompare(a.ts));
}

export async function markFinding(
  id: string,
  mark: WatcherMark | null,
  note: string | null = null,
  markedIn: string | null = null
): Promise<boolean> {
  if (!(await readFindings()).some((f) => f.id === id)) return false;
  const row: MarkRow = {
    row: 'mark',
    id,
    mark,
    marked_at: new Date().toISOString(),
    mark_note: note,
    marked_in: markedIn,
  };
  await append('findings.jsonl', row);
  return true;
}

export async function saveMissed(missed: Omit<MissedRow, 'row' | 'ts'>): Promise<void> {
  await append('findings.jsonl', { row: 'missed', ts: new Date().toISOString(), ...missed });
}

export async function readMissed(): Promise<MissedRow[]> {
  return (await rows<FindingRow>('findings.jsonl')).filter(
    (r): r is MissedRow => r.row === 'missed'
  );
}

export async function saveRun(run: WatcherRun): Promise<void> {
  await append(`runs-${localDay(run.ts)}.jsonl`, run);
}

export async function readRuns(day: string): Promise<WatcherRun[]> {
  if (!/^\d{4}-\d\d-\d\d$/.test(day)) return [];
  return rows<WatcherRun>(`runs-${day}.jsonl`);
}

export async function readPromises(): Promise<PromiseRecord[]> {
  const byId = new Map<string, PromiseRecord>();
  for (const p of await rows<PromiseRecord>('promises.jsonl')) byId.set(p.id, p);
  return [...byId.values()].sort((a, b) => b.created_at.localeCompare(a.created_at));
}

/** Idempotent: the same turn twice is the same promise, and its state is never reset. */
export async function addPromise(p: PromiseRecord): Promise<boolean> {
  if ((await readPromises()).some((x) => x.id === p.id)) return false;
  await append('promises.jsonl', p);
  return true;
}

export async function updatePromise(
  id: string,
  state: PromiseState,
  note?: string
): Promise<PromiseRecord | null> {
  const current = (await readPromises()).find((p) => p.id === id);
  if (!current) return null;
  const next = {
    ...current,
    state,
    note: note ?? current.note,
    updated_at: new Date().toISOString(),
  };
  await append('promises.jsonl', next);
  return next;
}
