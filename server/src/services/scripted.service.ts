import { open, readdir, access } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { RegistryEntry } from '@appystack/shared';
import { logger } from '../config/logger.js';
import { readPrompt, withQueuedMessages } from './backfill.service.js';
import { _rawTranscriptsDir, readRegistry, updateRegistryRows } from './registry.service.js';

const SDK_ENTRYPOINTS = new Set(['sdk-cli', 'sdk-ts', 'sdk-py']);
/** Folders an app runs its chat in. */
const APP_CHAT_CWD = /(^|\/)(flistudio-chat-cwd|[^/]*\.fli)(\/|$)|chat\/cwd\/?$/;
const BUZZ_CONTEXT = /<context>\s+Scope:/;

type Entry = Record<string, unknown>;

/** A message's text parts, as recorded. */
function textsOf(content: unknown): string[] {
  if (typeof content === 'string') return [content];
  if (!Array.isArray(content)) return [];
  return content.flatMap((b: Entry) => (typeof b?.text === 'string' ? [b.text] : []));
}

const cameThroughBuzz = (content: unknown) =>
  textsOf(content).some(
    (t) => t.trimStart().startsWith('[Base]') || BUZZ_CONTEXT.test(t.slice(0, 3000))
  );

const isMessage = (entry: Entry) => !entry.isSidechain && readPrompt(entry) !== null;

/**
 * Is this raw transcript a scripted one-shot run? Apps send typed messages as `sdk` too (Claude
 * desktop, VS Code, app chats, Buzz), and hiding a conversation loses it, so all of these must hold:
 * the first `promptSource` is `sdk`, every `entrypoint` is an SDK one, it holds exactly one message,
 * its folder is not an app's chat, and nothing came through Buzz. Stops at the first thing that says no.
 */
export async function isScriptedRun(
  lines: Iterable<string> | AsyncIterable<string>
): Promise<boolean> {
  let sentBySdk = false;
  let fromSdk = false;
  const messages: Entry[] = [];
  const queued: Entry[] = [];

  for await (const line of lines) {
    let entry: Entry;
    try {
      entry = JSON.parse(line) as Entry;
    } catch {
      continue; // torn line
    }
    if (entry === null || typeof entry !== 'object') continue;
    const { promptSource, entrypoint, cwd } = entry;

    if (!sentBySdk && typeof promptSource === 'string') {
      if (promptSource !== 'sdk') return false;
      sentBySdk = true;
    }
    if (typeof entrypoint === 'string') {
      if (!SDK_ENTRYPOINTS.has(entrypoint)) return false;
      fromSdk = true;
    }
    if (typeof cwd === 'string' && APP_CHAT_CWD.test(cwd)) return false;

    const attachment = entry.attachment as Entry | undefined;
    if (entry.type === 'user') {
      if (cameThroughBuzz((entry.message as Entry | undefined)?.content)) return false;
      if (isMessage(entry) && messages.push(entry) > 1) return false;
    } else if (attachment?.type === 'queued_command') {
      if (cameThroughBuzz(attachment.prompt)) return false;
      queued.push(entry);
    }
  }

  // A message typed while Claude was busy counts too, unless it is also there as an ordinary entry
  const all = withQueuedMessages([...messages, ...queued]);
  return sentBySdk && fromSdk && all.filter(isMessage).length === 1;
}

/** Where each session's raw transcript is: the live file, else AngelEye's copy of it. */
async function rawFileFinder(
  claudeProjectsDir: string
): Promise<(id: string) => Promise<string | null>> {
  const live = new Map<string, string>();
  for (const project of await readdir(claudeProjectsDir).catch(() => [])) {
    for (const file of await readdir(join(claudeProjectsDir, project)).catch(() => [])) {
      if (file.endsWith('.jsonl'))
        live.set(file.slice(0, -6), join(claudeProjectsDir, project, file));
    }
  }
  return async (id) => {
    const found = live.get(id);
    if (found) return found;
    if (!/^[\w-]+$/.test(id)) return null; // never build a path from anything else
    const saved = join(_rawTranscriptsDir(), `${id}.jsonl`);
    return access(saved).then(
      () => saved,
      () => null
    );
  };
}

