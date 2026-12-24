/** Weekly scores per watcher and the review list (spec section 17). */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Finding, WatcherRun } from '@appystack/shared';
import { loadConfig, watchersDir } from './config.js';
import { viewFindings } from './dedupe.js';
import { closePromises, keptRate } from './promises-close.js';
import { localDay, readFindings, readMissed, readPromises, readRuns } from './store.js';
import { maskOrBlank } from '../mask.service.js';

const DAY_MS = 86_400_000;

export function isoWeek(date: Date): string {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  const yearStart = Date.UTC(d.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((d.getTime() - yearStart) / DAY_MS + 1) / 7);
  return `${d.getUTCFullYear()}-w${String(week).padStart(2, '0')}`;
}

/** At most `max` unmarked findings, newest first, taken a watcher at a time. */
export function reviewRows(findings: Finding[], max = 20): Finding[] {
  const queues = new Map<string, Finding[]>();
  for (const f of findings.filter((x) => !x.mark)) {
    queues.set(f.watcher, [...(queues.get(f.watcher) ?? []), f]);
  }
  const out: Finding[] = [];
  while (out.length < max && [...queues.values()].some((q) => q.length)) {
    for (const q of queues.values()) {
      const next = q.shift();
      if (next && out.length < max) out.push(next);
    }
  }
  return out;
}

export async function weekly(now = new Date()) {
  const since = now.getTime() - 7 * DAY_MS;
  const { file } = await loadConfig();
  const closed = await closePromises({ now });
  const all = (await viewFindings(await readFindings())).findings;
  const findings = all.filter((f) => Date.parse(f.ts) >= since);
  const missed = (await readMissed()).filter((m) => Date.parse(m.ts) >= since);
  const runs: WatcherRun[] = [];
  for (let i = 0; i < 8; i++) runs.push(...(await readRuns(localDay(now.getTime() - i * DAY_MS))));
  const recent = runs.filter((r) => Date.parse(r.ts) >= since);

  const watchers = file.watchers.map((w) => {
    const mine = findings.filter((f) => f.watcher === w.id);
    const count = (m: string) => mine.filter((f) => f.mark === m).length;
    const right = count('right');
    const wrong = count('wrong');
    const dontCare = count('dont_care');
    const r = recent.filter((x) => x.watcher === w.id);
    return {
      id: w.id,
      findings: mine.length,
      right,
      wrong,
      dont_care: dontCare,
      unmarked: mine.length - right - wrong - dontCare,
      missed: missed.filter((m) => m.watcher === w.id).length,
      score: right + wrong ? right / (right + wrong) : null,
      noise: right + wrong + dontCare ? (wrong + dontCare) / (right + wrong + dontCare) : null,
      calls: r.filter((x) => x.tokens_out > 0).length,
      free_decided: r.filter((x) => x.decided_by === 'free').length,
      tokens: r.reduce((n, x) => n + x.tokens_in + x.tokens_cached + x.tokens_out, 0),
      cost_usd: r.reduce((n, x) => n + x.cost_usd, 0),
    };
  });

  const group = (rows: Finding[]) => {
    const by = new Map<string, Finding[]>();
    for (const f of rows) {
      const key = `${f.watcher}:${f.kind ?? f.project}`;
      by.set(key, [...(by.get(key) ?? []), f]);
    }
    return by;
  };
  const report = {
    week: isoWeek(now),
    watchers,
    dont_care_clusters: [...group(findings.filter((f) => f.mark === 'dont_care'))]
      .filter(([, v]) => v.length >= 3)
      .map(([key, v]) => ({ key, count: v.length })),
    promote_to_free_rule: [...group(all.filter((f) => f.mark))]
      .filter(
        ([, v]) =>
          v.filter((f) => f.mark === 'right').length >= 10 && !v.some((f) => f.mark === 'wrong')
      )
      .map(([key]) => key),
    propose_switch_off: watchers
      .filter((w) => w.score !== null && w.score < 0.5 && w.right + w.wrong >= 6)
      .map((w) => w.id),
    fixtures_added: all.filter((f) => f.mark).length,
    promises: { ...keptRate(await readPromises()), closed_this_run: closed },
  };
  const review = reviewRows(findings);
  const notFlagged = recent.filter((r) => r.status === 'ok' && !r.fired && r.answer).slice(-5);

  const dir = watchersDir();
  await mkdir(dir, { recursive: true });
  const reportPath = join(dir, `weekly-${report.week}.json`);
  const reviewPath = join(dir, `review-${report.week}.md`);
  await writeFile(reportPath, JSON.stringify(maskOrBlank(report), null, 2), 'utf-8');
  // Findings stored before masking may still quote a value
  await writeFile(
    reviewPath,
    maskOrBlank(
      [
        `# Watchers review, ${report.week}`,
        '',
        'Mark each in AngelEye (Watchers view): right, wrong or don’t care.',
        '',
        ...review.map(
          (f, i) => `${i + 1}. [${f.watcher}] ${f.summary} (${f.project}) id \`${f.id}\``
        ),
        '',
        '## Did we miss these? (not flagged)',
        '',
        ...notFlagged.map(
          (r) => `- [${r.watcher}] session ${r.session_id.slice(0, 8)} event ${r.event_id}`
        ),
      ].join('\n') + '\n'
    ),
    'utf-8'
  );
  // Marked rows are the test fixtures for the next prompt or rule change (no session text).
  await writeFile(
    join(dir, 'marked-fixtures.jsonl'),
    all
      .filter((f) => f.mark)
      .map((f) => JSON.stringify({ id: f.id, watcher: f.watcher, mark: f.mark, answer: f.answer }))
      .join('\n') + '\n',
    'utf-8'
  );
  return { report, review, reportPath, reviewPath };
}
