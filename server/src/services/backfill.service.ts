import { readFile, readdir, access } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { AngelEyeEvent, RegistryEntry } from '@appystack/shared';
import { readRegistry, updateRegistry, _sessionsDir, _archiveDir } from './registry.service.js';
import { writeEvent } from './sessions.service.js';
import { parseDerivedFrom, hasSameParents } from './chain.service.js';
import { isScriptedRun } from './scripted.service.js';
import { maskOrBlank } from './mask.service.js';

// ── Session Title Extraction ─────────────────────────────────────────────────────
//
// Claude Code writes a session's name in TWO entry types, and AngelEye read only
// one of them:
//
//   custom-title  {"type":"custom-title","customTitle":"…"}  — user, via /rename
//   ai-title      {"type":"ai-title","aiTitle":"…"}          — model-generated
//
// `ai-title` is not a rename of `custom-title`; both are live. A 2026-08-21 census
// of the 455 live JSONLs found 2,783 custom-title and 4,115 ai-title entries, and
// `grep -rn "ai-title\|aiTitle" server/src client/src shared/src` returned nothing
// — so the majority source of session names was invisible while AngelEye's own
// enrichment loop derived the same thing from scratch.
//
// PRECEDENCE IS EXPLICIT AND DELIBERATE: a user-chosen name always beats a
// machine-chosen one, no matter which was written last. Within each kind, last
// wins — that is Claude Code's own behaviour, since /rename appends rather than
// mutating. Letting a single last-wins loop pick across both kinds would mean an
// ai-title regenerated after a /rename silently overwrote the user's choice.

export interface ExtractedTitle {
  title: string;
  source: 'custom-title' | 'ai-title';
}

export function extractSessionTitle(lines: string[]): ExtractedTitle | null {
  let lastCustom: string | null = null;
  let lastAi: string | null = null;

  for (const line of lines) {
    try {
      const entry = JSON.parse(line) as Record<string, unknown>;
      if (entry.type === 'custom-title' && typeof entry.customTitle === 'string') {
        lastCustom = entry.customTitle;
      } else if (entry.type === 'ai-title' && typeof entry.aiTitle === 'string') {
        lastAi = entry.aiTitle;
      }
    } catch {
      // skip malformed lines
    }
  }

  if (lastCustom !== null) return { title: lastCustom, source: 'custom-title' };
  if (lastAi !== null) return { title: lastAi, source: 'ai-title' };
  return null;
}

// ── Transcript Backfill ─────────────────────────────────────────────────────────

export interface BackfillResult {
  scanned: number;
  imported: number;
  skipped: number;
  repaired: number;
  errors: number;
  linked: number; // sessions whose continued_from chain links were written/changed
}

// ── Skill-Expanded Prompt Extraction ────────────────────────────────────────
// When a user types /bmad-sm VS 2.4, Claude Code expands the skill and the
// JSONL records the expanded content starting with <command-name>/bmad-sm</command-name>.
// Extract the original command + args so E01/E02 extractors can find them.

const COMMAND_NAME_RE = /<command-name>\/?([^<]+)<\/command-name>/;
const COMMAND_ARGS_RE = /<command-args>([^<]*)<\/command-args>/;

function extractSkillPrompt(content: string): string | null {
  const cmdMatch = content.match(COMMAND_NAME_RE);
  if (!cmdMatch) return null;

  const command = cmdMatch[1]!.startsWith('/') ? cmdMatch[1]! : `/${cmdMatch[1]!}`;
  const argsMatch = content.match(COMMAND_ARGS_RE);
  const args = argsMatch?.[1]?.trim();

  return args ? `${command} ${args}` : command;
}

// ── What Was Typed ──────────────────────────────────────────────────────────

/** Blocks Claude Code writes itself. Anything else, `<pasted_content>` and `<hc>` included, is typed. */
const HARNESS_TAGS = new Set([
  'system-reminder',
  'local-command-caveat',
  'local-command-stdout',
  'local-command-stderr',
  'command-name',
  'command-message',
  'command-args',
  'task-notification',
  'teammate-message',
  'artifact-content-authored-by-others',
  'bash-input',
  'bash-stdout',
  'bash-stderr',
  'ide_opened_file',
  'ide_selection',
]);

