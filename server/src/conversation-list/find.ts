import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import { openReadOnly } from './list-db.js';

export type FindKindFilter = 'visible' | 'all';

export interface FindQuery {
  q: string;
  macs: string[];
  from?: string;
  to?: string;
  /** Show script and helper runs too. */
  showHidden: boolean;
  page: number;
  pageSize: number;
  /** Is the page open on this very Mac. Anything else gets no name that came from typed words. */
  fromThisMac: boolean;
}

export interface FindItem {
  mac: string;
  macLabel: string;
  sessionId: string;
  name: string | null;
  /** The name exists but came from typed words, and this page may not see it. */
  nameHeldBack: boolean;
  /** A name taken from typed words, shown small on this Mac. */
  nameFromTyping: boolean;
  project: string | null;
  firstDay: string;
  lastDay: string;
  daysActive: number;
  kind: string;
  places: { mac: string; macLabel: string; kind: string; path: string; gone: boolean }[];
}

export interface Freshness {
  mac: string;
  label: string;
  lastGood: string | null;
  lastTry: string | null;
  why: string | null;
  /** Never read through to its end. */
  never: boolean;
}

export interface FindResult {
  hasList: boolean;
  refreshedAt: string | null;
  freshness: Freshness[];
  total: number;
  /** Matches of script and helper runs that are not shown. */
  hidden: number;
  items: FindItem[];
  page: number;
  pageSize: number;
}

const HIDDEN_KINDS = ['script', 'agent'];
const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

export function findConversations(listPath: string, query: FindQuery): FindResult {
  const db = openReadOnly(listPath);
  if (!db) {
    return {
      hasList: false,
      refreshedAt: null,
      freshness: [],
      total: 0,
      hidden: 0,
      items: [],
      page: 1,
      pageSize: query.pageSize,
    };
  }
  try {
    return search(db, query);
  } finally {
    db.close();
  }
}

function search(db: DatabaseSync, query: FindQuery): FindResult {
  const macs = db
    .prepare('SELECT mac, label, last_good, last_try, why_failed FROM macs ORDER BY mac')
    .all() as {
    mac: string;
    label: string | null;
    last_good: string | null;
    last_try: string | null;
    why_failed: string | null;
  }[];
  const label = new Map(macs.map((m) => [m.mac, m.label ?? m.mac]));
  const refreshedAt =
    (
      db.prepare("SELECT value FROM meta WHERE key = 'refreshed_at'").get() as
        | { value: string }
        | undefined
    )?.value ?? null;

  const where: string[] = [];
  const args: SQLInputValue[] = [];
  const words = query.q.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 10);
  for (const word of words) {
    const like = `%${escapeLike(word)}%`;
    // A name taken from typed words is not matched at all for another Mac: a hit would tell what it says
    const nameClause = query.fromThisMac
      ? "lower(coalesce(name, '')) LIKE ? ESCAPE '\\'"
      : "(name_source IS NOT 'typed' AND lower(coalesce(name, '')) LIKE ? ESCAPE '\\')";
    where.push(
      `(${nameClause} OR lower(coalesce(project, '')) LIKE ? ESCAPE '\\' OR lower(session_id) LIKE ? ESCAPE '\\')`
    );
    args.push(like, like, like);
  }
  if (query.macs.length) {
    where.push(`mac IN (${query.macs.map(() => '?').join(',')})`);
    args.push(...query.macs);
  }
  if (query.from || query.to) {
    const range: string[] = [];
    const rangeArgs: SQLInputValue[] = [];
    if (query.from) {
      range.push('d.day >= ?');
      rangeArgs.push(query.from);
    }
    if (query.to) {
      range.push('d.day <= ?');
      rangeArgs.push(query.to);
    }
    where.push(
      `EXISTS (SELECT 1 FROM conversation_days d WHERE d.mac = conversations.mac AND d.session_id = conversations.session_id AND ${range.join(' AND ')})`
    );
    args.push(...rangeArgs);
  }
  const base = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const hiddenTest = `kind IN (${HIDDEN_KINDS.map(() => '?').join(',')})`;

  const matched = (
    db.prepare(`SELECT COUNT(*) AS n FROM conversations ${base}`).get(...args) as { n: number }
  ).n;
  const hiddenMatches = (
    db
      .prepare(
        `SELECT COUNT(*) AS n FROM conversations ${base ? `${base} AND` : 'WHERE'} ${hiddenTest}`
      )
      .get(...args, ...HIDDEN_KINDS) as { n: number }
  ).n;
  const total = query.showHidden ? matched : matched - hiddenMatches;
  const shown = query.showHidden ? '' : `${base ? `${base} AND` : 'WHERE'} NOT ${hiddenTest}`;
  const shownArgs = query.showHidden ? args : [...args, ...HIDDEN_KINDS];
  const page = Math.max(1, query.page);
  const rows = db
    .prepare(
      `SELECT * FROM conversations ${query.showHidden ? base : shown}
       ORDER BY last_active DESC, session_id LIMIT ? OFFSET ?`
    )
    .all(...shownArgs, query.pageSize, (page - 1) * query.pageSize) as Record<string, unknown>[];

  const items: FindItem[] = rows.map((r) => {
    const typed = r.name_source === 'typed';
    const held = typed && !query.fromThisMac && r.name !== null;
    const places = (
      JSON.parse(r.places as string) as { mac: string; kind: string; path: string; gone: boolean }[]
    ).map((p) => ({
      ...p,
      macLabel: label.get(p.mac) ?? p.mac,
    }));
    return {
      mac: r.mac as string,
      macLabel: label.get(r.mac as string) ?? (r.mac as string),
      sessionId: r.session_id as string,
      name: held ? null : (r.name as string | null),
      nameHeldBack: held,
      nameFromTyping: typed && !held,
      project: r.project as string | null,
      firstDay: r.first_day as string,
      lastDay: r.last_day as string,
      daysActive: r.days_active as number,
      kind: r.kind as string,
      places,
    };
  });

  return {
    hasList: true,
    refreshedAt,
    freshness: macs.map((m) => ({
      mac: m.mac,
      label: m.label ?? m.mac,
      lastGood: m.last_good,
      lastTry: m.last_try,
      why: m.why_failed,
      never: m.last_good === null,
    })),
    total,
    hidden: query.showHidden ? 0 : hiddenMatches,
    items,
    page,
    pageSize: query.pageSize,
  };
}
