import { useEffect, useState } from 'react';

interface Place {
  mac: string;
  macLabel: string;
  kind: string;
  path: string;
  gone: boolean;
}

interface Item {
  mac: string;
  macLabel: string;
  sessionId: string;
  name: string | null;
  nameHeldBack: boolean;
  nameFromTyping: boolean;
  project: string | null;
  firstDay: string;
  lastDay: string;
  daysActive: number;
  kind: string;
  places: Place[];
}

interface Freshness {
  mac: string;
  label: string;
  lastGood: string | null;
  lastTry: string | null;
  why: string | null;
  never: boolean;
}

export interface FindData {
  hasList: boolean;
  /** The page is not open on the Mac that keeps the list, or that can't be proved. */
  typedNamesHeldBack: boolean;
  command: string;
  freshness: Freshness[];
  total: number;
  hidden: number;
  items: Item[];
  page: number;
  pageSize: number;
}

const PAGE_SIZE = 25;
const THAI_OFFSET_MS = 7 * 3600 * 1000;
const PLACE_NAMES: Record<string, string> = {
  claude: "Claude's own folder",
  store: 'Daily copy',
  angeleye: "AngelEye's copy",
};

/** First and last day of a month in Thai time; offset 0 is this month, -1 is last month. */
export function monthRange(now: Date, offset: number): { from: string; to: string } {
  const thai = new Date(now.getTime() + THAI_OFFSET_MS);
  const first = new Date(Date.UTC(thai.getUTCFullYear(), thai.getUTCMonth() + offset, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0));
  return { from: first.toISOString().slice(0, 10), to: last.toISOString().slice(0, 10) };
}

const SHORT = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const dayText = (day: string) => SHORT.format(new Date(`${day}T00:00:00Z`));

export function dayRange(first: string, last: string, days: number): string {
  const span = first === last ? dayText(first) : `${dayText(first)} → ${dayText(last)}`;
  return `${span} · ${days} ${days === 1 ? 'day' : 'days'} active`;
}

const stamp = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));

/** One line on how fresh each Mac is, and in plain words any that could not be reached or has never been read. */
export function freshnessLine(list: Freshness[]): { text: string; problem: boolean }[] {
  return list.map((m) => {
    if (m.never) {
      return {
        text: m.why ? `${m.label}: never read (${m.why})` : `${m.label}: never read`,
        problem: true,
      };
    }
    if (m.why) {
      return {
        text: `${m.label}: read ${stamp(m.lastGood!)}, but the last try failed (${m.why})`,
        problem: true,
      };
    }
    return { text: `${m.label}: read ${stamp(m.lastGood!)}`, problem: false };
  });
}

/** The browser's clipboard works only on localhost or https; elsewhere the old way still does. */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const box = document.createElement('textarea');
    box.value = text;
    box.style.position = 'fixed';
    box.style.opacity = '0';
    document.body.appendChild(box);
    box.focus();
    box.select();
    try {
      return document.execCommand('copy');
    } catch {
      return false;
    } finally {
      box.remove();
    }
  }
}

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="text-xs px-2 py-0.5 border border-border rounded bg-card hover:bg-surface-hover"
      onClick={() => {
        void copyText(text).then((ok) => {
          if (!ok) return;
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        });
      }}
    >
      {done ? 'Copied' : 'Copy'}
    </button>
  );
}