/** What the transcript at `path` says, or null when there is none to read. */
async function readsScripted(path: string | null, sessionId: string): Promise<boolean | null> {
  if (!path) return null;
  try {
    // Line by line, stopping at the first no: some transcripts are hundreds of MB.
    const file = await open(path);
    try {
      return await isScriptedRun(file.readLines());
    } finally {
      await file.close();
    }
  } catch (err) {
    logger.warn({ err, sessionId }, 'scripted: could not read raw transcript');
    return null;
  }
}

export interface MarkScriptedResult {
  asked: number;
  marked: number;
  not_scripted: number;
  no_raw_file: number;
  already_classed: number;
  no_row: number;
}

/**
 * Mark the scripted runs among `ids` as machine_signal. Only rows with no class yet are touched.
 * One registry write for the lot.
 */
export async function markScripted(
  ids: string[],
  dryRun: boolean,
  claudeProjectsDir = join(homedir(), '.claude', 'projects')
): Promise<MarkScriptedResult> {
  const unique = [...new Set(ids)];
  const counts = {
    asked: unique.length,
    marked: 0,
    not_scripted: 0,
    no_raw_file: 0,
    already_classed: 0,
    no_row: 0,
  };
  const registry = await readRegistry();
  const rawFile = await rawFileFinder(claudeProjectsDir);
  const scripted: string[] = [];

  for (const id of unique) {
    const row: RegistryEntry | undefined = Object.hasOwn(registry, id) ? registry[id] : undefined;
    if (!row) {
      counts.no_row++;
      continue;
    }
    if (row.session_class) {
      counts.already_classed++;
      continue;
    }
    const answer = await readsScripted(await rawFile(id), id);
    if (answer === null) counts.no_raw_file++;
    else if (answer) scripted.push(id);
    else counts.not_scripted++;
  }

  // A row classed while the files were being read keeps its class.
  counts.marked = dryRun
    ? scripted.length
    : await updateRegistryRows(scripted, (row) =>
        row.session_class ? null : { session_class: 'machine_signal' }
      );
  return counts;
}

/** A mark the importer (or its backfill) put on: the live hooks' own classes are not ours to remove. */
const isImportedMark = (row: RegistryEntry) =>
  row.session_class === 'machine_signal' && row.source === 'transcript';

/**
 * Take the machine_signal mark off the rows among `ids` that the rule no longer calls scripted. With
 * `force`, off every imported, marked row named: the undo for a batch. One registry write.
 */
export async function unmarkScripted(
  ids: string[],
  dryRun: boolean,
  force: boolean,
  claudeProjectsDir = join(homedir(), '.claude', 'projects')
) {
  const unique = [...new Set(ids)];
  const counts = {
    asked: unique.length,
    unmarked: 0,
    still_scripted: 0,
    no_raw_file: 0,
    not_eligible: 0,
    no_row: 0,
  };
  const registry = await readRegistry();
  const rawFile = await rawFileFinder(claudeProjectsDir);
  const wrong: string[] = [];

  for (const id of unique) {
    const row = Object.hasOwn(registry, id) ? registry[id] : undefined;
    if (!row) counts.no_row++;
    else if (!isImportedMark(row)) counts.not_eligible++;
    else if (force) wrong.push(id);
    else {
      const answer = await readsScripted(await rawFile(id), id);
      if (answer === null) counts.no_raw_file++;
      else if (answer) counts.still_scripted++;
      else wrong.push(id);
    }
  }

  counts.unmarked = dryRun
    ? wrong.length
    : await updateRegistryRows(wrong, (row) =>
        isImportedMark(row) ? { session_class: undefined } : null
      );
  return counts;
}
