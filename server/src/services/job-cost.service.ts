import { createReadStream } from 'node:fs';
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { getDataDir, _archiveDir, _sessionsDir } from './registry.service.js';
import { loadSession } from './session-events.js';
import { logger } from '../config/logger.js';

// Ported from ~/dev/appyrigs/tools/spend-telemetry/spend.py PRICES (2026-12-12); keep in sync
// USD per million tokens: [input, cache-write-5m, cache-write-1h, cache-read, output]
type Price = [number, number, number, number, number];
const PRICES: Record<string, Price> = {
  'claude-fable-5-2': [8, 10, 16, 0.2, 40],
  'claude-fable-5-1': [10, 12.5, 20, 0.25, 50],
  'claude-fable-5': [10, 12.5, 20, 1.0, 50],
  'claude-opus-5-5': [4, 5, 8, 0.2, 20],
  'claude-opus-5': [5, 6.25, 10, 0.5, 25],
  'claude-opus-4-8': [5, 6.25, 10, 0.5, 25],
  'claude-sonnet-5-5': [2, 2.5, 4, 0.1, 10],
  'claude-sonnet-5': [2, 2.5, 4, 0.2, 10],
  'claude-haiku-5-5': [0.1, 0.125, 0.2, 0.01, 0.5],
  'claude-haiku-4-5': [1, 1.25, 2, 0.1, 5],
};
const FAMILY_NEWEST: Record<string, string> = {
  fable: 'claude-fable-5-2',
  opus: 'claude-opus-5-5',
  sonnet: 'claude-sonnet-5-5',
  haiku: 'claude-haiku-5-5',
};

/** USD to AUD, fixed constant. Source: open.er-api.com 2026-12-12. */
export const USD_TO_AUD = 1.533;

/** Bump to invalidate cached daily files when the calculation changes. */
const CACHE_VERSION = 2;

export function normaliseModel(model: string | undefined): string {
  return (model ?? '').replace(/-\d{8}$/, '');
}

export function priceFor(model: string | undefined): Price | null {
  const m = normaliseModel(model);
  if (PRICES[m]) return PRICES[m];
  const fam = /(fable|opus|sonnet|haiku)/.exec(m)?.[1];
  return fam ? PRICES[FAMILY_NEWEST[fam]] : null;
}

export interface Usage {
  input: number;
  output: number;
  cacheWrite5m: number;
  cacheWrite1h: number;
  cacheRead: number;
}

export function costUsd(model: string | undefined, u: Usage): number {
  const p = priceFor(model);
  if (!p) return 0;
  return (
    (u.input * p[0] +
      u.cacheWrite5m * p[1] +
      u.cacheWrite1h * p[2] +
      u.cacheRead * p[3] +
      u.output * p[4]) /
    1_000_000
  );
}