function ResultRow({ item }: { item: Item }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="border border-border rounded bg-card">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="w-full text-left px-3 py-2 flex flex-col gap-0.5"
      >
        <span className="flex flex-wrap items-baseline gap-2">
          {item.nameHeldBack ? (
            <span className="text-sm italic text-muted-foreground">name held back</span>
          ) : (
            <span className="text-sm text-foreground break-words">
              {item.name ?? <span className="italic text-muted-foreground">no name</span>}
            </span>
          )}
          {item.nameFromTyping && (
            <span className="text-[10px] uppercase tracking-wide text-muted-foreground border border-border rounded px-1">
              from typing
            </span>
          )}
          {item.kind !== 'typed' && item.kind !== 'unknown' && (
            <span className="text-[10px] uppercase tracking-wide text-muted-foreground border border-border rounded px-1">
              {item.kind === 'agent' ? 'agent seat' : 'script'}
            </span>
          )}
        </span>
        <span className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
          <span className="font-semibold text-primary">{item.macLabel}</span>
          {item.project && <span>{item.project}</span>}
          <span>{dayRange(item.firstDay, item.lastDay, item.daysActive)}</span>
        </span>
      </button>
      {open && (
        <div className="border-t border-border px-3 py-2 text-xs flex flex-col gap-2">
          <div className="text-muted-foreground">
            Session <span className="font-mono">{item.sessionId}</span>
          </div>
          {item.places.map((p) => {
            const where = `${p.macLabel}: ${p.path}`;
            return (
              <div key={`${p.mac}${p.path}`} className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{PLACE_NAMES[p.kind] ?? p.kind}</span>
                {p.gone && <span className="text-destructive">gone from there</span>}
                <span className="font-mono break-all">{where}</span>
                <CopyButton text={where} />
              </div>
            );
          })}
        </div>
      )}
    </li>
  );
}

