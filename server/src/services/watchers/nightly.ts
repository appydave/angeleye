/** W3: once a night, one question per ended session about yesterday. Never a transcript. */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { AngelEyeEvent, RegistryEntry, WatcherSettings } from '@appystack/shared';
import { logger } from '../../config/logger.js';
import { readRegistry, updateRegistry } from '../registry.service.js';
import { appendEnrichmentPass } from '../enrichment.service.js';
import { loadConfig, machineOn, watchersDir } from './config.js';
import { sessionsOn, type DaySession } from './day.js';
import { askModel, baseRun, finding, promptText, type EvalResult } from './evaluate.js';
import { askHaiku, type AskModel } from './haiku.js';
import { redact } from './redact.js';
import { typedWords } from './rules.js';
import { budgetFrom, excluded, record } from './runner.js';
import { localDay, readRuns } from './store.js';

/** Kept well clear of the enrichment loop's version numbers: _doAppend skips a repeat. */
export const OUTCOME_VERSION_BASE = 1000;

export function typedLines(events: AngelEyeEvent[]): string[] {
  return events
    .filter((e) => e.event === 'user_prompt')
    .map((e) => typedWords(promptText(e)))
    .filter((v) => v.typed)
    .map((v) => v.text);
}

export function digest(s: DaySession, entry: RegistryEntry | undefined, project: string): string {
  const lines = typedLines(s.events);
  const step = Math.max(1, lines.length / 12);
  const picked = Array.from(
    { length: Math.min(12, lines.length) },
    (_, i) => lines[Math.floor(i * step)] as string
  );
  const tools: Record<string, number> = {};
  for (const e of s.events)
    if (e.event === 'tool_use' && e.tool) tools[e.tool] = (tools[e.tool] ?? 0) + 1;
  const last = [...s.events]
    .reverse()
    .find((e) => e.event === 'stop' && e.last_message)?.last_message;
  const cut = (t: string, n: number) => redact(t).slice(0, n);
  return [
    `PROJECT: ${project}`,
    `FIRST PROMPT: ${cut(lines[0] ?? '', 300)}`,
    `TYPED LINES:\n${picked.map((l) => `- ${cut(l, 300)}`).join('\n')}`,
    `LAST AGENT MESSAGE: ${cut(last ?? '(none)', 800)}`,
    `TOOL COUNTS: ${JSON.stringify(tools)}`,
    `GIT OUTCOME: ${entry?.has_git_outcome ?? false}  CLOSING CEREMONY: ${entry?.has_closing_ceremony ?? false}`,
  ].join('\n');
}

export function eligible(s: DaySession, entry: RegistryEntry | undefined): boolean {
  if (entry?.is_junk || entry?.session_subtype === 'meta.silent_session') return false;
  if (entry?.session_class === 'machine_signal') return false;
  return typedLines(s.events).length > 0;
}

export async function judgeSession(
  w: WatcherSettings,
  s: DaySession,
  project: string,
  ask: AskModel,
  budget: (w: WatcherSettings) => boolean
): Promise<EvalResult> {
  const anchor = s.today[s.today.length - 1] as AngelEyeEvent;
  const event: AngelEyeEvent = { ...anchor, id: `batch-${localDay(anchor.ts)}` };
  const run = baseRun(w, event);
  const entry = (await readRegistry())[s.sessionId];
  const a = await askModel(w, digest(s, entry, project), run, { ask, budget });
  const out: EvalResult = { run, findings: [] };
  if (a && Number(a.video_idea_score) >= Number(w.threshold.value)) {
    run.fired = true;
    out.findings.push(
      finding(w, event, project, {
        kind: 'video_idea',
        summary: `Video idea ${a.video_idea_score}/5: ${a.video_title}`,
        evidence: String(a.video_pitch),
        answer: a,
        confidence: 1,
        decided_by: 'haiku',
      })
    );
  }
  return out;
}

export async function runNightly(
  day: string,
  ask: AskModel = askHaiku
): Promise<{ asked: number; errors: number }> {
  const { file } = await loadConfig();
  const w = file.watchers.find((x) => x.id === 'video-idea-outcome');
  const result = { asked: 0, errors: 0 };
  if (!machineOn(file) || !w || !w.enabled || w.mode === 'off') return result;
  // Resumable: a session with an ok row for this day is not asked again.
  const runs = await readRuns(day);
  const done = new Set(
    runs.filter((r) => r.watcher === w.id && r.status === 'ok').map((r) => r.session_id)
  );
  const todays = await readRuns(localDay());
  const spent = budgetFrom(todays);
  let asked = 0;
  for (const s of await sessionsOn(day)) {
    if (done.has(s.sessionId)) continue;
    const entry = (await readRegistry())[s.sessionId];
    if (!eligible(s, entry)) continue;
    const skip = await excluded(s.sessionId, s.events, w, file.ignore_pii_flags);
    if (skip.reason) continue;
    const res = await judgeSession(
      w,
      s,
      skip.project,
      ask,
      (x) => spent(x) && asked < x.limits.max_per_day
    );
    asked++;
    result.asked++;
    await record(w, res);
    const a = res.run.answer;
    if (res.run.status !== 'ok' || !a) {
      result.errors++;
      continue;
    }
    if (w.mode === 'live' && entry) {
      const outcome = a.outcome as RegistryEntry['session_outcome'];
      await appendEnrichmentPass(s.sessionId, {
        version: OUTCOME_VERSION_BASE + w.prompt_version,
        enriched_at: new Date().toISOString(),
        model: 'claude-haiku-5-5',
        changes: { session_outcome: outcome },
        notes: redact(String(a.outcome_evidence)),
      });
      await updateRegistry(s.sessionId, { session_outcome: outcome });
    }
  }
  return result;
}

const statePath = () => join(watchersDir(), 'nightly-state.json');

/** Run yesterday's batch once, after nightly_at. Safe to call as often as you like. */
export async function nightlyIfDue(now = new Date(), ask: AskModel = askHaiku): Promise<boolean> {
  const { file } = await loadConfig();
  const at = file.watchers.find((w) => w.id === 'video-idea-outcome')?.when.nightly_at;
  const hhmm = now.toTimeString().slice(0, 5);
  if (!machineOn(file) || !at || hhmm < at) return false;
  const yesterday = localDay(now.getTime() - 86_400_000);
  try {
    if (JSON.parse(await readFile(statePath(), 'utf-8')).last === yesterday) return false;
  } catch {
    /* never run */
  }
  const { errors } = await runNightly(yesterday, ask);
  if (errors) return true; // leave the state: the next tick retries only the failed sessions
  await mkdir(watchersDir(), { recursive: true });
  await writeFile(statePath(), JSON.stringify({ last: yesterday }), 'utf-8');
  return true;
}

let running = false;

export function startNightly(): void {
  setInterval(() => {
    if (running) return;
    running = true;
    nightlyIfDue()
      .catch((err: unknown) => logger.warn({ err }, 'Nightly watcher batch failed'))
      .finally(() => (running = false));
  }, 10 * 60_000).unref();
}
