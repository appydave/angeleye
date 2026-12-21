import { useCallback, useEffect, useState } from 'react';
import type { Finding, WatcherMark, WatcherStatus, WatchersOverview } from '@appystack/shared';
import ArtifactLinks from '../components/ArtifactLinks.js';
import { WATCHER_ARTIFACTS } from '../config/artifacts.js';

const REFRESH_MS = 30_000;
const MARKS: { value: WatcherMark; label: string; on: string }[] = [
  { value: 'right', label: 'Right', on: 'bg-green-700 text-white border-green-700' },
  { value: 'wrong', label: 'Wrong', on: 'bg-destructive text-white border-destructive' },
  { value: 'dont_care', label: 'Don’t care', on: 'bg-foreground text-white border-foreground' },
];

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const json = await res.json();
  if (json.status !== 'ok') throw new Error(json.error || 'request failed');
  return json.data as T;
}

export const percent = (v: number | null) => (v === null ? '–' : `${Math.round(v * 100)}%`);

const sameDay = (iso: string) => new Date(iso).toDateString() === new Date().toDateString();

function WatcherCard({
  watcher,
  selected,
  onSelect,
}: {
  watcher: WatcherStatus;
  selected: boolean;
  onSelect: () => void;
}) {
  const m = watcher.metrics;
  const on = watcher.enabled && watcher.mode !== 'off';
  const numbers: [string, string][] = [
    ['today', String(m.findings_today)],
    ['per day', String(m.per_day)],
    ['right', String(m.right)],
    ['wrong', String(m.wrong)],
    ['don’t care', String(m.dont_care)],
    ['precision', percent(m.precision)],
    ['noise', percent(m.noise)],
  ];
  return (
    <button
      type="button"
      aria-pressed={selected}
      data-testid={`watcher-${watcher.id}`}
      onClick={onSelect}
      className={`text-left rounded border p-3 bg-card ${selected ? 'border-primary ring-2 ring-primary/40' : 'border-border hover:border-border-raised'}`}
    >
      <div className="flex items-center gap-2">
        <span className={`h-2 w-2 rounded-full ${on ? 'bg-green-600' : 'bg-muted-foreground'}`} />
        <span className="text-sm font-semibold text-foreground">{watcher.title}</span>
      </div>
      <div className="mt-1 text-[11px] text-muted-foreground">
        {on ? 'on' : 'off'} · {watcher.mode.replace('_', ' ')} · push{' '}
        {watcher.push_enabled ? `on → ${watcher.push_target}` : 'off'} ·{' '}
        {watcher.model === 'none' ? 'free rule' : `${m.calls_today} Haiku calls today`}
        {m.errors_today > 0 && <span className="text-destructive"> · {m.errors_today} errors</span>}
      </div>
      <dl className="mt-2 grid grid-cols-4 gap-x-2 gap-y-1">
        {numbers.map(([label, value]) => (
          <div key={label}>
            <dt className="text-[10px] uppercase text-muted-foreground">{label}</dt>
            <dd className="font-mono text-sm text-foreground">{value}</dd>
          </div>
        ))}
      </dl>
    </button>
  );
}

