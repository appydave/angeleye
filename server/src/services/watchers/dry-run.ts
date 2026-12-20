/**
 * Replay one stored day through every watcher. Sinks are never called. Writes a report;
 * with store=true the findings are also saved so they can be marked in the app.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { AngelEyeEvent, Finding, WatcherRun, WatcherSettings } from '@appystack/shared';
import { readRegistry } from '../registry.service.js';
import { loadConfig, watchersDir } from './config.js';
import { sessionsOn, type DaySession } from './day.js';
import { actedOnNonGo, baseRun, evaluate, promptText, type EvalResult } from './evaluate.js';
import { askHaiku, type AskModel } from './haiku.js';
import { eligible, judgeSession } from './nightly.js';
import { redact } from './redact.js';
import { excluded } from './runner.js';
import { addPromise, saveFinding } from './store.js';
import { runSummary } from './views.js';

export interface DryRunOptions {
  /** false = free rules only: no model call. */
  model: boolean;
  store: boolean;
  ask?: AskModel;
  concurrency?: number;
}

export interface DryRunResult {
  runs: WatcherRun[];
  findings: Finding[];
  events: Record<string, number>;
  sessions: number;
  reportPath: string;
}

const gateOnly: AskModel = async () => {
  throw new Error('gate-only run');
};

