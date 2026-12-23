import { mkdtemp, mkdir, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { _setDataDir, initAngelEyeDirs } from './registry.service.js';
import {
  computeJobs,
  costUsd,
  getJobs,
  normaliseModel,
  parseSender,
  priceFor,
  _setProjectsDir,
} from './job-cost.service.js';

let dir: string;
const SID = 'sess-1';

const asst = (ts: string, id: string, model: string, usage: object, req = 'r1') =>
  JSON.stringify({
    type: 'assistant',
    timestamp: ts,
    requestId: req,
    message: { id, model, usage },
  });

async function setup(transcriptLines: string[], prompts: [string, string][], extra: object[] = []) {
  const tpath = join(dir, 'proj', `${SID}.jsonl`);
  await mkdir(join(dir, 'proj'), { recursive: true });
  await writeFile(tpath, transcriptLines.join('\n') + '\n');
  const evts = [
    ...prompts.map(([ts, prompt]) => ({
      session_id: SID,
      ts,
      event: 'user_prompt',
      prompt,
      transcript_path: tpath,
    })),
    ...extra,
  ];
  await writeFile(
    join(dir, 'sessions', `session-${SID}.jsonl`),
    evts.map((e) => JSON.stringify(e)).join('\n') + '\n'
  );
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'angeleye-jobs-test-'));
  _setDataDir(dir);
  _setProjectsDir(join(dir, 'proj'));
  await initAngelEyeDirs();
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('pricing', () => {
  it('strips date suffix and falls back to family newest', () => {
    expect(normaliseModel('claude-opus-5-5-20261201')).toBe('claude-opus-5-5');
    expect(priceFor('claude-opus-9-9')).toEqual([4, 5, 8, 0.2, 20]);
    expect(priceFor('<synthetic>')).toBeNull();
  });
  it('computes cost with 5m/1h cache split', () => {
    const usd = costUsd('claude-sonnet-5-5', {
      input: 1e6,
      output: 1e6,
      cacheWrite5m: 1e6,
      cacheWrite1h: 1e6,
      cacheRead: 1e6,
    });
    expect(usd).toBeCloseTo(2 + 10 + 2.5 + 4 + 0.1);
  });
});

describe('parseSender', () => {
  it('reads From header', () => {
    expect(parseSender('From: lead@exec\nTo: x@y\n\nhi')).toBe('lead@exec');
    expect(parseSender('just a prompt')).toBeNull();
  });
});

describe('computeJobs', () => {
  it('windows calls by prompt and de-dups streaming duplicates', async () => {
    const u = {
      input_tokens: 10,
      output_tokens: 20,
      cache_creation_input_tokens: 0,
      cache_read_input_tokens: 100,
    };
    await setup(
      [
        asst('2026-12-01T10:00:05Z', 'm1', 'claude-sonnet-5-5', u),
        asst('2026-12-01T10:00:06Z', 'm1', 'claude-sonnet-5-5', u), // dup
        asst('2026-12-01T10:05:05Z', 'm2', 'claude-sonnet-5-5', u),
      ],
      [
        ['2026-12-01T10:00:00Z', 'From: a@b\n  first   prompt'],
        ['2026-12-01T10:05:00Z', 'second'],
      ]
    );
    const jobs = await computeJobs('2026-12-01');
    expect(jobs).toHaveLength(2);
    const first = jobs.find((j) => j.prompt.startsWith('From'))!;
    expect(first.turns).toBe(1);
    expect(first.sender).toBe('a@b');
    expect(first.prompt).toBe('From: a@b first prompt');
    expect(first.output).toBe(20);
    expect(jobs.find((j) => j.prompt === 'second')!.turns).toBe(1);
  });

  it('attributes subagent transcripts by first call', async () => {
    const u = { input_tokens: 1, output_tokens: 1 };
    await setup(
      [asst('2026-12-01T10:00:05Z', 'm1', 'claude-sonnet-5-5', u)],
      [['2026-12-01T10:00:00Z', 'go']]
    );
    const sub = join(dir, 'proj', SID, 'subagents');
    await mkdir(sub, { recursive: true });
    await writeFile(
      join(sub, 'agent-x.jsonl'),
      asst('2026-12-01T10:00:30Z', 's1', 'claude-sonnet-5-5', u, 'r9') + '\n'
    );
    const jobs = await computeJobs('2026-12-01');
    expect(jobs[0].turns).toBe(2);
  });

  it('places a forked helper by its own calls, not the history it starts with', async () => {
    const u = { input_tokens: 1, output_tokens: 1 };
    const start = JSON.stringify({ type: 'user', timestamp: '2026-12-01T10:00:00.000Z' });
    await setup(
      [start],
      // the hook records the prompt a moment after the transcript does
      [
        ['2026-12-01T10:00:00.020Z', 'first'],
        ['2026-12-01T10:05:00Z', 'second'],
      ]
    );
    const sub = join(dir, 'proj', SID, 'subagents');
    await mkdir(sub, { recursive: true });
    await writeFile(
      join(sub, 'agent-x.jsonl'),
      `${start}\n${asst('2026-12-01T10:05:30Z', 's1', 'claude-sonnet-5-5', u)}\n`
    );
    const jobs = await computeJobs('2026-12-01');
    expect(jobs.map((j) => `${j.prompt} ${j.turns}`)).toEqual(['first 0', 'second 1']);
  });

  it('ignores prompts on other dates', async () => {
    await setup([], [['2026-11-30T10:00:00Z', 'x']]);
    expect(await computeJobs('2026-12-01')).toEqual([]);
  });
});

