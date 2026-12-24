import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { AngelEyeEvent } from '@appystack/shared';
import { logger } from '../config/logger.js';
import { maskText } from './mask.service.js';
import { _archiveDir, _sessionsDir } from './registry.service.js';

/**
 * A session can have two event files: the archive, and one in sessions/ (written after a resume, or by
 * the importer). This is the one place that reads them and decides how they join.
 */

export interface EventLine {
  /** The line's own bytes, so that rewriting a file never changes or loses one. */
  raw: Buffer;
  /** Missing when the line is torn or unreadable. */
  event?: AngelEyeEvent;
  /** For sorting: the event's time, or that of the line before it in the same file. */
  at: number;
}

/** How far the archived row's time may be from the importer's copy of it. */
export const MATCH_MS = 60_000;
/** The hook writes a tool row when the tool ends, so it may be much later than the copy. */
export const TOOL_LATE_MS = 600_000;

export function parseLines(data: Buffer): EventLine[] {
  const lines: EventLine[] = [];
  let at = 0;
  for (let start = 0; start < data.length; ) {
    let end = data.indexOf(10, start);
    if (end < 0) end = data.length;
    const raw = data.subarray(start, end);
    start = end + 1;
    const text = raw.toString('utf-8');
    if (text.trim() === '') continue;
    let event: AngelEyeEvent | undefined;
    try {
      const parsed: unknown = JSON.parse(text);
      if (parsed !== null && typeof parsed === 'object') event = parsed as AngelEyeEvent;
    } catch {
      // kept as a raw line
    }
    const time = Date.parse(event?.ts ?? '');
    if (!Number.isNaN(time)) at = time;
    lines.push({ raw, event, at });
  }
  return lines;
}

/** The file's lines, or null when there is no file. Any other failure is thrown. */
export async function readLines(path: string): Promise<EventLine[] | null> {
  try {
    return parseLines(await readFile(path));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
}

const identity = (line: EventLine): string => line.event?.id ?? line.raw.toString('latin1');

const toolOf = (event: AngelEyeEvent): string =>
  String(event.tool ?? (event.payload as Record<string, unknown> | undefined)?.tool_name ?? '');

const kindOf = (event: AngelEyeEvent): string => `${event.event}|${toolOf(event)}`;

/** Index of the first line at or after `time`, in a list sorted by time. */
function firstFrom(lines: EventLine[], time: number): number {
  let low = 0;
  let high = lines.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (lines[mid]!.at < time) low = mid + 1;
    else high = mid;
  }
  return low;
}

/**
 * The same prompt. Compared masked: the copy is, and a row stored before masking is not.
 */
const isSamePrompt = (a: string, b: string | undefined) =>
  a === b || (b !== undefined && maskText(a) === maskText(b));

/** The archived row this importer's copy stands for, if any. */
function findMatch(
  copy: AngelEyeEvent,
  candidates: EventLine[],
  taken: Set<EventLine>
): EventLine | undefined {
  const time = Date.parse(copy.ts ?? '');
  if (Number.isNaN(time)) return undefined;
  const late = toolOf(copy) ? TOOL_LATE_MS : MATCH_MS;

  let best: EventLine | undefined;
  let bestSamePrompt = false;
  for (let i = firstFrom(candidates, time - MATCH_MS); i < candidates.length; i++) {
    const line = candidates[i]!;
    if (line.at > time + late) break;
    if (taken.has(line)) continue;
    const samePrompt = copy.prompt !== undefined && isSamePrompt(copy.prompt, line.event!.prompt);
    const nearer = !best || Math.abs(line.at - time) < Math.abs(best.at - time);
    if (samePrompt !== bestSamePrompt ? samePrompt : nearer) {
      best = line;
      bestSamePrompt = samePrompt;
    }
  }
  return best;
}

/**
 * The archived lines, plus every sessions/ line whose id isn't there yet, except an importer's copy
 * (`source: 'transcript'`, ids of its own) of an archived row. Sorted by time. With one file only,
 * that file exactly as it is.
 */
export function mergeLines(archived: EventLine[], live: EventLine[]): EventLine[] {
  if (live.length === 0) return archived;
  if (archived.length === 0) return live;

  const byId = new Map(archived.map((line) => [identity(line), line]));
  // Rows the repair put back are kept apart: a copy pairs with one only at its exact time.
  const byKind = new Map<string, EventLine[]>();
  const repaired = new Map<string, EventLine[]>();
  for (const line of [...archived].sort((a, b) => a.at - b.at)) {
    if (!line.event || Number.isNaN(Date.parse(line.event.ts ?? ''))) continue;
    const into = line.event.repaired ? repaired : byKind;
    const kind = kindOf(line.event);
    const list = into.get(kind);
    if (list) list.push(line);
    else into.set(kind, [line]);
  }

  // Rows already there under their own id are spoken for, before any copy looks for a partner.
  const taken = new Set<EventLine>();
  for (const line of live) {
    const own = byId.get(identity(line));
    if (own) taken.add(own);
  }

  // First against the rows that were there all along, so that putting rows back can never change
  // which of those a copy stands for.
  const copies = new Set<EventLine>();
  for (const line of live) {
    if (line.event?.source !== 'transcript' || byId.has(identity(line))) continue;
    const match = findMatch(line.event, byKind.get(kindOf(line.event)) ?? [], taken);
    if (match) {
      taken.add(match);
      copies.add(line);
    }
  }

  const have = new Set(byId.keys());
  const added: EventLine[] = [];
  for (const line of live) {
    const id = identity(line);
    if (have.has(id) || copies.has(line)) continue;
    if (line.event?.source === 'transcript') {
      const same = repaired.get(kindOf(line.event))?.find((r) => !taken.has(r) && r.at === line.at);
      if (same) {
        taken.add(same);
        continue;
      }
    }
    have.add(id);
    added.push(line);
  }

  return [...archived, ...added].sort((a, b) => a.at - b.at);
}

export interface SessionEvents {
  /** The joined events, which is what a session is. */
  events: AngelEyeEvent[];
  /** Every row of both files, copies included, for looking one up by its id. */
  all: AngelEyeEvent[];
}

const eventsOf = (lines: EventLine[]): AngelEyeEvent[] => lines.flatMap((l) => l.event ?? []);

/**
 * Read `session-<id>.jsonl` from both places, or null when there is neither. A file that can't be
 * read is logged and left out. sessions/ is read first: archiving removes it only after the archive
 * holds its rows, so reading in this order never misses them.
 */
export async function loadSession(sessionId: string): Promise<SessionEvents | null> {
  const read = async (dir: string): Promise<EventLine[] | null> => {
    try {
      return await readLines(join(dir, `session-${sessionId}.jsonl`));
    } catch (err) {
      logger.error({ err, sessionId }, 'Failed to read session events');
      return null;
    }
  };
  const live = await read(_sessionsDir());
  const archived = await read(_archiveDir());
  if (live === null && archived === null) return null;
  return {
    events: eventsOf(mergeLines(archived ?? [], live ?? [])),
    all: eventsOf([...(live ?? []), ...(archived ?? [])]),
  };
}