const OPENING_TAG_RE = /\s*<([A-Za-z][\w-]*)(?:\s[^<>]*)?>/y;
const REMINDER_OPEN = '<system-reminder>';
const REMINDER_CLOSE = '</system-reminder>';

/**
 * Cut the harness blocks in front of the text, and any reminders after it. A harness tag that is never
 * closed takes the rest of the text with it. Reminders in the middle of typed text are left alone.
 * Walks by index, so a very large message stays quick.
 */
function splitHarness(text: string): { typed: string; harness: string; firstTag?: string } {
  let start = 0;
  let firstTag: string | undefined;
  for (;;) {
    OPENING_TAG_RE.lastIndex = start;
    const match = OPENING_TAG_RE.exec(text);
    const tag = match?.[1];
    if (!match || !tag || !HARNESS_TAGS.has(tag)) break;
    // Reminders and the /clear caveat come before what was asked for; they don't say what kind it was
    if (tag !== 'system-reminder' && tag !== 'local-command-caveat') firstTag ??= tag;
    if (match[0].endsWith('/>')) {
      start = OPENING_TAG_RE.lastIndex;
      continue;
    }
    const close = text.indexOf(`</${tag}>`, OPENING_TAG_RE.lastIndex);
    if (close < 0) return { typed: '', harness: text.slice(0, start), firstTag };
    start = close + tag.length + 3;
  }

  let end = text.trimEnd().length;
  while (text.endsWith(REMINDER_CLOSE, end)) {
    // Search strictly inside this block, so the position always moves back
    const open = text.lastIndexOf(
      REMINDER_OPEN,
      end - REMINDER_CLOSE.length - REMINDER_OPEN.length
    );
    if (open < start) break;
    end = open;
    while (end > start && /\s/.test(text[end - 1]!)) end--;
  }

  return { typed: text.slice(start, end).trim(), harness: text.slice(0, start), firstTag };
}

export interface Prompt {
  text: string; // what the user_prompt event stores
  counts: boolean; // worth importing a session for
}

/**
 * What a person (or a script) typed in this entry, or null. The one place that decides it, for both the
 * "is this session worth importing" count and the stored events.
 *
 * A typed skill counts: Claude Code writes it as `<command-message>` first. Its own commands (/clear,
 * /model) start with `<command-name>`; alone they give an event but are not worth importing a session for.
 */
export function readPrompt(entry: Record<string, unknown>): Prompt | null {
  if (entry.type !== 'user' || entry.isMeta || entry.isCompactSummary) return null;

  const content = (entry.message as Record<string, unknown> | undefined)?.content;
  const parts = Array.isArray(content)
    ? (content as Record<string, unknown>[]).map((b) => (b.type === 'text' ? b.text : null))
    : [content];

  const typed: string[] = [];
  let command: string | null = null;
  let isSkill = false;
  for (const part of parts) {
    if (typeof part !== 'string') continue;
    const split = splitHarness(part);
    if (split.firstTag === 'command-message' || split.firstTag === 'command-name') {
      command ??= extractSkillPrompt(split.harness);
      isSkill ||= split.firstTag === 'command-message';
    }
    if (split.typed && !split.typed.startsWith('[Request interrupted')) typed.push(split.typed);
  }

  if (isSkill && command) return { text: command, counts: true };
  if (typed.length > 0) return { text: typed.join('\n'), counts: true };
  return command ? { text: command, counts: false } : null;
}

export function isRealPrompt(entry: Record<string, unknown>): boolean {
  return readPrompt(entry)?.counts ?? false;
}

/** How far apart the two records of one message can be, when the file has both. */
const SAME_MESSAGE_MS = 600_000;

type Entry = Record<string, unknown>;

/**
 * A message typed while Claude was busy is recorded as a `queued_command` attachment, not a user
 * entry. This is that record in a user entry's shape, or null when it isn't a person's message:
 * task notifications and other agents' messages have another origin.
 */
function queuedAsUser(entry: Entry): Entry | null {
  const attachment = entry.attachment as Entry | undefined;
  if (entry.type !== 'attachment' || attachment?.type !== 'queued_command') return null;
  const origin = attachment.origin as Entry | undefined;
  if (attachment.commandMode !== 'prompt' || origin?.kind !== 'human' || attachment.isMeta) {
    return null;
  }
  return {
    type: 'user',
    uuid: entry.uuid,
    timestamp: entry.timestamp,
    cwd: entry.cwd,
    message: { role: 'user', content: attachment.prompt },
  };
}

