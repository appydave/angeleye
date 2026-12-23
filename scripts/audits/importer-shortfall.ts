#!/usr/bin/env tsx
/**
 * How much did the importer's old "what was typed" rule miss? Read only: it writes nothing, anywhere.
 * Prints totals only, never text, titles, project names or session ids.
 *
 * "Messages" are the user_prompt events a rule would store. A session "would import" when at least one
 * of them is worth importing for (Claude Code's own /clear or /model alone is not).
 *
 * Run: npx tsx scripts/audits/importer-shortfall.ts [--projects <dir>] [--data <AngelEye data dir>]
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { readPrompt, skippedProjects } from '../../server/src/services/backfill.service.js';

type Entry = Record<string, unknown>;

const contentOf = (e: Entry) => (e.message as Entry | undefined)?.content;

// ── FROZEN copy of the rule as it was before 2026-12-24 (commit 2e848e2). Do not update. ──

function oldCounts(e: Entry): boolean {
  if (e.type !== 'user' || e.isMeta) return false;
  const content = contentOf(e);
  if (typeof content !== 'string') return false;
  return !content.startsWith('<') || content.startsWith('<command-message>');
}

function oldPrompt(e: Entry): string | null {
  if (e.type !== 'user' || e.isMeta) return null;
  const content = contentOf(e);
  if (typeof content !== 'string' || content.length === 0) return null;
  if (!content.startsWith('<')) return content;
  const command = content.match(/<command-name>\/?([^<]+)<\/command-name>/)?.[1];
  if (!command) return null;
  const args = content.match(/<command-args>([^<]*)<\/command-args>/)?.[1]?.trim();
  const slashed = command.startsWith('/') ? command : `/${command}`;
  return args ? `${slashed} ${args}` : slashed;
}

// ── End of frozen copy ──

function readJsonl(path: string): { rows: Entry[]; bad: boolean } {
  const rows: Entry[] = [];
  let bad = false;
  for (const line of readFileSync(path, 'utf-8').split('\n')) {
    if (!line.trim()) continue;
    try {
      rows.push(JSON.parse(line) as Entry);
    } catch {
      bad = true;
    }
  }
  return { rows, bad };
}

const { values } = parseArgs({
  options: {
    projects: { type: 'string', default: join(homedir(), '.claude', 'projects') },
    data: { type: 'string', default: join(homedir(), '.claude', 'angeleye') },
  },
});
const projectsDir = values.projects!;
const dataDir = values.data!;

// A missing registry or projects folder throws here, so it can't be mistaken for "nothing missed"
const registry = JSON.parse(readFileSync(join(dataDir, 'registry.json'), 'utf-8')) as Record<
  string,
  { source?: string }
>;

/** The stored user_prompt events of a session, or null when it has no event file. */
function storedPrompts(id: string): string[] | null {
  for (const folder of ['sessions', 'archive']) {
    try {
      const { rows } = readJsonl(join(dataDir, folder, `session-${id}.jsonl`));
      return rows.filter((r) => r.event === 'user_prompt').map((r) => String(r.prompt ?? ''));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    }
  }
  return null;
}

const tally = () => ({ sessions: 0, short: 0, missing: 0, noFile: 0 });
const imported = tally();
const live = tally();
let files = 0;
let unreadable = 0;
let tooBig = 0;
let oldSessions = 0;
let newSessions = 0;
let oldMessages = 0;
let newMessages = 0;
let summaries = 0;
let unregistered = 0;
let unregisteredOld = 0;

const seen = new Set<string>();
const skip = skippedProjects();

for (const project of readdirSync(projectsDir)) {
  const projectPath = join(projectsDir, project);
  if (skip.has(project) || !statSync(projectPath).isDirectory()) continue;

  for (const file of readdirSync(projectPath)) {
    const id = file.replace(/\.jsonl$/, '');
    if (!file.endsWith('.jsonl') || seen.has(id)) continue;
    seen.add(id);

    let session: ReturnType<typeof readJsonl>;
    try {
      session = readJsonl(join(projectPath, file));
    } catch (err) {
      // Over Node's longest string (about 512 MB). Anything else still stops the count.
      if ((err as NodeJS.ErrnoException).code !== 'ERR_STRING_TOO_LONG') throw err;
      tooBig++;
      continue;
    }
    const { rows, bad } = session;
    files++;
    if (bad) unreadable++;

    const before = rows.map(oldPrompt).filter((p) => !!p).length;
    const prompts = rows.map(readPrompt).filter((p) => p !== null);
    const oldImports = rows.some(oldCounts);
    const newImports = prompts.some((p) => p.counts);
    const compacted = rows.filter((e) => e.isCompactSummary).map(oldPrompt);

    oldMessages += before;
    newMessages += prompts.length;
    summaries += compacted.filter((p) => !!p).length;
    if (oldImports) oldSessions++;
    if (newImports) newSessions++;

    const row = registry[id];
    if (!row) {
      if (newImports) unregistered++;
      if (newImports && oldImports) unregisteredOld++;
      continue;
    }

    const group = row.source === 'transcript' ? imported : live;
    const stored = storedPrompts(id);
    // Stored summaries are not messages, so they must not stand in for missing ones
    let held = stored?.length ?? 0;
    const left = [...(stored ?? [])];
    for (const summary of compacted) {
      const at = summary ? left.indexOf(summary) : -1;
      if (at >= 0) {
        left.splice(at, 1);
        held--;
      }
    }

    group.sessions++;
    const missing = Math.max(0, prompts.length - held);
    if (missing > 0) {
      group.short++;
      group.missing += missing;
      if (stored === null) group.noFile++;
    }
  }
}

const line = (t: ReturnType<typeof tally>) =>
  `${t.sessions} sessions, ${t.short} short, ${t.missing} messages missing (${t.noFile} with no event file)`;

console.log(
  [
    `session files read: ${files}`,
    `too big to read whole, the importer can't import these: ${tooBig}`,
    `files with an unreadable line (the importer rejects these whole): ${unreadable}`,
    `sessions the importer would import, old rule: ${oldSessions}`,
    `sessions the importer would import, new rule: ${newSessions}`,
    `messages, old rule: ${oldMessages}`,
    `messages, new rule: ${newMessages}`,
    `compaction summaries the old rule counted as messages: ${summaries}`,
    `new-rule sessions not in the registry: ${unregistered} (old rule would also import: ${unregisteredOld})`,
    `stored from a transcript: ${line(imported)}`,
    `recorded live by hooks (not the importer): ${line(live)}`,
  ].join('\n')
);
