import { useEffect, useState } from 'react';

interface Job {
  session: string;
  started: string;
  sender: string | null;
  prompt: string;
  model: string;
  turns: number;
  input: number;
  output: number;
  cacheWrite: number;
  cacheRead: number;
  usd: number;
  aud: number;
}

interface JobsData {
  date: string;
  count: number;
  totalUsd: number;
  totalAud: number;
  jobs: Job[];
}

export function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

export function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

export default function JobsView() {
  const [date, setDate] = useState(todayUtc());
  const [data, setData] = useState<JobsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetch(`/api/jobs?date=${encodeURIComponent(date)}`)
      .then((r) => r.json())
      .then((json) => {
        if (cancelled) return;
        if (json.status !== 'ok') throw new Error(json.error || 'request failed');
        setData(json.data as JobsData);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Unknown error');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [date]);

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="border-b border-border bg-surface px-4 py-2 flex items-center gap-4 shrink-0">
        <h1 className="font-bebas text-3xl tracking-wider text-primary">JOBS</h1>
        <input
          type="date"
          aria-label="Date"
          value={date}
          onChange={(e) => e.target.value && setDate(e.target.value)}
          className="text-xs px-2 py-1 border border-border rounded bg-card text-heading"
        />
        <div className="ml-auto text-xs text-muted-foreground">
          {loading
            ? 'Loading…'
            : data
              ? `${data.count} jobs · A$${data.totalAud.toFixed(2)} (US$${data.totalUsd.toFixed(2)})`
              : ''}
        </div>
      </div>
      <div className="flex-1 overflow-auto p-4">
        {error && (
          <div className="rounded border border-red-500/40 bg-red-500/5 px-3 py-2 text-sm text-red-300">
            {error}
          </div>
        )}
        {data && data.jobs.length === 0 && !error && (
          <div className="text-sm text-muted-foreground">No jobs for {data.date}.</div>
        )}
        {data && data.jobs.length > 0 && (
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-muted-foreground uppercase tracking-wide">
                <th className="py-1 pr-3">Started</th>
                <th className="pr-3">Session</th>
                <th className="pr-3">Sender</th>
                <th className="pr-3">Prompt</th>
                <th className="pr-3">Model</th>
                <th className="pr-3 text-right">Tokens</th>
                <th className="text-right">AUD</th>
              </tr>
            </thead>
            <tbody>
              {data.jobs.map((j) => (
                <tr key={`${j.session}-${j.started}`} className="border-t border-border align-top">
                  <td className="py-1 pr-3 font-mono whitespace-nowrap">
                    {j.started.slice(11, 19)}
                  </td>
                  <td className="pr-3 font-mono">{j.session.slice(0, 8)}</td>
                  <td className="pr-3">{j.sender ?? '—'}</td>
                  <td className="pr-3">{j.prompt}</td>
                  <td className="pr-3 whitespace-nowrap">{j.model.replace('claude-', '')}</td>
                  <td
                    className="pr-3 text-right font-mono whitespace-nowrap"
                    title={`in ${j.input} · out ${j.output} · cache write ${j.cacheWrite} · cache read ${j.cacheRead} · ${j.turns} turns`}
                  >
                    {formatTokens(j.input + j.output + j.cacheWrite + j.cacheRead)}
                  </td>
                  <td className="text-right font-mono">{j.aud.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