export default function WatchersView() {
  const [overview, setOverview] = useState<WatchersOverview | null>(null);
  const [findings, setFindings] = useState<Finding[]>([]);
  const [filter, setFilter] = useState<string | null>(null);
  const [range, setRange] = useState<'today' | 'week'>('today');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const since = new Date(Date.now() - 7 * 86_400_000).toISOString();
      const [o, f] = await Promise.all([
        api<WatchersOverview>('/api/watchers'),
        api<{ findings: Finding[] }>(`/api/watchers/findings?limit=500&since=${since}`),
      ]);
      setOverview(o);
      setFindings(f.findings);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error');
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  /** Saves on click. Clicking the current mark again clears it. */
  async function mark(finding: Finding, value: WatcherMark) {
    const next = finding.mark === value ? null : value;
    setFindings((all) => all.map((f) => (f.id === finding.id ? { ...f, mark: next } : f)));
    try {
      await api('/api/watchers/marks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: finding.id, mark: next }),
      });
      await load();
    } catch (err) {
      setFindings((all) => all.map((f) => (f.id === finding.id ? finding : f)));
      setError(`Mark not saved: ${err instanceof Error ? err.message : 'error'}`);
    }
  }

  const shown = findings.filter(
    (f) => (!filter || f.watcher === filter) && (range === 'week' || sameDay(f.ts))
  );
  const title = (id: string) => overview?.watchers.find((w) => w.id === id)?.title ?? id;

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="border-b border-border bg-surface px-4 py-2 flex items-center gap-4 shrink-0">
        <h1 className="font-bebas text-3xl tracking-wider text-primary">WATCHERS</h1>
        {overview && (
          <span className="text-xs text-muted-foreground">
            {overview.machine_id ?? 'unknown machine'}:{' '}
            {overview.machine_on ? 'watching' : 'switched off'}
          </span>
        )}
        <span className="ml-auto text-xs text-muted-foreground">
          Noise = share of your marks that were wrong or don’t care
        </span>
      </div>
      <div className="flex-1 overflow-auto p-4 space-y-4">
        {error && (
          <div
            role="alert"
            className="rounded border border-destructive px-3 py-2 text-sm text-destructive"
          >
            {error}
          </div>
        )}
        {overview?.config_errors.map((e) => (
          <div
            key={e}
            className="rounded border border-destructive px-3 py-2 text-sm text-destructive"
          >
            {e}
          </div>
        ))}
        {overview?.alerts && overview.alerts.length > 0 && (
          <section
            aria-label="Alerts"
            data-testid="watcher-alerts"
            className="rounded border border-destructive bg-card px-3 py-2"
          >
            <h2 className="font-bebas text-xl tracking-wider text-destructive">
              Alerts · {overview.alerts.length} frustration{' '}
              {overview.alerts.length === 1 ? 'finding' : 'findings'} scoring 4 or more
            </h2>
            <ul className="mt-1 space-y-1">
              {overview.alerts.slice(0, 5).map((a) => (
                <li key={a.id} className="text-sm text-foreground break-words">
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {new Date(a.ts).toLocaleString('en-GB', {
                      day: '2-digit',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>{' '}
                  {a.summary} · {a.project}
                  {a.evidence ? ` · “${a.evidence}”` : ''}
                </li>
              ))}
            </ul>
          </section>
        )}
        <ArtifactLinks title="Spec and help" links={WATCHER_ARTIFACTS} />
        <div className="grid gap-3 grid-cols-1 lg:grid-cols-2 xl:grid-cols-3">
          {overview?.watchers.map((w) => (
            <WatcherCard
              key={w.id}
              watcher={w}
              selected={filter === w.id}
              onSelect={() => setFilter(filter === w.id ? null : w.id)}
            />
          ))}
        </div>
        <section aria-label="Findings">
          <div className="flex items-center gap-3">
            <h2 className="font-bebas text-xl tracking-wider text-foreground">
              Findings {filter ? `· ${title(filter)}` : ''}
            </h2>
            {(['today', 'week'] as const).map((r) => (
              <button
                key={r}
                type="button"
                aria-pressed={range === r}
                onClick={() => setRange(r)}
                className={`text-xs px-2 py-1 rounded border ${range === r ? 'bg-primary text-primary-foreground border-primary' : 'border-border text-muted-foreground'}`}
              >
                {r === 'today' ? 'Today' : 'Last 7 days'}
              </button>
            ))}
            <span className="text-xs text-muted-foreground">{shown.length}</span>
            {overview?.noise_folded && overview.noise_folded.raw > overview.noise_folded.shown && (
              <span className="text-[11px] text-muted-foreground">
                ({overview.noise_folded.duplicates} repeats and {overview.noise_folded.quoted_notes}{' '}
                quoted notes folded away)
              </span>
            )}
          </div>
          {shown.length === 0 && (
            <p className="mt-2 text-sm text-muted-foreground">Nothing found in this range.</p>
          )}
          <ul className="mt-2 space-y-1">
            {shown.map((f) => (
              <li
                key={f.id}
                className="flex items-start gap-3 rounded border border-border bg-card px-3 py-2"
              >
                <span className="font-mono text-[11px] text-muted-foreground w-24 shrink-0">
                  {new Date(f.ts).toLocaleString('en-GB', {
                    day: '2-digit',
                    month: 'short',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm text-foreground break-words">{f.summary}</span>
                  <span className="block text-xs text-muted-foreground break-words">
                    {title(f.watcher)} · {f.project} · {f.session_id.slice(0, 8)} · {f.decided_by}
                    {f.repeats && f.repeats > 1 ? ` · seen ${f.repeats}×` : ''}
                    {f.evidence ? ` · “${f.evidence}”` : ''}
                  </span>
                </span>
                <span className="flex gap-1 shrink-0">
                  {MARKS.map((m) => (
                    <button
                      key={m.value}
                      type="button"
                      aria-pressed={f.mark === m.value}
                      onClick={() => void mark(f, m.value)}
                      className={`text-xs px-2 py-1 rounded border ${f.mark === m.value ? m.on : 'border-border-raised text-muted-foreground hover:text-foreground'}`}
                    >
                      {m.label}
                    </button>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