export default function FindView() {
  const [q, setQ] = useState('');
  const [typed, setTyped] = useState('');
  const [macs, setMacs] = useState<string[]>([]);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [hidden, setHidden] = useState(false);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<FindData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setQ(typed);
      setPage(1);
    }, 250);
    return () => clearTimeout(t);
  }, [typed]);

  useEffect(() => {
    const ctl = new AbortController();
    const params = new URLSearchParams({ q, page: String(page), size: String(PAGE_SIZE) });
    if (macs.length) params.set('macs', macs.join(','));
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    if (hidden) params.set('hidden', '1');
    fetch(`/api/conversation-list/find?${params}`, { signal: ctl.signal })
      .then((r) => r.json())
      .then((json) => {
        if (json.status !== 'ok') throw new Error(json.error || 'request failed');
        setData(json.data as FindData);
        setError(null);
      })
      .catch((err) => {
        if (!ctl.signal.aborted) setError(err instanceof Error ? err.message : 'Unknown error');
      });
    return () => ctl.abort();
  }, [q, macs, from, to, hidden, page]);

  const reset =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      setPage(1);
    };
  const toggleMac = (mac: string) =>
    reset(setMacs)(macs.includes(mac) ? macs.filter((m) => m !== mac) : [...macs, mac]);
  const setMonth = (offset: number) => {
    const r = monthRange(new Date(), offset);
    setFrom(r.from);
    setTo(r.to);
    setPage(1);
  };

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const lines = data ? freshnessLine(data.freshness) : [];
  const unreadAsked = data
    ? data.freshness.filter((m) => m.never && (macs.length === 0 || macs.includes(m.mac)))
    : [];

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="border-b border-border bg-surface px-4 py-2 shrink-0">
        <h1 className="font-bebas text-2xl sm:text-3xl tracking-wider text-primary">
          FIND A CONVERSATION
        </h1>
      </div>
      <div className="flex-1 overflow-auto p-4 flex flex-col gap-3 max-w-4xl w-full mx-auto">
        {error && (
          <div
            role="alert"
            className="rounded border border-red-500/40 bg-red-500/5 px-3 py-2 text-sm text-destructive"
          >
            {error}
          </div>
        )}
        {data && !data.hasList && (
          <div className="rounded border border-border bg-card px-3 py-3 text-sm">
            There is no list yet. On the Mac that keeps it, run{' '}
            <code className="font-mono bg-surface px-1 rounded">{data.command}</code>.
          </div>
        )}
        {data?.hasList && (
          <>
            <p className="text-xs text-muted-foreground" data-testid="freshness">
              {lines.map((l, i) => (
                <span key={l.text} className={l.problem ? 'text-destructive font-semibold' : ''}>
                  {i > 0 && ' · '}
                  {l.text}
                </span>
              ))}
            </p>
            {data.typedNamesHeldBack && (
              <p className="text-xs text-muted-foreground" data-testid="held-back">
                Names taken from your typing are not shown or searched here. For those, open
                http://localhost:5050 on the Mac that keeps the list.
              </p>
            )}
            <input
              type="search"
              autoFocus
              aria-label="Search"
              placeholder="What do you remember? Name, project or session id"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              className="w-full text-base px-3 py-2 border border-border rounded bg-card text-foreground"
            />
            <div className="flex flex-wrap items-center gap-2">
              {data.freshness.map((m) => (
                <button
                  key={m.mac}
                  type="button"
                  aria-pressed={macs.includes(m.mac)}
                  onClick={() => toggleMac(m.mac)}
                  className={`text-sm px-3 py-1 border rounded ${
                    macs.includes(m.mac)
                      ? 'bg-primary text-primary-foreground border-primary'
                      : 'bg-card border-border hover:bg-surface-hover'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <label className="flex items-center gap-1 min-w-0">
                From
                <input
                  type="date"
                  aria-label="From"
                  value={from}
                  onChange={(e) => reset(setFrom)(e.target.value)}
                  className="px-2 py-1 border border-border rounded bg-card min-w-0"
                />
              </label>
              <label className="flex items-center gap-1 min-w-0">
                To
                <input
                  type="date"
                  aria-label="To"
                  value={to}
                  onChange={(e) => reset(setTo)(e.target.value)}
                  className="px-2 py-1 border border-border rounded bg-card min-w-0"
                />
              </label>
              <button
                type="button"
                className="px-2 py-1 border border-border rounded bg-card hover:bg-surface-hover"
                onClick={() => setMonth(-1)}
              >
                Last month
              </button>
              <button
                type="button"
                className="px-2 py-1 border border-border rounded bg-card hover:bg-surface-hover"
                onClick={() => setMonth(0)}
              >
                This month
              </button>
              {(from || to) && (
                <button
                  type="button"
                  className="px-2 py-1 text-muted-foreground underline"
                  onClick={() => {
                    setFrom('');
                    setTo('');
                    setPage(1);
                  }}
                >
                  Any date
                </button>
              )}
            </div>

            <div className="text-sm" data-testid="count">
              {data.total === 0 ? (
                <span>
                  Nothing found
                  {unreadAsked.length > 0
                    ? `, but ${unreadAsked.map((m) => m.label).join(' and ')} has never been read, so it may be there`
                    : ''}
                  .
                </span>
              ) : (
                <span>
                  {data.total.toLocaleString()}{' '}
                  {data.total === 1 ? 'conversation' : 'conversations'}
                </span>
              )}
              {!hidden && data.hidden > 0 && (
                <>
                  {' '}
                  <span className="text-muted-foreground">
                    · {data.hidden.toLocaleString()} script and helper{' '}
                    {data.hidden === 1 ? 'run' : 'runs'} also match, not shown.
                  </span>{' '}
                  <button
                    type="button"
                    className="underline text-primary"
                    onClick={() => reset(setHidden)(true)}
                  >
                    Show them
                  </button>
                </>
              )}
              {hidden && (
                <>
                  {' '}
                  <button
                    type="button"
                    className="underline text-primary"
                    onClick={() => reset(setHidden)(false)}
                  >
                    Hide script and helper runs
                  </button>
                </>
              )}
            </div>

            <ul className="flex flex-col gap-2">
              {data.items.map((item) => (
                <ResultRow key={`${item.mac}${item.sessionId}`} item={item} />
              ))}
            </ul>

            {pages > 1 && (
              <div className="flex items-center gap-3 text-sm">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage(page - 1)}
                  className="px-3 py-1 border border-border rounded bg-card disabled:opacity-40"
                >
                  Newer
                </button>
                <span>
                  Page {page} of {pages}
                </span>
                <button
                  type="button"
                  disabled={page >= pages}
                  onClick={() => setPage(page + 1)}
                  className="px-3 py-1 border border-border rounded bg-card disabled:opacity-40"
                >
                  Older
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
