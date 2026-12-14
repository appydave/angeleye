/**
 * Session chains — Claude Code's `/clear` starts a NEW session id and transcript whose
 * opening lines carry:
 *
 *   {"type":"derived-from","v":1,"sessionId":"<new>",
 *    "sessions":[{"type":"claude_code_session","id":"<old>","via":"clear"}]}
 *
 * We store the parents on the registry entry as `continued_from` and derive
 * `continued_in` (children) by inverting the registry at read time, so there is a
 * single stored fact and re-running backfill can never create duplicates.
 */
import { existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Registry, RegistryEntry, SessionParentLink } from '@appystack/shared';
import { encodeProjectPath } from './claude-paths.js';
import { _archiveDir, _rawTranscriptsDir, _sessionsDir } from './registry.service.js';

/** Parse every `derived-from` record in transcript lines. Keeps unknown `via` values as-is. */
export function parseDerivedFrom(lines: string[]): SessionParentLink[] {
  const out: SessionParentLink[] = [];
  const seen = new Set<string>();
  for (const line of lines) {
    if (!line.includes('derived-from')) continue; // cheap pre-filter
    let entry: Record<string, unknown>;
    try {
      entry = JSON.parse(line) as Record<string, unknown>;
    } catch {
      continue;
    }
    if (entry.type !== 'derived-from' || !Array.isArray(entry.sessions)) continue;
    for (const s of entry.sessions as unknown[]) {
      if (!s || typeof s !== 'object') continue;
      const { id, via } = s as { id?: unknown; via?: unknown };
      if (typeof id !== 'string' || id.length === 0) continue;
      const v = typeof via === 'string' && via.length > 0 ? via : 'unknown';
      const key = `${id}\u0000${v}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ id, via: v });
    }
  }
  return out;
}

function sameLinks(a: SessionParentLink[] | undefined, b: SessionParentLink[]): boolean {
  const x = a ?? [];
  return x.length === b.length && x.every((l, i) => l.id === b[i]!.id && l.via === b[i]!.via);
}

/** True when the registry entry already holds exactly these links (idempotency check). */
export function hasSameParents(
  entry: Pick<RegistryEntry, 'continued_from'> | undefined,
  parents: SessionParentLink[]
): boolean {
  return sameLinks(entry?.continued_from, parents);
}

/** Locate the upstream transcript (or AngelEye's backup of it) for a session. */
export function findTranscriptPath(sessionId: string, cwd: string | undefined): string | null {
  const candidates: string[] = [];
  if (cwd) {
    candidates.push(
      join(homedir(), '.claude', 'projects', encodeProjectPath(cwd), `${sessionId}.jsonl`)
    );
  }
  candidates.push(join(_rawTranscriptsDir(), `${sessionId}.jsonl`));
  return candidates.find((p) => existsSync(p)) ?? null;
}

/** Read parents for a session from its transcript; [] when no transcript or no record. */
export async function readParentsForSession(
  sessionId: string,
  cwd: string | undefined
): Promise<SessionParentLink[]> {
  const path = findTranscriptPath(sessionId, cwd);
  if (!path) return [];
  try {
    const raw = await readFile(path, 'utf-8');
    return parseDerivedFrom(raw.split('\n').filter((l) => l.trim()));
  } catch {
    return [];
  }
}

// ── Chain walk ──────────────────────────────────────────────────────────────

export interface ChainMember {
  session_id: string;
  /** false when the registry has no row for this id (parent purged / never ingested) */
  known: boolean;
  name: string | null;
  started_at: string | null;
  last_active: string | null;
  size_bytes: number | null;
  /** how this member was reached from its predecessor in the chain */
  via: string | null;
}

export interface SessionChain {
  session_id: string;
  chain: ChainMember[];
  index: number; // position of session_id in chain
  continued_from: SessionParentLink[];
  continued_in: string[];
}

export function childrenOf(registry: Registry, id: string): string[] {
  return Object.values(registry)
    .filter((e) => e.continued_from?.some((l) => l.id === id))
    .sort((a, b) => (a.started_at ?? '').localeCompare(b.started_at ?? ''))
    .map((e) => e.session_id);
}

/**
 * Ordered chain (root first) containing `id`. Walks up via the first parent link,
 * then down through children ordered by start time. Cycle-safe (visited set) and
 * tolerant of a missing parent (emitted as a stub with known:false, ends the climb).
 */
export function walkChain(
  registry: Registry,
  id: string
): { ids: string[]; via: Map<string, string | null> } {
  const via = new Map<string, string | null>();
  const up: string[] = [];
  const visited = new Set<string>([id]);
  let cur = id;
  while (true) {
    const parent = registry[cur]?.continued_from?.[0];
    if (!parent || visited.has(parent.id)) break;
    visited.add(parent.id);
    via.set(cur, parent.via);
    up.unshift(parent.id);
    cur = parent.id;
  }
  const ids = [...up, id];
  // Descend: DFS by start time; every descendant appended once.
  const placed = new Set(ids);
  const descend = (from: string): void => {
    for (const child of childrenOf(registry, from)) {
      if (placed.has(child)) continue;
      placed.add(child);
      const link = registry[child]?.continued_from?.find((l) => l.id === from);
      via.set(child, link?.via ?? null);
      ids.push(child);
      descend(child);
    }
  };
  // Descend from every member of the upward path so siblings of ancestors' branches are not lost.
  for (const m of [...ids]) descend(m);
  return { ids, via };
}

async function sizeOf(id: string): Promise<number | null> {
  for (const p of [
    join(_sessionsDir(), `session-${id}.jsonl`),
    join(_archiveDir(), `session-${id}.jsonl`),
  ]) {
    try {
      return (await stat(p)).size;
    } catch {
      /* try next */
    }
  }
  return null;
}

export async function buildChain(registry: Registry, id: string): Promise<SessionChain> {
  const { ids, via } = walkChain(registry, id);
  const chain: ChainMember[] = [];
  for (const sid of ids) {
    const e = registry[sid];
    chain.push({
      session_id: sid,
      known: e !== undefined,
      name: e?.name ?? null,
      started_at: e?.started_at ?? null,
      last_active: e?.last_active ?? null,
      size_bytes: e ? await sizeOf(sid) : null,
      via: via.get(sid) ?? null,
    });
  }
  return {
    session_id: id,
    chain,
    index: ids.indexOf(id),
    continued_from: registry[id]?.continued_from ?? [],
    continued_in: childrenOf(registry, id),
  };
}