describe('transcript fallback', () => {
  it('finds the transcript in the projects dir when events carry no path', async () => {
    await setup(
      [
        asst('2026-12-01T10:00:05Z', 'm1', 'claude-sonnet-5-5', {
          input_tokens: 1,
          output_tokens: 5,
        }),
      ],
      [['2026-12-01T10:00:00Z', 'go']]
    );
    await writeFile(
      join(dir, 'sessions', `session-${SID}.jsonl`),
      JSON.stringify({
        session_id: SID,
        ts: '2026-12-01T10:00:00Z',
        event: 'user_prompt',
        prompt: 'go',
      }) + '\n'
    );
    _setProjectsDir(dir); // transcript sits at <dir>/proj/<id>.jsonl
    const jobs = await computeJobs('2026-12-01');
    expect(jobs[0].turns).toBe(1);
  });
});

describe('getJobs', () => {
  it('sorts by AUD desc, totals, limit, and caches completed days', async () => {
    await setup(
      [
        asst('2026-12-01T10:00:05Z', 'm1', 'claude-sonnet-5-5', {
          input_tokens: 1,
          output_tokens: 1000,
        }),
        asst(
          '2026-12-01T10:05:05Z',
          'm2',
          'claude-sonnet-5-5',
          { input_tokens: 1, output_tokens: 9000 },
          'r2'
        ),
      ],
      [
        ['2026-12-01T10:00:00Z', 'cheap'],
        ['2026-12-01T10:05:00Z', 'dear'],
      ]
    );
    const r = await getJobs('2026-12-01');
    expect(r.count).toBe(2);
    expect(r.jobs[0].prompt).toBe('dear');
    expect(r.totalAud).toBeCloseTo(r.jobs[0].aud + r.jobs[1].aud);
    expect((await getJobs('2026-12-01', { limit: 1 })).jobs).toHaveLength(1);
    // cached file wins even when source disappears
    await rm(join(dir, 'sessions', `session-${SID}.jsonl`));
    expect((await getJobs('2026-12-01')).count).toBe(2);
  });
});