export interface Job {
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

export interface JobsResult {
  date: string;
  count: number;
  totalUsd: number;
  totalAud: number;
  jobs: Job[];
}

export function parseSender(prompt: string): string | null {
  const m = /^\s*From:\s*(\S+)/im.exec(prompt.slice(0, 2000));
  return m ? m[1] : null;
}

interface PromptEvt {
  ts: number;
  tsIso: string;
  prompt: string;
}

interface Call {
  ts: number;
  model: string;
  usage: Usage;
}

function toUsage(u: Record<string, unknown>): Usage {
  const n = (k: string) => Number(u[k] ?? 0) || 0;
  const cc = (u.cache_creation ?? null) as Record<string, unknown> | null;
  const total = n('cache_creation_input_tokens');
  let w5 = total;
  let w1 = 0;
  if (cc && (cc.ephemeral_5m_input_tokens != null || cc.ephemeral_1h_input_tokens != null)) {
    w5 = Number(cc.ephemeral_5m_input_tokens ?? 0) || 0;
    w1 = Number(cc.ephemeral_1h_input_tokens ?? 0) || 0;
  }
  return {
    input: n('input_tokens'),
    output: n('output_tokens'),
    cacheWrite5m: w5,
    cacheWrite1h: w1,
    cacheRead: n('cache_read_input_tokens'),
  };
}

/** Stream a transcript; returns deduped assistant calls (first-seen key wins) and first timestamp. */
async function scanTranscript(
  path: string,
  seen: Set<string>
): Promise<{ calls: Call[]; firstTs: number | null }> {
  const calls: Call[] = [];
  let firstTs: number | null = null;
  let stream;
  try {
    stream = createReadStream(path, { encoding: 'utf8' });
    const rl = createInterface({ input: stream, crlfDelay: Infinity });
    let pos = 0;
    for await (const line of rl) {
      pos++;
      if (!line) continue;
      let j: Record<string, unknown>;
      try {
        j = JSON.parse(line);
      } catch {
        continue;
      }
      const ts = typeof j.timestamp === 'string' ? Date.parse(j.timestamp) : NaN;
      if (!Number.isNaN(ts) && firstTs === null) firstTs = ts;
      if (j.type !== 'assistant' || Number.isNaN(ts)) continue;
      const msg = j.message as Record<string, unknown> | undefined;
      const usage = msg?.usage as Record<string, unknown> | undefined;
      if (!msg || !usage) continue;
      const mid = msg.id as string | undefined;
      const key = mid ? `${mid}|${(j.requestId as string) ?? ''}` : `${path}@${pos}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const u = toUsage(usage);
      if (!u.input && !u.output && !u.cacheRead && !u.cacheWrite5m && !u.cacheWrite1h) continue;
      calls.push({ ts, model: (msg.model as string) ?? '?', usage: u });
    }
  } catch {
    // unreadable transcript: treat as no calls
  }
  return { calls, firstTs };
}

async function listJsonl(dir: string): Promise<string[]> {
  try {
    return (await readdir(dir)).filter((f) => f.endsWith('.jsonl')).map((f) => join(dir, f));
  } catch {
    return [];
  }
}

/** Override the Claude projects dir (tests only). */
let projectsDir = join(homedir(), '.claude', 'projects');
export function _setProjectsDir(dir: string): void {
  projectsDir = dir;
}

/** Most hook events carry no transcript_path, so fall back to ~/.claude/projects/<enc>/<id>.jsonl. */
async function resolveTranscript(
  sessionId: string,
  events: Record<string, unknown>[]
): Promise<string | null> {
  for (let i = events.length - 1; i >= 0; i--) {
    const p = events[i].transcript_path;
    if (typeof p === 'string' && p) return p;
  }
  try {
    for (const d of await readdir(projectsDir)) {
      const cand = join(projectsDir, d, `${sessionId}.jsonl`);
      if (await exists(cand)) return cand;
    }
  } catch {
    /* no projects dir */
  }
  return null;
}

async function exists(p: string): Promise<boolean> {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

async function jobsForSession(
  sessionId: string,
  events: Record<string, unknown>[],
  date: string
): Promise<Job[]> {
  const prompts: PromptEvt[] = events
    .filter((e) => e.event === 'user_prompt' && typeof e.ts === 'string')
    .map((e) => ({
      ts: Date.parse(e.ts as string),
      tsIso: e.ts as string,
      prompt: String(e.prompt ?? ''),
    }))
    .filter((p) => !Number.isNaN(p.ts))
    .sort((a, b) => a.ts - b.ts);
  if (!prompts.some((p) => p.tsIso.slice(0, 10) === date)) return [];

  const transcript = await resolveTranscript(sessionId, events);
  if (!transcript || !(await exists(transcript))) return [];

  const seen = new Set<string>();
  const main = await scanTranscript(transcript, seen);
  const allCalls = [...main.calls];

  // Subagent transcripts: explicit paths from events, plus <session>/subagents/*.jsonl next to transcript.
  const subPaths = new Set<string>();
  for (const e of events) {
    if (typeof e.agent_transcript_path === 'string' && e.agent_transcript_path)
      subPaths.add(e.agent_transcript_path);
  }
  for (const f of await listJsonl(join(dirname(transcript), sessionId, 'subagents')))
    subPaths.add(f);
  for (const sp of subPaths) {
    if (!(await exists(sp))) continue;
    const sub = await scanTranscript(sp, seen);
    if (sub.firstTs === null) continue;
    // attribute the whole subagent transcript to the job whose window holds its first timestamp
    const shifted = sub.calls.map((c) => ({ ...c, ts: sub.firstTs as number }));
    allCalls.push(...shifted);
  }

  const jobs: Job[] = [];
  for (let i = 0; i < prompts.length; i++) {
    const p = prompts[i];
    if (p.tsIso.slice(0, 10) !== date) continue;
    const end = i + 1 < prompts.length ? prompts[i + 1].ts : Infinity;
    const mine = allCalls.filter((c) => c.ts >= p.ts && c.ts < end);
    let input = 0;
    let output = 0;
    let cacheWrite = 0;
    let cacheRead = 0;
    let usd = 0;
    const byModel = new Map<string, number>();
    for (const c of mine) {
      input += c.usage.input;
      output += c.usage.output;
      cacheWrite += c.usage.cacheWrite5m + c.usage.cacheWrite1h;
      cacheRead += c.usage.cacheRead;
      const cost = costUsd(c.model, c.usage);
      usd += cost;
      byModel.set(c.model, (byModel.get(c.model) ?? 0) + cost);
    }
    let model = '';
    let best = -1;
    for (const [m, v] of byModel) {
      if (v > best) {
        best = v;
        model = m;
      }
    }
    jobs.push({
      session: sessionId,
      started: p.tsIso,
      sender: parseSender(p.prompt),
      prompt: p.prompt.replace(/\s+/g, ' ').trim().slice(0, 120),
      model,
      turns: mine.length,
      input,
      output,
      cacheWrite,
      cacheRead,
      usd,
      aud: usd * USD_TO_AUD,
    });
  }
  return jobs;
}

function cachePath(date: string): string {
  return join(getDataDir(), 'jobs', `jobs-${date}.json`);
}

/**
 * Sessions with an event file, in sessions/ or archive/, written since `since`: a file last written
 * before the day began cannot hold a prompt on that day. Lists and stats only, reads nothing.
 */
async function sessionsWrittenSince(since: number, only?: string): Promise<string[]> {
  const files = new Map<string, string[]>();
  // sessions/ first: a session archived between the two listings is then in at least one
  for (const dir of [_sessionsDir(), _archiveDir()]) {
    for (const file of await readdir(dir).catch((): string[] => [])) {
      const id = /^session-(.+)\.jsonl$/.exec(file)?.[1];
      if (!id || (only && id !== only)) continue;
      const paths = files.get(id);
      if (paths) paths.push(join(dir, file));
      else files.set(id, [join(dir, file)]);
    }
  }
  const written: string[] = [];
  for (const [id, paths] of files) {
    for (const path of paths) {
      // A file that has just gone was moved by archiving: let the reader find it
      const mtime = await stat(path).then(
        (s) => s.mtimeMs,
        () => Infinity
      );
      if (mtime < since) continue;
      written.push(id);
      break;
    }
  }
  return written;
}

export async function computeJobs(date: string, sessionFilter?: string): Promise<Job[]> {
  const dayStart = Date.parse(`${date}T00:00:00.000Z`);
  const jobs: Job[] = [];
  for (const sessionId of await sessionsWrittenSince(dayStart, sessionFilter)) {
    const session = await loadSession(sessionId);
    if (!session) continue;
    const events = session.events as unknown as Record<string, unknown>[];
    jobs.push(...(await jobsForSession(sessionId, events, date)));
  }
  return jobs;
}

export async function getJobs(
  date: string,
  opts: { session?: string; limit?: number } = {}
): Promise<JobsResult> {
  const today = new Date().toISOString().slice(0, 10);
  const cacheable = date < today;
  let jobs: Job[] | null = null;
  let outdated: Job[] = [];
  if (cacheable) {
    try {
      const cached = JSON.parse(await readFile(cachePath(date), 'utf8'));
      if (Array.isArray(cached.jobs)) {
        if (cached.version === CACHE_VERSION) jobs = cached.jobs;
        else outdated = cached.jobs;
      }
    } catch {
      /* no cache */
    }
  }
  if (!jobs) {
    jobs = await computeJobs(date);
    // Claude Code purges old transcripts, so an older cache may be all that is left of a session
    const found = new Set(jobs.map((j) => j.session));
    jobs.push(...outdated.filter((j) => !found.has(j.session)));
    if (cacheable) {
      try {
        await mkdir(dirname(cachePath(date)), { recursive: true });
        await writeFile(cachePath(date), JSON.stringify({ version: CACHE_VERSION, date, jobs }));
      } catch (err) {
        logger.warn({ err }, 'job cache write failed');
      }
    }
  }
  let list = jobs;
  if (opts.session) list = list.filter((j) => j.session === opts.session);
  list = [...list].sort((a, b) => b.aud - a.aud);
  const totalUsd = list.reduce((s, j) => s + j.usd, 0);
  const totalAud = list.reduce((s, j) => s + j.aud, 0);
  const limited = opts.limit && opts.limit > 0 ? list.slice(0, opts.limit) : list;
  return { date, count: list.length, totalUsd, totalAud, jobs: limited };
}
