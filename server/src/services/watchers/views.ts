/** Read models for the API: status with noise metrics, the count, the run summary. */
import type {
  Finding,
  FindingsCount,
  WatcherMetrics,
  WatcherRun,
  WatchersOverview,
} from '@appystack/shared';
import { loadConfig, machineId, machineOn } from './config.js';
import { viewFindings } from './dedupe.js';
import { localDay, readFindings, readRuns } from './store.js';

const DAY_MS = 86_400_000;

export function metrics(
  findings: Finding[],
  runsToday: WatcherRun[],
  now = new Date()
): WatcherMetrics {
  const today = localDay(now);
  const week = findings.filter((f) => now.getTime() - Date.parse(f.ts) < 7 * DAY_MS);
  const count = (m: string) => week.filter((f) => f.mark === m).length;
  const right = count('right');
  const wrong = count('wrong');
  const dontCare = count('dont_care');
  const marked = right + wrong + dontCare;
  const oldest = week.reduce((min, f) => Math.min(min, Date.parse(f.ts)), now.getTime());
  const days = Math.min(7, Math.max(1, Math.ceil((now.getTime() - oldest) / DAY_MS)));
  return {
    findings_today: week.filter((f) => localDay(f.ts) === today).length,
    findings_7d: week.length,
    per_day: Math.round((week.length / days) * 10) / 10,
    right,
    wrong,
    dont_care: dontCare,
    unmarked: week.length - marked,
    precision: right + wrong ? right / (right + wrong) : null,
    noise: marked ? (wrong + dontCare) / marked : null,
    calls_today: runsToday.filter((r) => r.tokens_out > 0).length,
    errors_today: runsToday.filter((r) => r.status === 'error' || r.status === 'timeout').length,
    cost_today_usd: runsToday.reduce((sum, r) => sum + r.cost_usd, 0),
  };
}

export async function overview(): Promise<WatchersOverview> {
  const { file, errors } = await loadConfig();
  const id = machineId();
  const { findings, stats } = await viewFindings(await readFindings());
  const runs = await readRuns(localDay());
  return {
    machine_id: id,
    machine_on: machineOn(file, id),
    config_errors: errors,
    watchers: file.watchers.map((w) => ({
      id: w.id,
      title: w.title,
      enabled: w.enabled,
      mode: w.mode,
      model: w.model,
      push_enabled: w.push.enabled,
      push_target: w.push.target,
      metrics: metrics(
        findings.filter((f) => f.watcher === w.id),
        runs.filter((r) => r.watcher === w.id)
      ),
    })),
    alerts: findings.filter((f) => f.alert && !f.mark),
    noise_folded: stats,
  };
}

/** "New" = unmarked and under 24 hours old. */
export function countNew(findings: Finding[], now = new Date()): FindingsCount {
  const fresh = findings.filter((f) => !f.mark && now.getTime() - Date.parse(f.ts) < DAY_MS);
  const by: Record<string, number> = {};
  for (const f of fresh) by[f.watcher] = (by[f.watcher] ?? 0) + 1;
  return {
    new: fresh.length,
    by_watcher: by,
    said_before: fresh.filter((f) => f.kind === 'said_before_still_not').length,
  };
}

export function runSummary(runs: WatcherRun[]) {
  const by: Record<
    string,
    {
      runs: number;
      calls: number;
      fired: number;
      gate_pass: number;
      gate_reject: number;
      errors: number;
      tokens: number;
      cost_usd: number;
    }
  > = {};
  for (const r of runs) {
    const s = (by[r.watcher] ??= {
      runs: 0,
      calls: 0,
      fired: 0,
      gate_pass: 0,
      gate_reject: 0,
      errors: 0,
      tokens: 0,
      cost_usd: 0,
    });
    s.runs++;
    if (r.tokens_out > 0) s.calls++;
    if (r.fired) s.fired++;
    if (r.gate === 'pass') s.gate_pass++;
    if (r.gate === 'reject') s.gate_reject++;
    if (r.status === 'error' || r.status === 'timeout') s.errors++;
    s.tokens += r.tokens_in + r.tokens_cached + r.tokens_out;
    s.cost_usd += r.cost_usd;
  }
  return by;
}