describe('ended sessions', () => {
  const u = { input_tokens: 1, output_tokens: 5 };
  const prompt = (ts: string, text: string, extra: object = {}) => ({
    id: `${ts}-${text}`,
    ts,
    event: 'user_prompt',
    prompt: text,
    ...extra,
  });

  /** A session's event files, and one transcript call a second after each time in `calls`. */
  async function session(
    id: string,
    files: { sessions?: object[]; archive?: object[] },
    calls: string[]
  ) {
    await mkdir(join(dir, 'proj', 'p'), { recursive: true });
    await writeFile(
      join(dir, 'proj', 'p', `${id}.jsonl`),
      calls.map((ts, i) => asst(ts, `${id}-${i}`, 'claude-sonnet-5-5', u)).join('\n') + '\n'
    );
    _setProjectsDir(join(dir, 'proj'));
    for (const [folder, events] of Object.entries(files)) {
      await writeFile(
        join(dir, folder, `session-${id}.jsonl`),
        events.map((e) => JSON.stringify({ session_id: id, ...e })).join('\n') + '\n'
      );
    }
  }

  const listed = async () =>
    (await computeJobs('2026-12-01')).map((j) => `${j.session} ${j.prompt} ${j.turns}`).sort();

  it('counts an ended session as well as an open one', async () => {
    await session('open', { sessions: [prompt('2026-12-01T10:00:00Z', 'a')] }, [
      '2026-12-01T10:00:01Z',
    ]);
    await session('ended', { archive: [prompt('2026-12-01T11:00:00Z', 'b')] }, [
      '2026-12-01T11:00:01Z',
    ]);

    expect(await listed()).toEqual(['ended b 1', 'open a 1']);
    expect((await computeJobs('2026-12-01', 'ended')).map((j) => j.prompt)).toEqual(['b']);
  });

  it('counts a session in two files once, with copies and put-back messages', async () => {
    await session(
      'two',
      {
        archive: [
          prompt('2026-12-01T10:00:00Z', 'first'),
          prompt('2026-12-01T10:02:00Z', 'only archived'),
          prompt('2026-12-01T10:05:00Z', 'put back', { repaired: '2026-12-24T00:00:00Z' }),
        ],
        sessions: [
          prompt('2026-12-01T10:00:00.400Z', 'first', { id: 'copy-1', source: 'transcript' }),
          prompt('2026-12-01T10:05:00Z', 'put back', { id: 'copy-2', source: 'transcript' }),
          prompt('2026-12-01T10:10:00Z', 'after resume'),
        ],
      },
      [
        '2026-12-01T10:00:01Z',
        '2026-12-01T10:02:01Z',
        '2026-12-01T10:05:01Z',
        '2026-12-01T10:10:01Z',
      ]
    );

    expect(await listed()).toEqual([
      'two after resume 1',
      'two first 1',
      'two only archived 1',
      'two put back 1',
    ]);
  });

  it('reads both files when either was written since the day began', async () => {
    const old = new Date('2026-11-01T00:00:00Z');
    for (const [id, stale] of [
      ['stale-archive', 'archive'],
      ['stale-sessions', 'sessions'],
    ] as const) {
      await session(
        id,
        {
          archive: [prompt('2026-12-01T10:00:00Z', 'a')],
          sessions: [prompt('2026-12-01T10:05:00Z', 'b')],
        },
        ['2026-12-01T10:00:01Z', '2026-12-01T10:05:01Z']
      );
      await utimes(join(dir, stale, `session-${id}.jsonl`), old, old);
    }
    await session('long-ago', { archive: [prompt('2026-12-01T10:00:00Z', 'skipped')] }, [
      '2026-12-01T10:00:01Z',
    ]);
    await utimes(join(dir, 'archive', 'session-long-ago.jsonl'), old, old);

    expect(await listed()).toEqual([
      'stale-archive a 1',
      'stale-archive b 1',
      'stale-sessions a 1',
      'stale-sessions b 1',
    ]);
  });

  it('works a day cached by the old count out again, keeping what can no longer be', async () => {
    await session('ended', { archive: [prompt('2026-12-01T11:00:00Z', 'b')] }, [
      '2026-12-01T11:00:01Z',
    ]);
    const cached = (id: string) => ({ session: id, started: 'x', usd: 1, aud: 1.5, prompt: 'old' });
    const cache = join(dir, 'jobs', 'jobs-2026-12-01.json');
    await mkdir(join(dir, 'jobs'), { recursive: true });
    await writeFile(
      cache,
      JSON.stringify({ version: 1, jobs: [cached('ended'), cached('purged')] })
    );

    const result = await getJobs('2026-12-01');

    expect(result.jobs.map((j) => `${j.session} ${j.prompt}`).sort()).toEqual([
      'ended b',
      'purged old',
    ]);
    expect(JSON.parse(await readFile(cache, 'utf8'))).toMatchObject({ version: 2 });
  });
});