const timeOf = (entry: Entry) => Date.parse(String(entry.timestamp ?? ''));

/**
 * The transcript's entries with each typed queued message turned into a user entry, so that one
 * reader serves the importer, the audit and the repair. A queued message that the file also holds as
 * an ordinary entry is left as it was, and so not read twice.
 */
export function withQueuedMessages(entries: Entry[]): Entry[] {
  const queued = new Map<Entry, Entry>();
  for (const entry of entries) {
    const user = queuedAsUser(entry);
    if (user) queued.set(entry, user);
  }
  if (queued.size === 0) return entries;

  // Ordinary entries by their text, each of which can stand for one queued record
  const ordinary = new Map<string, number[]>();
  for (const entry of entries) {
    const text = readPrompt(entry)?.text;
    if (!text) continue;
    const times = ordinary.get(text);
    if (times) times.push(timeOf(entry));
    else ordinary.set(text, [timeOf(entry)]);
  }

  return entries.map((entry) => {
    const user = queued.get(entry);
    const text = user && readPrompt(user)?.text;
    if (!user || !text) return entry;
    const times = ordinary.get(text) ?? [];
    const claimed = times.findIndex((t) => Math.abs(t - timeOf(entry)) <= SAME_MESSAGE_MS);
    if (claimed < 0) return user;
    times.splice(claimed, 1);
    return entry;
  });
}

/** Project folders never to import, from ANGELEYE_SKIP_PROJECTS: folder names as in ~/.claude/projects, comma-separated. */
export function skippedProjects(value = process.env.ANGELEYE_SKIP_PROJECTS): Set<string> {
  return new Set(
    (value ?? '')
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean)
  );
}

export function transcriptToEvents(sessionId: string, entries: unknown[]): AngelEyeEvent[] {
  const events: AngelEyeEvent[] = [];

  for (const e of entries as Record<string, unknown>[]) {
    const ts = (e.timestamp as string) ?? new Date().toISOString();
    const cwd = (e.cwd as string) ?? '';

    const prompt = readPrompt(e)?.text;
    if (prompt) {
      events.push({
        id: crypto.randomUUID(),
        session_id: sessionId,
        ts,
        source: 'transcript',
        event: 'user_prompt',
        cwd,
        prompt: maskOrBlank(prompt),
      });
    }

    if (e.type === 'assistant') {
      const content = (e.message as Record<string, unknown>)?.content;
      if (Array.isArray(content)) {
        for (const block of content as Record<string, unknown>[]) {
          if (block.type === 'tool_use' && typeof block.name === 'string') {
            events.push({
              id: crypto.randomUUID(),
              session_id: sessionId,
              ts,
              source: 'transcript',
              event: 'tool_use',
              cwd,
              tool: block.name,
            });
          }
        }
      }
    }
  }

  return events;
}

/** Is there an event file for this session? An ended session's file has been moved to the archive. */
async function hasEventFile(sessionId: string): Promise<boolean> {
  for (const dir of [_sessionsDir(), _archiveDir()]) {
    try {
      await access(join(dir, `session-${sessionId}.jsonl`));
      return true;
    } catch {
      // not there
    }
  }
  return false;
}

/**
 * Has someone else got this session since the import started? The live hooks write a session's event
 * before its row, so either one is enough. Asked right before the first write; the row is read last.
 */
async function alreadyRecorded(sessionId: string): Promise<boolean> {
  return (await hasEventFile(sessionId)) || sessionId in (await readRegistry());
}

