/**
 * Live watchers. observe() is called after writeEvent and returns at once: the work runs on
 * its own single queue, so a model call never delays the hook reply or event storage.
 */
import type { AngelEyeEvent, WatcherRun, WatcherSettings } from '@appystack/shared';
import { logger } from '../../config/logger.js';
import { getSessionEvents } from '../sessions.service.js';
import { readRegistry } from '../registry.service.js';
import { detectPiiFlags } from '../classifier.service.js';
import { allSessionEvents, dedupeKeys } from './dedupe.js';
import { seatName } from './rules.js';
import { loadConfig, machineOn } from './config.js';
import { actedOnNonGo, baseRun, evaluate, type EvalResult } from './evaluate.js';
import { askHaiku, type AskModel } from './haiku.js';
import { push, type PushDeps } from './push.js';
import { addPromise, localDay, readFindings, readRuns, saveFinding, saveRun } from './store.js';
import { maskOrBlank } from '../mask.service.js';

let ask: AskModel = askHaiku;
let pushDeps: PushDeps = {};

export function _setWatcherDeps(deps: { ask?: AskModel; push?: PushDeps }): void {
  ask = deps.ask ?? askHaiku;
  pushDeps = deps.push ?? {};
}

const MAX_PENDING = 200;
let pending = 0;
let chain: Promise<void> = Promise.resolve();

export function drainWatchers(): Promise<void> {
  return chain;
}

export function observe(event: AngelEyeEvent): void {
  if (!['user_prompt', 'stop', 'tool_failure'].includes(event.event)) return;
  if (pending >= MAX_PENDING) {
    logger.warn({ event: event.event }, 'Watcher queue full, event skipped');
    return;
  }
  pending++;
  chain = chain
    .then(() => handle(event))
    .catch((err: unknown) => {
      logger.warn({ err }, 'Watcher failed (event is stored; nothing else affected)');
    })
    .finally(() => {
      pending--;
    });
}

/** Why this session must not be judged at all, or null. */
export async function excluded(
  sessionId: string,
  events: AngelEyeEvent[],
  w: WatcherSettings,
  ignoreFlags: string[]
): Promise<{ reason: string | null; project: string }> {
  const entry = (await readRegistry())[sessionId];
  const cwd = entry?.project_dir ?? events.find((e) => e.cwd)?.cwd ?? '';
  let project = entry?.project ?? cwd.split('/').pop() ?? '';
  // A seat restarted in the brains folder shows up as "brains": use its OpenRig seat name.
  if (project === 'brains')
    project = seatName(events) ?? seatName(await allSessionEvents(sessionId)) ?? project;
  if (w.exclude_project_dirs.some((d) => d && cwd.startsWith(d)))
    return { reason: 'excluded project', project };
  if (entry?.session_class === 'machine_signal') return { reason: 'machine session', project };
  if (entry?.session_kind && entry.session_kind !== 'main')
    return { reason: entry.session_kind, project };
  const flags = new Set([...(entry?.pii_flags ?? []), ...detectPiiFlags(events)]);
  if ([...flags].some((f) => !ignoreFlags.includes(f))) return { reason: 'pii flags', project };
  return { reason: null, project };
}

/** Today's cap, read from the run log (spec section 14). */
export function budgetFrom(runs: WatcherRun[]) {
  const calls = new Map<string, number>();
  const cost = new Map<string, number>();
  for (const r of runs) {
    if (r.tokens_out > 0 || r.status === 'timeout' || r.status === 'error') {
      calls.set(r.watcher, (calls.get(r.watcher) ?? 0) + 1);
      cost.set(r.watcher, (cost.get(r.watcher) ?? 0) + r.cost_usd);
    }
  }
  return (w: WatcherSettings) =>
    (calls.get(w.id) ?? 0) < w.limits.max_per_day &&
    (cost.get(w.id) ?? 0) < w.limits.daily_cost_cap_usd;
}

export async function record(w: WatcherSettings, result: EvalResult): Promise<void> {
  const { run, findings, promise } = result;
  if (w.mode === 'live') {
    const stored = await readFindings();
    const known = new Set(stored.map((f) => f.id));
    const seen = new Set(stored.flatMap(dedupeKeys));
    // The same flag again (same text, same session or a long relayed note) is not a new finding.
    const fresh = findings.filter(
      (f) => known.has(f.id) || !dedupeKeys(f).some((k) => seen.has(k))
    );
    if (promise && (fresh.length || !findings.length)) await addPromise(promise);
    for (const f of findings.filter((x) => !fresh.includes(x))) {
      run.sink = 'findings';
      run.sink_ref = f.id;
      run.sink_status = 'duplicate';
    }
    for (const f of fresh) {
      await saveFinding(f);
      run.sink = 'findings';
      run.sink_ref = f.id;
      run.sink_status = 'ok';
      if (!known.has(f.id)) {
        const pushed = await push(w, f, { lineChars: result.lineChars, promise }, pushDeps);
        if (pushed === 'ok') await saveFinding({ ...f, pushed: true });
        if (pushed) Object.assign(run, { sink: w.push.target, sink_status: pushed });
      }
    }
  }
  await saveRun(run);
}

async function handle(event: AngelEyeEvent): Promise<void> {
  const { file } = await loadConfig();
  if (!machineOn(file)) return;
  // frustration-go also checks each stop, for a go acted on
  const nonGoCheck = (w: WatcherSettings) => w.id === 'frustration-go' && event.event === 'stop';
  const reading = file.watchers.filter(
    (w) =>
      w.enabled &&
      w.mode !== 'off' &&
      w.when.kind === 'live' &&
      (w.reads.event === event.event || nonGoCheck(w))
  );
  // Before the load: loading and masking a long session blocks the server
  if (!reading.length) return;
  // Earlier events may be from before masking, and findings and model calls quote them
  const all = maskOrBlank(await getSessionEvents(event.session_id));
  const runs = await readRuns(localDay(event.ts));
  const budget = budgetFrom(runs);

  for (const w of reading) {
    const skip = await excluded(event.session_id, all, w, file.ignore_pii_flags);
    if (skip.reason) {
      await saveRun(baseRun(w, event, { status: 'skipped_excluded', error: skip.reason }));
      continue;
    }
    if (nonGoCheck(w)) {
      const f = actedOnNonGo(w, event, runs, all, skip.project);
      if (f && w.mode === 'live') await saveFinding(f);
      continue;
    }
    const result = await evaluate(w, event, { events: all, project: skip.project, ask, budget });
    if (result) await record(w, result);
  }
}
