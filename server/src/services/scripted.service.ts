import { open, readdir, access } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { RegistryEntry } from '@appystack/shared';
import { logger } from '../config/logger.js';
import { _rawTranscriptsDir, readRegistry, updateRegistryRows } from './registry.service.js';

/**
 * Is this raw transcript a scripted one-shot run? Yes when its first entry with a `promptSource` says
 * `sdk` (typed sessions say `typed`). `entrypoint` can't tell: claude-desktop appears with both.
 */
export async function isScriptedRun(
  lines: Iterable<string> | AsyncIterable<string>
): Promise<boolean> {
  for await (const line of lines) {
    if (!line.includes('"promptSource"')) continue;
    try {
      const entry = JSON.parse(line) as { promptSource?: unknown } | null;
      if (typeof entry?.promptSource === 'string') return entry.promptSource === 'sdk';
    } catch {
      // torn line
    }
  }
  return false;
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
    const path = await rawFile(id);
    if (!path) {
      counts.no_raw_file++;
      continue;
    }
    try {
      // Line by line, stopping at the first answer: some transcripts are hundreds of MB.
      const file = await open(path);
      try {
        if (await isScriptedRun(file.readLines())) scripted.push(id);
        else counts.not_scripted++;
      } finally {
        await file.close();
      }
    } catch (err) {
      logger.warn({ err, sessionId: id }, 'markScripted: could not read raw transcript');
      counts.no_raw_file++;
    }
  }

  // A row classed while the files were being read keeps its class.
  counts.marked = dryRun
    ? scripted.length
    : await updateRegistryRows(scripted, (row) =>
        row.session_class ? null : { session_class: 'machine_signal' }
      );
  return counts;
}