export async function dryRun(day: string, opts: DryRunOptions): Promise<DryRunResult> {
  const { file } = await loadConfig();
  const watchers = file.watchers.filter((w) => w.enabled && w.mode !== 'off');
  const ask = opts.model ? (opts.ask ?? askHaiku) : gateOnly;
  const calls = new Map<string, number>();
  const budget = (w: WatcherSettings) => {
    if (!opts.model) return false;
    const n = calls.get(w.id) ?? 0;
    calls.set(w.id, n + 1);
    return n < w.limits.max_per_day;
  };
  const runs: WatcherRun[] = [];
  const findings: Finding[] = [];
  const results: EvalResult[] = [];
  const events: Record<string, number> = {};
  const rejected: string[] = [];
  const notTyped: string[] = [];
  const head = (t: string | undefined, fromEnd = false) => {
    const flat = redact(t ?? '')
      .replace(/\s+/g, ' ')
      .replace(/\|/g, '/')
      .trim();
    return fromEnd ? flat.slice(-90) : flat.slice(0, 90);
  };
  const take = (r: EvalResult) => {
    runs.push(r.run);
    findings.push(...r.findings);
    results.push(r);
  };

  async function session(s: DaySession): Promise<void> {
    const turnRuns: WatcherRun[] = [];
    for (const event of s.today) {
      for (const w of watchers.filter((x) => x.when.kind === 'live')) {
        const nonGo = w.id === 'frustration-go' && event.event === 'stop';
        if (w.reads.event !== event.event && !nonGo) continue;
        const skip = await excluded(s.sessionId, s.events, w, file.ignore_pii_flags);
        if (!nonGo) events[w.id] = (events[w.id] ?? 0) + 1;
        if (skip.reason) {
          if (!nonGo)
            runs.push(baseRun(w, event, { status: 'skipped_excluded', error: skip.reason }));
          continue;
        }
        if (nonGo) {
          const f = actedOnNonGo(w, event, turnRuns, s.events, skip.project);
          if (f) findings.push(f);
          continue;
        }
        const res = await evaluate(w, event, {
          events: s.events,
          project: skip.project,
          ask,
          budget,
        });
        if (!res) continue;
        take(res);
        turnRuns.push(res.run);
        if (res.run.gate === 'reject' && w.id === 'promise-made' && rejected.length < 20) {
          rejected.push(head(event.last_message, true));
        }
        if (res.run.status === 'skipped_not_typed' && notTyped.length < 20) {
          notTyped.push(`${res.run.error}: ${head(promptText(event as AngelEyeEvent))}`);
        }
      }
    }
    const nightly = watchers.find((w) => w.when.kind === 'nightly');
    if (!nightly || !opts.model) return;
    const entry = (await readRegistry())[s.sessionId];
    if (!eligible(s, entry)) return;
    const skip = await excluded(s.sessionId, s.events, nightly, file.ignore_pii_flags);
    events[nightly.id] = (events[nightly.id] ?? 0) + 1;
    if (skip.reason) return;
    take(await judgeSession(nightly, s, skip.project, ask, budget));
  }

  const queue = await sessionsOn(day);
  const sessions = queue.length;
  await Promise.all(
    Array.from({ length: opts.concurrency ?? 4 }, async () => {
      for (let s = queue.pop(); s; s = queue.pop()) await session(s);
    })
  );

  if (opts.store) {
    for (const r of results) if (r.promise) await addPromise(r.promise);
    for (const f of findings) await saveFinding(f);
  }

  const summary = runSummary(runs);
  const gatePass = summary['promise-made'];
  const lines = [
    `# Watchers dry run, ${day}${opts.model ? '' : ' (free rules only, no model call)'}`,
    '',
    `Sessions with events that day: ${sessions}. Sinks stubbed: nothing was sent anywhere.`,
    '',
    '| Watcher | Events read | Excluded | Not typed | Gate pass | Calls | Fired | Errors | Tokens | US$ (list price) |',
    '|---|---|---|---|---|---|---|---|---|---|',
    ...watchers.map((w) => {
      const mine = runs.filter((r) => r.watcher === w.id);
      const s = summary[w.id];
      const gated = (s?.gate_pass ?? 0) + (s?.gate_reject ?? 0);
      return `| ${w.id} | ${events[w.id] ?? 0} | ${mine.filter((r) => r.status === 'skipped_excluded').length} | ${mine.filter((r) => r.status === 'skipped_not_typed').length} | ${gated ? `${s?.gate_pass}/${gated} (${Math.round((100 * (s?.gate_pass ?? 0)) / gated)}%)` : '-'} | ${s?.calls ?? 0} | ${findings.filter((f) => f.watcher === w.id).length} | ${s?.errors ?? 0} | ${s?.tokens ?? 0} | ${(s?.cost_usd ?? 0).toFixed(4)} |`;
    }),
    '',
    gatePass ? `Promise gate target 15-35%.` : '',
  ];
  for (const w of watchers) {
    const mine = findings.filter((f) => f.watcher === w.id);
    lines.push('', `## ${w.title} (${mine.length})`, '');
    if (!mine.length) continue;
    lines.push('| Would-be message | Evidence | Project | Was it right? |', '|---|---|---|---|');
    for (const f of mine.slice(0, 10)) {
      lines.push(
        `| ${f.summary.replace(/\|/g, '/')} | ${f.evidence.replace(/\|/g, '/')} | ${f.project} | |`
      );
    }
  }
  lines.push('', '## Turns the promise word check rejected (eyeball for a missed promise)', '');
  lines.push(...rejected.map((r) => `- …${r}`));
  lines.push('', '## Lines the who-typed filter dropped (was any of these you?)', '');
  lines.push(...notTyped.map((r) => `- ${r}`));
  const errors = [
    ...new Set(
      runs.filter((r) => r.status === 'error' || r.status === 'timeout').map((r) => r.error)
    ),
  ];
  if (errors.length) lines.push('', '## Errors', '', ...errors.slice(0, 10).map((e) => `- ${e}`));

  await mkdir(watchersDir(), { recursive: true });
  const base = join(watchersDir(), `dry-run-${day}${opts.model ? '' : '-gates'}`);
  await writeFile(`${base}.md`, lines.join('\n') + '\n', 'utf-8');
  await writeFile(
    `${base}.jsonl`,
    [...runs, ...findings].map((r) => JSON.stringify(r)).join('\n') + '\n',
    'utf-8'
  );
  return { runs, findings, events, sessions, reportPath: `${base}.md` };
}
