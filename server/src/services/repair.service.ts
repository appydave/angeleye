/**
 * Put back events that a stored session has lost: overwritten on resume, or never imported because of
 * the importer's old rule. Stored lines are never changed or removed; every line added carries
 * `repaired`, so it can be found and taken out again.
 */
import { randomUUID } from 'node:crypto';
import { realpathSync, statSync } from 'node:fs';
import {
  appendFile,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  utimes,
  writeFile,
} from 'node:fs/promises';
import { homedir, userInfo } from 'node:os';
import { dirname, join } from 'node:path';
import type { AngelEyeEvent } from '@appystack/shared';
import { readPrompt, transcriptToEvents, withQueuedMessages } from './backfill.service.js';
import { extractTool, toRow } from './event-index.service.js';
import {
  MATCH_MS,
  mergeLines,
  parseLines,
  TOOL_LATE_MS,
  type EventLine,
} from './session-events.js';
import { maskText } from './mask.service.js';

/** Starts the id of a put-back event that had no index row, so undo knows which rows to drop. */
const NEW_ID = 'r-';
const ACTIVE_MS = 60 * 60_000;
const PARTS = ['', 'sessions', 'archive', 'raw-transcripts', 'registry.json', 'event-index.tsv'];

type Entry = Record<string, unknown>;

// ── The live data is off limits ──────────────────────────────────────────────

function identityOf(path: string): string | null {
  try {
    const s = statSync(path);
    return `${s.dev}:${s.ino}`;
  } catch {
    return null;
  }
}

/** The file or folder and every folder above it, after following links. */
function lineage(path: string): string[] {
  let real: string;
  try {
    real = realpathSync(path);
  } catch {
    return [];
  }
  const out = [real];
  while (dirname(out.at(-1)!) !== out.at(-1)) out.push(dirname(out.at(-1)!));
  return out;
}

/**
 * Why `dir` may not be used, or null. Compared by device and inode, so a link or a different spelling
 * of the same folder is still the same folder.
 */
export function liveDataRefusal(dir: string, allowedHome?: string): string | null {
  for (const home of new Set([homedir(), userInfo().homedir])) {
    if (home === allowedHome) continue;
    const live = join(home, '.claude', 'angeleye');
    const liveId = identityOf(live);
    if (!liveId) continue;
    const aboveLive = new Set(lineage(live).map(identityOf));
    for (const part of PARTS) {
      const path = join(dir, part);
      // Inside the live folder, or (for the folder itself) holding it
      const inside = lineage(path).some((p) => identityOf(p) === liveId);
      const holds = part === '' && aboveLive.has(identityOf(path));
      if (inside || holds) {
        return `Refused: ${path} is, holds or is inside the live data folder ${live}. Work on a copy.`;
      }
    }
  }
  return null;
}

/** `live`: the caller has checked this is the live folder itself and that hooks are held. */
function assertNotLive(dir: string, live = false): void {
  const refusal = liveDataRefusal(dir, live ? homedir() : undefined);
  if (refusal) throw new Error(refusal);
  if (!identityOf(join(dir, 'registry.json'))) {
    throw new Error(`${dir} has no registry.json: not an AngelEye data folder`);
  }
}

// ── Reading ──────────────────────────────────────────────────────────────────

