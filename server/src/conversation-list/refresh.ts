import { rmSync, statSync } from 'node:fs';
import {
  aggregate,
  distil,
  FACTS_VERSION,
  type FileRow,
  type Facts,
  type RawFacts,
} from './aggregate.js';
import { rootsFor, type ListConfig, type Root } from './config.js';
import { createListFile, openForRefresh, swapIn } from './list-db.js';
import type { KnownFile, ReadMac, ReaderRecord } from './transport.js';

export interface PlaceCounts {
  files: number;
  parsed: number;
  /** Skipped because the file is as it was last run. */
  unchanged: number;
  /** Not conversation lines (saved tool results and the like): counted, not read. */
  other: number;
  gone: number;
  conversations: number;
}

export interface MacReport {
  mac: string;
  ok: boolean;
  /** Why it was not fully read; the Mac's old rows were kept. */
  why: string | null;
  places: Record<string, PlaceCounts>;
  unreadable: { place: string; rel: string; err: string }[];
  badLines: number;
  /** Long message lines whose time could not be found. */
  longLinesNoTime: number;
}

export interface RefreshReport {
  macs: MacReport[];
  conversations: number;
  withoutUsableLine: number;
  orphanFiles: number;
  /** Anything that needs saying: a Mac not reached, a place with none where some belong. */
  errors: string[];
}

export interface RefreshOptions {
  config: ListConfig;
  listPath: string;
  readMac: ReadMac;
  /** Read every file again, not only the ones that changed. */
  full?: boolean;
  now?: () => Date;
  /** For tests: runs just before the new file takes the old one's place. */
  beforeSwap?: () => void;
}

interface OldFile extends FileRow {
  mtimeMs: number;
  seen: string;
}

const key = (host: string, place: string, rel: string) => `${host}|${place}|${rel}`;

function loadOld(listPath: string) {
  const files = new Map<string, OldFile>();
  const macs = new Map<
    string,
    { last_good: string | null; last_try: string | null; why_failed: string | null }
  >();
  const db = openForRefresh(listPath);
  if (!db) return { files, macs };
  try {
    for (const r of db.prepare('SELECT * FROM files').all() as Record<string, unknown>[]) {
      files.set(key(r.host as string, r.place as string, r.rel as string), {
        host: r.host as string,
        place: r.place as string,
        rel: r.rel as string,
        size: r.size as number,
        mtimeMs: r.mtime_ms as number,
        gone: r.gone === 1,
        seen: r.seen as string,
        facts: r.facts ? (JSON.parse(r.facts as string) as Facts) : null,
      });
    }
    for (const r of db.prepare('SELECT * FROM macs').all() as Record<string, string | null>[]) {
      macs.set(r.mac as string, {
        last_good: r.last_good!,
        last_try: r.last_try!,
        why_failed: r.why_failed!,
      });
    }
  } finally {
    db.close();
  }
  return { files, macs };
}

interface Scan {
  roots: Map<string, { ok: boolean; files: number; err?: string }>;
  files: ReaderRecord[];
  errs: { place: string; rel: string; err: string }[];
  done: boolean;
}