export async function backfillTranscripts(
  claudeProjectsDir = join(homedir(), '.claude', 'projects')
): Promise<BackfillResult> {
  const result = { scanned: 0, imported: 0, skipped: 0, repaired: 0, errors: 0, linked: 0 };

  // Read existing registry once
  const registry = await readRegistry();

  // Walk project dirs
  let projectDirs: string[];
  try {
    projectDirs = await readdir(claudeProjectsDir);
  } catch {
    return result; // dir doesn't exist — not an error
  }

  const skip = skippedProjects();
  for (const projectSlug of projectDirs) {
    if (skip.has(projectSlug)) continue;
    const projectPath = join(claudeProjectsDir, projectSlug);
    let sessionFiles: string[];
    try {
      sessionFiles = (await readdir(projectPath)).filter((f) => f.endsWith('.jsonl'));
    } catch {
      continue;
    }

    for (const file of sessionFiles) {
      const sessionId = file.replace('.jsonl', '');
      result.scanned++;

      // Skip already-known sessions — but still backfill name and missing events
      if (registry[sessionId]) {
        let needsWork = false;

        // Backfill name if null
        if (registry[sessionId].name === null || registry[sessionId].name === undefined) {
          needsWork = true;
        }

        // Re-extract events only if there is no event file, live or archived
        const hasEvents = await hasEventFile(sessionId);
        if (!hasEvents) needsWork = true;

        // Chain links: always check (cheap string pre-filter) so existing rows get linked.
        // Idempotent — only writes when the parsed parents differ from what is stored.
        try {
          const rawForLinks = await readFile(join(projectPath, file), 'utf-8');
          const parents = parseDerivedFrom(rawForLinks.split('\n'));
          if (parents.length > 0 && !hasSameParents(registry[sessionId], parents)) {
            await updateRegistry(sessionId, { continued_from: parents });
            registry[sessionId] = { ...registry[sessionId], continued_from: parents };
            result.linked++;
          }
        } catch {
          // non-fatal
        }

        if (needsWork) {
          try {
            const raw = await readFile(join(projectPath, file), 'utf-8');
            const lines = raw.split('\n').filter((l) => l.trim());

            // Backfill name
            if (registry[sessionId].name === null || registry[sessionId].name === undefined) {
              const extracted = extractSessionTitle(lines);
              if (extracted) {
                await updateRegistry(sessionId, { name: extracted.title });
              }
            }

            // Re-extract events if event file is missing
            if (!hasEvents) {
              const entries = withQueuedMessages(lines.map((l) => JSON.parse(l)));
              const events = transcriptToEvents(sessionId, entries);
              for (const event of events) {
                await writeEvent(event);
              }
              if (events.length > 0) result.repaired++;
            }
          } catch {
            // non-fatal — skip
          }
        }

        result.skipped++;
        continue;
      }

      try {
        const raw = await readFile(join(projectPath, file), 'utf-8');
        const lines = raw.split('\n').filter((l) => l.trim());
        const entries = withQueuedMessages(lines.map((l) => JSON.parse(l)));

        // Extract metadata from entries
        const cwdEntry = entries.find((e) => e.cwd);
        const cwd = (cwdEntry?.cwd as string | undefined) ?? '';
        const timestamps = entries
          .filter((e) => e.timestamp)
          .map((e) => e.timestamp as string)
          .sort();
        const started_at = timestamps[0] ?? new Date().toISOString();
        const last_active = timestamps[timestamps.length - 1] ?? started_at;

        // Count real user prompts: typed text and typed skills, not meta entries
        const promptCount = entries.filter(isRealPrompt).length;

        if (promptCount === 0) {
          result.skipped++; // empty/meta-only sessions aren't useful
          continue;
        }

        // Derive project from cwd
        const project_dir = cwd;
        const project = cwd.split('/').filter(Boolean).pop() ?? '';

        const parents = parseDerivedFrom(lines);

        // Session name: user-chosen /rename title, else the model-generated ai-title
        const sessionName = extractSessionTitle(lines)?.title ?? null;

        // A scripted one-shot run is not a chat, and the default list leaves machine_signal out
        const scripted = await isScriptedRun(lines);

        // The registry read at the start is stale by now: a long import takes minutes
        if (await alreadyRecorded(sessionId)) {
          result.skipped++;
          continue;
        }

        // Write to registry
        await updateRegistry(sessionId, {
          session_id: sessionId,
          project,
          project_dir,
          started_at,
          last_active,
          status: 'ended',
          source: 'transcript',
          name: sessionName,
          tags: [],
          workspace_id: null,
          ...(parents.length > 0 && { continued_from: parents }),
          ...(scripted && { session_class: 'machine_signal' as const }),
        });
        if (parents.length > 0) result.linked++;

        // Write events to sessions dir
        const events = transcriptToEvents(sessionId, entries);
        for (const event of events) {
          await writeEvent(event);
        }

        registry[sessionId] = { session_id: sessionId } as RegistryEntry; // mark known
        result.imported++;
      } catch {
        result.errors++;
      }
    }
  }

  return result;
}