async function readOrNull(path: string): Promise<Buffer | null> {
  try {
    return await readFile(path);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
}

/**
 * Temporary file, then rename. The file keeps its modification time: that is how the app (and the
 * check for active sessions) knows when a session last did something.
 */
async function replace(path: string, data: Buffer | string): Promise<void> {
  const tmp = `${path}.${randomUUID()}.tmp`;
  const was = await stat(path).catch(() => null);
  try {
    await writeFile(tmp, data, { flush: true });
    if (was) await utimes(tmp, was.atime, was.mtime);
    await rename(tmp, path);
  } finally {
    await rm(tmp, { force: true });
  }
}

const newlines = (data: Buffer): number => {
  let count = 0;
  for (let at = data.indexOf(10); at >= 0; at = data.indexOf(10, at + 1)) count++;
  return count;
};

/** Each session's live transcript, and the folders holding its helper agents' transcripts. */
async function liveTranscripts(projectsDir: string) {
  const files = new Map<string, string>();
  const folders = new Map<string, string[]>();
  for (const project of await readdir(projectsDir)) {
    const inProject = await readdir(join(projectsDir, project), { withFileTypes: true }).catch(
      () => []
    );
    for (const entry of inProject) {
      const path = join(projectsDir, project, entry.name);
      if (entry.isDirectory()) folders.set(entry.name, [...(folders.get(entry.name) ?? []), path]);
      else if (entry.name.endsWith('.jsonl')) files.set(entry.name.slice(0, -6), path);
    }
  }
  return { files, folders };
}

const entriesIn = (data: Buffer): Entry[] =>
  parseLines(data).flatMap((l) => (l.event ? [l.event as unknown as Entry] : []));

/** The tool calls of a session's helper agents, from every transcript below its folders. */
async function helperCalls(sessionId: string, folders: string[]): Promise<AngelEyeEvent[]> {
  const entries: Entry[] = [];
  for (const folder of folders) {
    for (const name of (await readdir(folder, { recursive: true })).sort()) {
      if (!name.endsWith('.jsonl')) continue;
      const data = await readOrNull(join(folder, name));
      if (data) for (const entry of entriesIn(data)) entries.push(entry);
    }
  }
  return eventsFromRaw(sessionId, entries).events.filter((e) => e.event === 'tool_use');
}

/** The raw transcript's entries: the live file or AngelEye's copy, whichever has more lines. */
async function rawEntries(paths: string[]): Promise<Entry[] | null> {
  let best: Buffer | null = null;
  for (const path of paths) {
    const data = await readOrNull(path);
    if (data && (!best || newlines(data) > newlines(best))) best = data;
  }
  return best && withQueuedMessages(entriesIn(best));
}

/** The text of the compaction summaries, which the old importer stored as if they were typed. */
const summariesOf = (entries: Entry[]): string[] =>
  entries.flatMap((e) => {
    const content = (e.message as Entry | undefined)?.content;
    return e.isCompactSummary && typeof content === 'string' ? [content] : [];
  });

/**
 * Typed messages in the raw file minus stored prompts: above zero some are missing, below zero more
 * are shown than were typed. Stored compaction summaries are not messages, so they don't count.
 */
function promptGap(entries: Entry[], stored: string[]): number {
  const wanted = entries.filter((e) => readPrompt(e) !== null).length;
  const left = stored.map(maskText);
  for (const summary of summariesOf(entries)) {
    const at = left.indexOf(maskText(summary));
    if (at >= 0) left.splice(at, 1);
  }
  return wanted - left.length;
}

export const missingPrompts = (entries: Entry[], stored: string[]): number =>
  Math.max(0, promptGap(entries, stored));

// ── What to put back ─────────────────────────────────────────────────────────

/** What names one raw event for good: the tool call's id, or the uuid of the typed entry. */
const refOf = (event: AngelEyeEvent): string | undefined =>
  event.tool_use_id ?? (event.raw_uuid && `prompt:${event.raw_uuid}`);

/** The importer's events for this transcript, each with its ref, repeats left out. */
function eventsFromRaw(sessionId: string, entries: Entry[]) {
  const events: AngelEyeEvent[] = [];
  const seen = new Set<string>();
  let noTime = 0;
  let repeats = 0;
  for (const entry of entries) {
    const made = transcriptToEvents(sessionId, [entry]);
    if (made.length === 0) continue;
    // The importer would date these "now", which would differ on every run
    if (typeof entry.timestamp !== 'string') {
      noTime += made.length;
      continue;
    }
    const content = (entry.message as Entry | undefined)?.content;
    const callIds = Array.isArray(content)
      ? (content as Entry[])
          .filter((b) => b.type === 'tool_use' && typeof b.name === 'string')
          .map((b) => b.id as string | undefined)
      : [];
    for (const event of made) {
      if (typeof entry.agentId === 'string') event.agent_id = entry.agentId; // as the hook marks it
      if (event.event === 'tool_use') event.tool_use_id = callIds.shift();
      else if (typeof entry.uuid === 'string') event.raw_uuid = entry.uuid;
      const ref = refOf(event);
      if (ref && seen.has(ref)) {
        repeats++;
        continue;
      }
      if (ref) seen.add(ref);
      events.push(event);
    }
  }
  return { events, noTime, repeats };
}

const asLine = (event: AngelEyeEvent): EventLine => ({
  raw: Buffer.from(JSON.stringify(event)),
  event,
  at: Date.parse(event.ts),
});

/**
 * Pair stored rows with raw events that are certainly the same, closest in time first, one for one,
 * and drop both from what is left to match.
 */
function pairOff(
  lines: Set<EventLine>,
  events: Set<AngelEyeEvent>,
  keyOf: (event: AngelEyeEvent) => string | undefined
): void {
  const byKey = new Map<string, EventLine[]>();
  for (const line of lines) {
    const key = line.event && keyOf(line.event);
    if (!key) continue;
    const list = byKey.get(key);
    if (list) list.push(line);
    else byKey.set(key, [line]);
  }
  const pairs: { line: EventLine; event: AngelEyeEvent; apart: number }[] = [];
  for (const event of events) {
    const at = Date.parse(event.ts);
    for (const line of byKey.get(keyOf(event) ?? '') ?? []) {
      pairs.push({ line, event, apart: Math.abs(line.at - at) });
    }
  }
  for (const { line, event } of pairs.sort((a, b) => a.apart - b.apart)) {
    if (!lines.has(line) || !events.has(event)) continue;
    lines.delete(line);
    events.delete(event);
  }
}

// Stored prompts and Claude's own files are compared masked: events from before masking are not
const sameText = (e: AngelEyeEvent) =>
  e.event === 'user_prompt' && e.prompt ? maskText(e.prompt).trim() : undefined;

/**
 * The raw events that the stored lines don't have. A stored row that names its tool call or raw entry
 * is matched by that name alone. Then prompts with the same text, then rows of one kind at one
 * moment; only what is left goes to mergeLines' rule, whose time window could otherwise give a stored
 * row to a neighbour.
 */
function missingEvents(view: EventLine[], copies: AngelEyeEvent[], summaries: string[]) {
  const named = new Map<string, EventLine>();
  for (const line of view) {
    const ref = line.event && refOf(line.event);
    if (ref) named.set(ref, line);
  }
  const unnamed = copies.filter((c) => {
    const ref = refOf(c);
    return !(ref && named.has(ref));
  });
  const skip = new Set(named.values());
  const summary = new Set(summaries.map(maskText));
  const candidates = view.filter(
    (l) => !skip.has(l) && !(l.event?.prompt !== undefined && summary.has(maskText(l.event.prompt)))
  );
  const lines = new Set(candidates);
  const wanted = new Set(unnamed);
  pairOff(lines, wanted, sameText);
  pairOff(lines, wanted, moment);
  if (lines.size === 0) return [...wanted];
  return mergeLines([...lines], [...wanted].map(asLine)).flatMap((l) =>
    l.event && wanted.has(l.event) ? [l.event] : []
  );
}

const moment = (e: AngelEyeEvent) => `${e.event}|${extractTool(e)}|${Date.parse(e.ts)}`;

/**
 * missingEvents, allowing for how the joined view will read the result. An importer copy that is only
 * in sessions/ is hidden by a put-back row of the same moment. So where a moment needs a row put back,
 * such a copy can't also count as holding that event: the archive needs them all.
 */
function toPutBack(
  view: EventLine[],
  sessionsOnly: Set<EventLine>,
  copies: AngelEyeEvent[],
  summaries: string[]
): AngelEyeEvent[] {
  let lines = view;
  for (;;) {
    const added = missingEvents(lines, copies, summaries);
    const moments = new Set(added.map(moment));
    const next = lines.filter(
      (l) => !(sessionsOnly.has(l) && l.event && moments.has(moment(l.event)))
    );
    if (next.length === lines.length) return added;
    lines = next;
  }
}

/** Whether every event that could be seen before can still be seen: as itself, or its own put-back row. */
function losesNothing(before: EventLine[], after: EventLine[]): boolean {
  const key = (l: EventLine) =>
    l.event ? `${moment(l.event)}|${maskText(l.event.prompt ?? '')}` : l.raw.toString('latin1');
  const seen = new Map<string, number>();
  for (const line of after) seen.set(key(line), (seen.get(key(line)) ?? 0) + 1);
  return before.every((line) => {
    const left = seen.get(key(line)) ?? 0;
    seen.set(key(line), left - 1);
    return left > 0;
  });
}

interface IndexRow {
  ts: string;
  event: string;
  tool: string;
  id: string;
}

/** Index rows whose event is in neither file. */
function lostRows(indexed: IndexRow[], all: EventLine[]): IndexRow[] {
  const ids = new Set(all.map((l) => l.event?.id));
  const times = new Set(all.map((l) => `${l.event?.ts}|${l.event?.event}`));
  return indexed.filter((r) => !ids.has(r.id) && !times.has(`${r.ts}|${r.event}`));
}

/**
 * Index rows and events of one type and tool, paired within the time window: nearest in time first,
 * one for one.
 */
function pairRows(events: AngelEyeEvent[], rows: IndexRow[]): Map<IndexRow, AngelEyeEvent> {
  const pairs: { event: AngelEyeEvent; row: IndexRow; apart: number }[] = [];
  for (const row of rows) {
    for (const event of events) {
      if (row.event !== event.event || row.tool !== extractTool(event)) continue;
      const later = Date.parse(row.ts) - Date.parse(event.ts);
      if (later >= -MATCH_MS && later <= (row.tool ? TOOL_LATE_MS : MATCH_MS)) {
        pairs.push({ event, row, apart: Math.abs(later) });
      }
    }
  }
  const used = new Set<AngelEyeEvent>();
  const out = new Map<IndexRow, AngelEyeEvent>();
  for (const { event, row } of pairs.sort((a, b) => a.apart - b.apart)) {
    if (used.has(event) || out.has(row)) continue;
    used.add(event);
    out.set(row, event);
  }
  return out;
}

/** Give each put-back event the id of the lost row it stands for. Returns the rows given out. */
function reuseLostIds(added: AngelEyeEvent[], lost: IndexRow[]): Set<IndexRow> {
  const pairs = pairRows(
    added,
    lost.filter((r) => r.id)
  );
  for (const [row, event] of pairs) event.id = row.id;
  return new Set(pairs.keys());
}

/**
 * The file with the new lines put in at their time. The stored bytes stay as they are and in order.
 * Nothing is added after a last line with no newline, which would join onto it.
 */
function insertLines(data: Buffer, added: EventLine[]): Buffer {
  const parts: Buffer[] = [];
  const rest = [...added].sort((a, b) => a.at - b.at);
  const newline = Buffer.from('\n');
  const put = () => parts.push(rest.shift()!.raw, newline);
  let at = 0;
  for (let start = 0; start < data.length; ) {
    const found = data.indexOf(10, start);
    const end = found < 0 ? data.length : found + 1;
    const segment = data.subarray(start, end);
    at = parseLines(segment)[0]?.at || at;
    if (found < 0) while (rest.length > 0) put();
    else while (rest.length > 0 && rest[0]!.at < at) put();
    parts.push(segment);
    start = end;
  }
  while (rest.length > 0) put();
  return Buffer.concat(parts);
}

// ── Repair ───────────────────────────────────────────────────────────────────

export interface Options {
  dataDir: string;
  projectsDir: string;
  write: boolean;
  live?: boolean;
}

const emptyReport = () => ({
  sessionsSeen: 0,
  /** Sessions with lost events or fewer prompts stored than typed. */
  candidates: 0,
  lostCandidates: 0,
  shortCandidates: { imported: 0, recordedLive: 0 },
  touched: 0,
  skippedActive: 0,
  /** Sessions not written because an event would have dropped out of the joined view. */
  refused: 0,
  prompts: { before: 0, after: 0 },
  toolCalls: { before: 0, after: 0 },
  added: { events: 0, helperCalls: 0, lostIdReused: 0, newId: 0, indexRows: 0, newFiles: 0 },
  /** Index rows with no row of that id in the files. The four counts below add up to `events`. */
  lost: {
    sessions: 0,
    events: 0,
    storedUnderAnotherId: 0,
    alreadyRepaired: 0,
    cameBack: 0,
    cannot: {} as Record<string, number>,
  },
  /** Sessions showing more prompts than the raw file holds typed messages. */
  moreThanRaw: { before: 0, after: 0 },
  noRawFile: { withLostEvents: 0, inRegistry: 0 },
  stillShort: { sessions: 0, prompts: 0, reasons: {} as Record<string, number> },
});

export type Report = ReturnType<typeof emptyReport>;

const count = (lines: EventLine[], type: string) =>
  lines.filter((l) => l.event?.event === type).length;
const promptTexts = (lines: EventLine[]) =>
  lines.flatMap((l) => (l.event?.event === 'user_prompt' ? [String(l.event.prompt ?? '')] : []));
const bump = (record: Record<string, number>, key: string, by = 1) => {
  if (by > 0) record[key] = (record[key] ?? 0) + by;
};

export async function repair({
  dataDir,
  projectsDir,
  write,
  live: onLive,
}: Options): Promise<Report> {
  assertNotLive(dataDir, onLive);
  const registry = JSON.parse(await readFile(join(dataDir, 'registry.json'), 'utf-8')) as Record<
    string,
    { source?: string }
  >;
  const indexPath = join(dataDir, 'event-index.tsv');
  const indexData = await readOrNull(indexPath);
  const index = new Map<string, IndexRow[]>();
  for (const line of indexData?.toString('utf-8').split('\n') ?? []) {
    const [sid, ts, event, tool, id] = line.split('\t');
    if (!sid || !ts || !event || id === undefined) continue;
    const list = index.get(sid);
    if (list) list.push({ ts, event, tool: tool ?? '', id });
    else index.set(sid, [{ ts, event, tool: tool ?? '', id }]);
  }
  const live = await liveTranscripts(projectsDir);
  const report = emptyReport();
  const now = new Date();

  for (const id of new Set([...Object.keys(registry), ...index.keys()])) {
    if (!/^[\w-]+$/.test(id)) continue; // never build a path from anything else
    report.sessionsSeen++;
    const archivePath = join(dataDir, 'archive', `session-${id}.jsonl`);
    const sessionsPath = join(dataDir, 'sessions', `session-${id}.jsonl`);
    const archive = await readOrNull(archivePath);
    const sessions = await readOrNull(sessionsPath);
    const archived = parseLines(archive ?? Buffer.alloc(0));
    const current = parseLines(sessions ?? Buffer.alloc(0));
    const view = mergeLines(archived, current);
    const indexed = index.get(id) ?? [];
    // What was lost is judged on the files as they were before any repair, so every run agrees
    const asItWas = (lines: EventLine[]) => lines.filter((l) => !l.event?.repaired);
    const [oldArchived, oldCurrent] = [asItWas(archived), asItWas(current)];
    // With no file at all, the whole session is missing rather than some of it
    const theirs = indexed.filter((r) => !r.id.startsWith(NEW_ID)); // not rows the repair added
    const unfound = archive || sessions ? lostRows(theirs, [...oldArchived, ...oldCurrent]) : [];
    const importerCopies = mergeLines(oldArchived, oldCurrent).flatMap((l) =>
      l.event?.source === 'transcript' ? [l.event] : []
    );
    const elsewhere = pairRows(importerCopies, unfound);
    const putBackIds = new Set(
      [...archived, ...current].flatMap((l) => (l.event?.repaired ? [l.event.id] : []))
    );
    const gone = unfound.filter((r) => !elsewhere.has(r));
    const lost = gone.filter((r) => !putBackIds.has(r.id));
    if (unfound.length > 0) report.lost.sessions++;
    report.lost.events += unfound.length;
    report.lost.storedUnderAnotherId += elsewhere.size;
    report.lost.alreadyRepaired += gone.length - lost.length;

    const rawPaths = [join(dataDir, 'raw-transcripts', `${id}.jsonl`), live.files.get(id)];
    const entries = await rawEntries(rawPaths.filter((p) => p !== undefined));
    if (!entries) {
      if (registry[id]) report.noRawFile.inRegistry++;
      if (lost.length > 0) {
        report.noRawFile.withLostEvents++;
        for (const row of lost) bump(report.lost.cannot, row.event);
      }
      continue;
    }
    const over = (lines: EventLine[]) => Number(promptGap(entries, promptTexts(lines)) < 0);
    report.moreThanRaw.before += over(view);
    const short = missingPrompts(entries, promptTexts(view));
    if (lost.length === 0 && short === 0) {
      report.moreThanRaw.after += over(view);
      continue;
    }

    report.candidates++;
    if (lost.length > 0) report.lostCandidates++;
    if (short > 0) {
      report.shortCandidates[registry[id]?.source === 'transcript' ? 'imported' : 'recordedLive']++;
    }
    report.prompts.before += count(view, 'user_prompt');
    report.toolCalls.before += count(view, 'tool_use');
    const unchanged = () => {
      report.moreThanRaw.after += over(view);
      report.prompts.after += count(view, 'user_prompt');
      report.toolCalls.after += count(view, 'tool_use');
    };

    const active = sessions && now.getTime() - (await stat(sessionsPath)).mtimeMs < ACTIVE_MS;
    if (active) {
      report.skippedActive++;
      unchanged();
      const skipped = 'in a skipped, active session';
      bump(report.lost.cannot, skipped, lost.length);
      if (short > 0) {
        report.stillShort.sessions++;
        report.stillShort.prompts += short;
        bump(report.stillShort.reasons, 'active session, skipped');
      }
      continue;
    }

    const raw = eventsFromRaw(id, entries);
    const archivedSet = new Set(archived);
    const sessionsOnly = new Set(archive ? view.filter((l) => !archivedSet.has(l)) : []);
    const added = toPutBack(view, sessionsOnly, raw.events, summariesOf(entries));
    const reused = reuseLostIds(added, lost);

    // Helper agents' calls go back only where the index has a lost row for one
    const calls = lost.filter((r) => !reused.has(r) && r.event === 'tool_use' && r.id);
    if (calls.length > 0 && live.folders.has(id)) {
      const held = new Set([...archived, ...current].flatMap((l) => l.event?.tool_use_id ?? []));
      for (const event of added) if (event.tool_use_id) held.add(event.tool_use_id);
      const theirs = (await helperCalls(id, live.folders.get(id)!)).filter(
        (e) => !(e.tool_use_id && held.has(e.tool_use_id))
      );
      for (const [row, event] of pairRows(theirs, calls)) {
        event.id = row.id;
        reused.add(row);
        added.push(event);
      }
    }
    for (const event of added) {
      event.repaired = now.toISOString();
      if (![...reused].some((r) => r.id === event.id)) event.id = `${NEW_ID}${randomUUID()}`;
    }
    const lines = added.map(asLine);
    const toArchive = archive !== null || sessions === null;
    const target = toArchive ? archivePath : sessionsPath;
    const before = toArchive ? archive : sessions;
    const data = insertLines(before ?? Buffer.alloc(0), lines);
    const after = toArchive
      ? mergeLines(parseLines(data), current)
      : mergeLines(archived, parseLines(data));
    if (!losesNothing(view, after)) {
      report.refused++;
      unchanged();
      bump(report.lost.cannot, 'in a session that was refused', lost.length);
      continue;
    }
    report.lost.cameBack += reused.size;
    for (const row of lost) if (!reused.has(row)) bump(report.lost.cannot, row.event);
    report.moreThanRaw.after += over(after);
    report.prompts.after += count(after, 'user_prompt');
    report.toolCalls.after += count(after, 'tool_use');

    const stillShort = missingPrompts(entries, promptTexts(after));
    if (stillShort > 0) {
      report.stillShort.sessions++;
      report.stillShort.prompts += stillShort;
      bump(
        report.stillShort.reasons,
        raw.repeats > 0
          ? 'the raw file repeats entries, stored once'
          : raw.noTime > 0
            ? 'raw entries with no timestamp'
            : 'other'
      );
    }
    if (added.length === 0) continue;

    const known = new Set(indexed.map((r) => r.id));
    const rows = added.flatMap((e) => (known.has(e.id) ? [] : (toRow(e) ?? [])));
    report.touched++;
    report.added.events += added.length;
    report.added.helperCalls += added.filter((e) => e.agent_id).length;
    report.added.lostIdReused += reused.size;
    report.added.newId += added.length - reused.size;
    report.added.indexRows += indexData ? rows.length : 0;
    if (before === null) report.added.newFiles++;

    if (!write) continue;
    // Someone may have written since it was read; leave it for the next run
    const check = await readOrNull(target);
    if ((check === null) !== (before === null) || (check && !check.equals(before!))) {
      throw new Error('A session file changed while it was being repaired: run again');
    }
    await replace(target, data);
    if (indexData && rows.length > 0) await appendFile(indexPath, rows.join(''), 'utf-8');
  }

  return report;
}

// ── Undo ─────────────────────────────────────────────────────────────────────

/** Take out every line that carries `repaired`, and the index rows that were added for them. */
export async function undo({ dataDir, write, live }: Omit<Options, 'projectsDir'>) {
  assertNotLive(dataDir, live);
  const result = { files: 0, events: 0, indexRows: 0 };
  const newIds = new Set<string>();

  for (const folder of ['archive', 'sessions']) {
    for (const name of await readdir(join(dataDir, folder))) {
      if (!name.endsWith('.jsonl')) continue;
      const path = join(dataDir, folder, name);
      const data = await readFile(path);
      if (!data.includes('"repaired"')) continue;
      const kept: Buffer[] = [];
      let removed = 0;
      for (let start = 0; start < data.length; ) {
        const found = data.indexOf(10, start);
        const end = found < 0 ? data.length : found + 1;
        const segment = data.subarray(start, end);
        const event = parseLines(segment)[0]?.event;
        if (typeof event?.repaired === 'string') {
          removed++;
          if (event.id.startsWith(NEW_ID)) newIds.add(event.id);
        } else kept.push(segment);
        start = end;
      }
      if (removed === 0) continue;
      result.files++;
      result.events += removed;
      if (!write) continue;
      // A file left empty was made by the repair
      if (kept.length === 0) await rm(path);
      else await replace(path, Buffer.concat(kept));
    }
  }

  const indexPath = join(dataDir, 'event-index.tsv');
  const index = await readOrNull(indexPath);
  if (index && newIds.size > 0) {
    const lines = index.toString('utf-8').split('\n');
    const kept = lines.filter((l) => !newIds.has(l.split('\t')[4] ?? ''));
    result.indexRows = lines.length - kept.length;
    if (write) await replace(indexPath, kept.join('\n'));
  }
  return result;
}