export async function refresh(options: RefreshOptions): Promise<RefreshReport> {
  const { config, listPath } = options;
  const now = (options.now ?? (() => new Date()))().toISOString();
  const old = loadOld(listPath);
  const hostIds = Object.keys(config.macs);
  const rootsOf = new Map(hostIds.map((h) => [h, rootsFor(h, config)]));

  // 1. Read every Mac at the same time. One that cannot be read says so and does not stop the others.
  const scans = await Promise.all(
    hostIds.map(async (host) => {
      const scan: Scan = { roots: new Map(), files: [], errs: [], done: false };
      const known: KnownFile[] = [];
      for (const f of old.files.values()) {
        const current = f.facts === null ? !f.rel.endsWith('.jsonl') : f.facts.v === FACTS_VERSION;
        if (f.host === host && !f.gone && current)
          known.push({ place: f.place, rel: f.rel, size: f.size, mtimeMs: f.mtimeMs });
      }
      try {
        await options.readMac(
          host,
          { roots: rootsOf.get(host)!, known, full: !!options.full, concurrency: 4 },
          (r) => {
            if (r.t === 'root')
              scan.roots.set(r.id as string, {
                ok: !!r.ok,
                files: Number(r.files),
                err: r.err as string | undefined,
              });
            else if (r.t === 'f') scan.files.push(r);
            else if (r.t === 'err')
              scan.errs.push({ place: String(r.r), rel: String(r.p), err: String(r.err) });
            else if (r.t === 'done') scan.done = true;
          }
        );
        if (!scan.done) throw new Error('the reader stopped before it finished');
        return { host, scan, failure: null as string | null };
      } catch (err) {
        return { host, scan, failure: err instanceof Error ? err.message : String(err) };
      }
    })
  );

  // 2. Merge. A Mac not read through keeps all its old rows; a place not read keeps its old rows.
  const merged = new Map<string, OldFile>(old.files);
  const reports: MacReport[] = [];
  const errors: string[] = [];
  const macState = new Map<
    string,
    { last_good: string | null; last_try: string; why_failed: string | null }
  >();

  for (const { host, scan, failure } of scans) {
    const report: MacReport = {
      mac: host,
      ok: failure === null,
      why: failure,
      places: {},
      unreadable: [],
      badLines: 0,
      longLinesNoTime: 0,
    };
    reports.push(report);
    const prev = old.macs.get(host);
    if (failure !== null) {
      errors.push(`${host}: not read (${failure}); its old rows are kept`);
      macState.set(host, {
        last_good: prev?.last_good ?? null,
        last_try: now,
        why_failed: failure,
      });
      continue;
    }
    const problems: string[] = [];
    for (const root of rootsOf.get(host)!) {
      const status = scan.roots.get(root.id);
      const counts: PlaceCounts = {
        files: 0,
        parsed: 0,
        unchanged: 0,
        other: 0,
        gone: 0,
        conversations: 0,
      };
      report.places[root.id] = counts;
      if (!status?.ok) {
        problems.push(`${root.id}: cannot be read (${status?.err ?? 'no answer'})`);
        continue;
      }
      if (status.files === 0 && root.expect) {
        problems.push(
          `${root.id}: 0 files where conversations belong, so nothing was changed for it`
        );
        continue;
      }
      const seen = new Set<string>();
      for (const rec of scan.files.filter((r) => r.r === root.id)) {
        const k = key(host, root.id, rec.p as string);
        seen.add(k);
        counts.files++;
        const before = merged.get(k);
        const facts = rec.f ? distil(rec.f as RawFacts) : rec.same ? (before?.facts ?? null) : null;
        if (rec.f) {
          counts.parsed++;
          report.badLines += facts!.bad;
          report.longLinesNoTime += facts!.bigNoTime;
        } else if (rec.same) counts.unchanged++;
        else counts.other++;
        merged.set(k, {
          host,
          place: root.id,
          rel: rec.p as string,
          size: rec.s as number,
          mtimeMs: rec.m as number,
          gone: false,
          seen: now,
          facts,
        });
      }
      // Not read is not gone: a file, or a whole folder, the reader could not open keeps its old state
      const blocked = scan.errs.filter((e) => e.place === root.id).map((e) => e.rel);
      const notRead = (rel: string) =>
        blocked.some((p) => p === '.' || rel === p || rel.startsWith(`${p}/`));
      // A file that has gone stays in the list, marked gone
      for (const [k, f] of merged) {
        if (f.host === host && f.place === root.id && !seen.has(k) && !f.gone && !notRead(f.rel)) {
          merged.set(k, { ...f, gone: true });
        }
      }
      counts.gone = [...merged.values()].filter(
        (f) => f.host === host && f.place === root.id && f.gone
      ).length;
    }
    report.unreadable = scan.errs;
    if (scan.errs.length) errors.push(`${host}: ${scan.errs.length} files could not be read`);
    if (problems.length) {
      report.ok = false;
      report.why = problems.join('; ');
      errors.push(`${host}: ${report.why}`);
      macState.set(host, {
        last_good: prev?.last_good ?? null,
        last_try: now,
        why_failed: report.why,
      });
    } else {
      macState.set(host, { last_good: now, last_try: now, why_failed: null });
    }
  }

  // 3. Rows from files
  const rootMap = new Map<string, Root>();
  for (const [host, list] of rootsOf) for (const r of list) rootMap.set(`${host}|${r.id}`, r);
  const result = aggregate([...merged.values()], rootMap);
  for (const c of result.conversations) {
    for (const p of c.places) {
      const counts = reports.find((m) => m.mac === p.mac)?.places[p.place];
      if (counts) counts.conversations++;
    }
  }

  // 4. A new file beside the old one, swapped in at the end
  const newPath = `${listPath}.new`;
  const db = createListFile(newPath);
  try {
    db.exec('BEGIN');
    const putMeta = db.prepare('INSERT INTO meta (key, value) VALUES (?, ?)');
    putMeta.run('refreshed_at', now);
    putMeta.run('conversations', String(result.conversations.length));
    putMeta.run('without_usable_line', String(result.withoutUsableLine));

    const newest = new Map<string, string>();
    for (const c of result.conversations)
      if (c.lastActive > (newest.get(c.mac) ?? '')) newest.set(c.mac, c.lastActive);
    const putMac = db.prepare(
      'INSERT INTO macs (mac, label, last_good, last_try, why_failed, newest) VALUES (?, ?, ?, ?, ?, ?)'
    );
    for (const host of hostIds) {
      const s = macState.get(host)!;
      putMac.run(
        host,
        config.macs[host]?.label ?? host,
        s.last_good,
        s.last_try,
        s.why_failed,
        newest.get(host) ?? null
      );
    }
    const putFile = db.prepare(
      'INSERT INTO files (host, place, rel, size, mtime_ms, gone, seen, facts) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );
    for (const f of merged.values()) {
      putFile.run(
        f.host,
        f.place,
        f.rel,
        f.size,
        f.mtimeMs,
        f.gone ? 1 : 0,
        f.seen,
        f.facts ? JSON.stringify(f.facts) : null
      );
    }
    const putConv = db.prepare(
      `INSERT INTO conversations (mac, session_id, project_dir, project, name, name_source, started, last_active, first_day, last_day, days_active, kind, files, bytes, places)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const putDay = db.prepare(
      'INSERT INTO conversation_days (mac, session_id, day) VALUES (?, ?, ?)'
    );
    for (const c of result.conversations) {
      putConv.run(
        c.mac,
        c.sessionId,
        c.projectDir,
        c.project,
        c.name,
        c.nameSource,
        c.started,
        c.lastActive,
        c.days[0]!,
        c.days[c.days.length - 1]!,
        c.days.length,
        c.kind,
        c.files,
        c.bytes,
        JSON.stringify(c.places)
      );
      for (const d of c.days) putDay.run(c.mac, c.sessionId, d);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    db.close();
    rmSync(newPath, { force: true });
    throw err;
  }
  db.close();
  try {
    options.beforeSwap?.();
    swapIn(newPath, listPath);
  } catch (err) {
    rmSync(newPath, { force: true });
    throw err;
  }
  statSync(listPath);

  return {
    macs: reports,
    conversations: result.conversations.length,
    withoutUsableLine: result.withoutUsableLine,
    orphanFiles: result.orphanFiles,
    errors,
  };
}
