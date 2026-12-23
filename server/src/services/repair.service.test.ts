import { mkdir, mkdtemp, rm, stat, symlink, utimes, writeFile, readFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { liveDataRefusal, repair, undo } from './repair.service.js';
import { mergeLines, parseLines } from './session-events.js';

let root: string;
let dataDir: string;
let projectsDir: string;

const at = (second: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, second)).toISOString();
const jsonl = (rows: object[]) => rows.map((r) => JSON.stringify(r) + '\n').join('');

/** Raw transcript entries, as Claude Code writes them. */
const said = (uuid: string, second: number, text: string) => ({
  type: 'user',
  uuid,
  timestamp: at(second),
  cwd: '/made/up',
  message: { role: 'user', content: text },
});
const called = (id: string, second: number, name = 'Bash') => ({
  type: 'assistant',
  timestamp: at(second),
  message: { content: [{ type: 'tool_use', id, name }] },
});

/** A stored hook row. */
const stored = (id: string, second: number, extra: object = {}) => ({
  id,
  session_id: 's',
  ts: at(second),
  source: 'hook',
  event: 'user_prompt',
  ...extra,
});

const path = (kind: 'archive' | 'sessions') => join(dataDir, kind, 'session-s.jsonl');
const indexPath = () => join(dataDir, 'event-index.tsv');
const read = (p: string) => readFile(p, 'utf-8');
const rows = async (p = path('archive')) =>
  (await read(p))
    .split('\n')
    .flatMap((l) => (l.startsWith('{"') && l.endsWith('}') ? [JSON.parse(l)] : []));
const rawFile = (...entries: object[]) =>
  writeFile(join(projectsDir, '-made-up', 's.jsonl'), jsonl(entries));
const indexRow = (second: number, event: string, tool: string, id: string) =>
  ['s', at(second), event, tool, id].join('\t') + '\n';

/** One stored prompt and call; the second half of the session was overwritten. */
const ARCHIVE = () =>
  jsonl([
    stored('p1', 0, { prompt: 'first question' }),
    stored('t1', 12, { event: 'tool_use', tool: 'Bash', tool_use_id: 'call-1' }),
  ]);
const RAW = () =>
  jsonl([
    said('u1', 0, 'first question'),
    called('call-1', 2),
    said('u2', 100, 'second question'),
    called('call-2', 110, 'Read'),
  ]);
const INDEX = () =>
  indexRow(0, 'user_prompt', '', 'p1') +
  indexRow(12, 'tool_use', 'Bash', 't1') +
  indexRow(101, 'user_prompt', '', 'lost-prompt') +
  indexRow(130, 'tool_use', 'Read', 'lost-read') +
  indexRow(140, 'notification', '', 'lost-note');

const run = (write = true) => repair({ dataDir, projectsDir, write });

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'angeleye-repair-test-'));
  dataDir = join(root, 'data');
  projectsDir = join(root, 'projects');
  for (const d of ['data/sessions', 'data/archive', 'data/raw-transcripts', 'projects/-made-up']) {
    await mkdir(join(root, d), { recursive: true });
  }
  await writeFile(join(dataDir, 'registry.json'), JSON.stringify({ s: {} }));
  await writeFile(path('archive'), ARCHIVE());
  await writeFile(join(projectsDir, '-made-up', 's.jsonl'), RAW());
  await writeFile(indexPath(), INDEX());
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(root, { recursive: true, force: true });
});

describe('repair', () => {
  it('changes nothing without write, and reports what it would do', async () => {
    const report = await run(false);
    expect(await read(path('archive'))).toBe(ARCHIVE());
    expect(await read(indexPath())).toBe(INDEX());
    expect(report).toMatchObject({
      candidates: 1,
      touched: 1,
      prompts: { before: 1, after: 2 },
      toolCalls: { before: 1, after: 2 },
      lost: { sessions: 1, events: 3, cameBack: 2, cannot: { notification: 1 } },
      stillShort: { sessions: 0 },
    });
  });

  it('puts missing events back with the lost ids, marked and in order', async () => {
    await run();
    const after = await rows();
    expect(after.map((r) => r.id)).toEqual(['p1', 't1', 'lost-prompt', 'lost-read']);
    expect(after[2]).toMatchObject({ source: 'transcript', prompt: 'second question' });
    expect(after[2].repaired).toMatch(/^20\d\d-\d\d-\d\dT/);
    expect(after[0].repaired).toBeUndefined();
    expect((await read(path('archive'))).startsWith(ARCHIVE())).toBe(true);
    expect(await read(indexPath())).toBe(INDEX()); // both ids already had their rows
  });

  it('adds an index row only for a put-back event that has none', async () => {
    await writeFile(indexPath(), indexRow(0, 'user_prompt', '', 'p1'));
    await run();
    const added = (await read(indexPath())).trim().split('\n').slice(1);
    expect(added.map((l) => l.split('\t')[2])).toEqual(['user_prompt', 'tool_use']);
    expect(added.every((l) => l.split('\t')[4]!.startsWith('r-'))).toBe(true);
  });

  it('does not put back what is already there: a failed call, or an importer row', async () => {
    await writeFile(
      path('archive'),
      jsonl([
        stored('p1', 0, { source: 'transcript', prompt: 'first question' }),
        stored('f1', 900, { event: 'tool_failure', tool: 'Bash', tool_use_id: 'call-1' }),
      ])
    );
    await writeFile(indexPath(), '');
    await run();
    const after = await rows();
    expect(after.filter((r) => r.event === 'user_prompt')).toHaveLength(2);
    expect(after.filter((r) => r.event === 'tool_use').map((r) => r.tool)).toEqual(['Read']);
  });

  const imported = (id: string, second: number, extra: object = {}) =>
    stored(id, second, { source: 'transcript', ...extra });
  const texts = async () => (await rows()).flatMap((r) => r.prompt ?? []);

  it('does not let a newly found message take the row another one is stored as', async () => {
    await writeFile(path('archive'), jsonl([imported('b', 30, { prompt: 'stored one' })]));
    await rawFile(said('u1', 0, 'never stored'), said('u2', 30, 'stored one'));
    await run();
    expect(await texts()).toEqual(['never stored', 'stored one']);
  });

  it('does not put back a message stored with the same text at another time', async () => {
    await writeFile(path('archive'), jsonl([stored('h', 4000, { prompt: 'queued for later' })]));
    await rawFile(said('u1', 0, 'queued for later'), said('u2', 5000, 'new one'));
    await run();
    expect(await texts()).toEqual(['queued for later', 'new one']);
  });

  it('matches an importer row to its own entry by its exact time', async () => {
    await writeFile(
      path('archive'),
      jsonl([imported('b', 30, { event: 'tool_use', tool: 'Bash' })])
    );
    await rawFile(called('call-1', 0), called('call-2', 30));
    await run();
    expect((await rows()).map((r) => r.tool_use_id ?? r.id)).toEqual(['call-1', 'b']);
  });

  it('counts an entry the raw file repeats once', async () => {
    await writeFile(
      join(projectsDir, '-made-up', 's.jsonl'),
      RAW() + jsonl([said('u2', 100, 'second question')])
    );
    await run();
    expect((await rows()).filter((r) => r.prompt === 'second question')).toHaveLength(1);
  });

  it('adds nothing on a second run', async () => {
    await run();
    const first = [await read(path('archive')), await read(indexPath())];
    const report = await run();
    expect(report.touched).toBe(0);
    expect([await read(path('archive')), await read(indexPath())]).toEqual(first);
  });

  it('reports the same lost rows on a second run, not counting the ones it added', async () => {
    await writeFile(indexPath(), indexRow(0, 'user_prompt', '', 'p1') + INDEX());
    await rawFile(
      ...RAW()
        .trim()
        .split('\n')
        .map((l) => JSON.parse(l)),
      said('u3', 700, 'third')
    );
    const first = await run();
    const second = await run();
    expect(second.lost.events).toBe(first.lost.events);
    expect(second.lost).toMatchObject({ storedUnderAnotherId: 0, alreadyRepaired: 2 });
  });

  it('keeps a torn line, and undo gives the files back byte for byte', async () => {
    const torn = ARCHIVE() + '\n{"torn';
    await writeFile(path('archive'), torn);
    await writeFile(indexPath(), indexRow(0, 'user_prompt', '', 'p1'));
    await run();
    expect(await read(path('archive'))).toContain('\n{"torn');
    expect(await rows()).toHaveLength(4);

    await undo({ dataDir, write: false });
    expect(await rows()).toHaveLength(4);
    const result = await undo({ dataDir, write: true });
    expect(result).toEqual({ files: 1, events: 2, indexRows: 2 });
    expect(await read(path('archive'))).toBe(torn);
    expect(await read(indexPath())).toBe(indexRow(0, 'user_prompt', '', 'p1'));
  });

  it("keeps each file's modification time, so a repaired session does not look active", async () => {
    await rm(path('archive'));
    await writeFile(path('sessions'), ARCHIVE());
    const then = new Date('2026-01-02T00:00:00.000Z');
    await utimes(path('sessions'), then, then);
    const modified = async () => (await stat(path('sessions'))).mtime;

    expect((await run()).touched).toBe(1);
    expect(await modified()).toEqual(then);
    await undo({ dataDir, write: true });
    expect(await modified()).toEqual(then);
    expect((await run()).skippedActive).toBe(0);
  });

  it('undo keeps the index rows that were there before', async () => {
    await run();
    await undo({ dataDir, write: true });
    expect(await read(path('archive'))).toBe(ARCHIVE());
    expect(await read(indexPath())).toBe(INDEX());
  });

  it('makes a file for a session that has none, and undo removes it', async () => {
    await rm(path('archive'));
    await run();
    expect((await rows()).length).toBe(4);
    await undo({ dataDir, write: true });
    await expect(read(path('archive'))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('writes to the archive when both files exist, and leaves sessions/ alone', async () => {
    const live = jsonl([stored('x', 200, { event: 'stop' })]);
    await writeFile(path('sessions'), live);
    await utimes(path('sessions'), new Date(0), new Date(0));
    await run();
    expect(await read(path('sessions'))).toBe(live);
    expect((await rows()).length).toBe(4);
  });

  it('skips a session whose sessions/ file was written in the last hour', async () => {
    await writeFile(path('sessions'), '');
    const report = await run();
    expect(report).toMatchObject({ touched: 0, skippedActive: 1 });
    expect(await read(path('archive'))).toBe(ARCHIVE());
  });

  it('takes the longer of the live transcript and the saved copy', async () => {
    await writeFile(
      join(dataDir, 'raw-transcripts', 's.jsonl'),
      RAW() + jsonl([said('u3', 500, 'third question')])
    );
    await run();
    expect((await rows()).map((r) => r.prompt)).toContain('third question');
  });

  it('counts a session with lost events and no raw file', async () => {
    await rm(join(projectsDir, '-made-up', 's.jsonl'));
    const report = await run();
    expect(report).toMatchObject({ touched: 0, noRawFile: { withLostEvents: 1, inRegistry: 1 } });
  });
});

describe('a session with hook rows in archive/ and importer copies in sessions/', () => {
  const copy = (id: string, second: number) => ({
    id,
    session_id: 's',
    ts: at(second),
    source: 'transcript',
    event: 'tool_use',
    tool: 'Bash',
  });

  async function setUp(raw: object[], copies: object[]) {
    await writeFile(path('archive'), jsonl([stored('p1', 0, { prompt: 'first question' })]));
    await writeFile(path('sessions'), jsonl(copies));
    await utimes(path('sessions'), new Date(0), new Date(0));
    await writeFile(
      join(projectsDir, '-made-up', 's.jsonl'),
      jsonl([said('u1', 0, 'first question'), ...raw])
    );
    // The index remembers the call at 10, which is what makes this session one to repair
    await writeFile(
      indexPath(),
      indexRow(11, 'tool_use', 'Bash', 'lost-1') + indexRow(12, 'tool_use', 'Bash', 'lost-2')
    );
  }

  const view = async () =>
    mergeLines(
      parseLines(Buffer.from(await read(path('archive')))),
      parseLines(Buffer.from(await read(path('sessions'))))
    ).flatMap((l) => l.event ?? []);
  const callTimes = async () =>
    (await view()).filter((e) => e.event === 'tool_use').map((e) => e.ts);

  it('does not hide a copy behind a put-back neighbour, and a second run adds nothing', async () => {
    await setUp([called('call-y', 10), called('call-x', 40)], [copy('x', 40)]);
    await run();
    expect(await callTimes()).toEqual([at(10), at(40)]);
    expect((await run()).added.events).toBe(0);
  });

  it('keeps both of two calls made at one moment, where only one has a copy', async () => {
    await setUp([called('call-a', 10), called('call-b', 10)], [copy('a', 10)]);
    const report = await run();
    expect(report.refused).toBe(0);
    expect(await callTimes()).toEqual([at(10), at(10)]);
    expect((await run()).added.events).toBe(0);
  });
});

describe('lost index rows the report can account for', () => {
  const importerCopy = (id: string, second: number) => ({
    ...stored(id, second, { event: 'tool_use', tool: 'Bash' }),
    source: 'transcript',
  });
  const helper = (file: string, ...entries: object[]) =>
    writeFile(join(projectsDir, '-made-up', 's', 'subagents', file), jsonl(entries));
  const helperCall = (id: string, second: number, name = 'Grep') => ({
    ...called(id, second, name),
    agentId: 'agent-7',
    isSidechain: true,
  });

  beforeEach(async () => {
    await mkdir(join(projectsDir, '-made-up', 's', 'subagents'), { recursive: true });
  });

  it('says which are stored already under another id, one for one', async () => {
    await writeFile(path('archive'), jsonl([stored('p1', 0, { prompt: 'first question' })]));
    await writeFile(path('sessions'), jsonl([importerCopy('c1', 30)]));
    await utimes(path('sessions'), new Date(0), new Date(0));
    await rawFile(said('u1', 0, 'first question'), called('call-1', 30));
    await writeFile(
      indexPath(),
      indexRow(31, 'tool_use', 'Bash', 'gone-1') + indexRow(32, 'tool_use', 'Bash', 'gone-2')
    );
    const report = await run();
    expect(report.lost).toMatchObject({
      events: 2,
      storedUnderAnotherId: 1,
      cameBack: 0,
      cannot: { tool_use: 1 },
    });
  });

  it("puts back a helper's call only for a lost row, with its id and agent", async () => {
    await writeFile(indexPath(), indexRow(50, 'tool_use', 'Grep', 'lost-grep'));
    await helper(
      'agent-7.jsonl',
      helperCall('h1', 49),
      helperCall('h2', 49),
      helperCall('h3', 9000)
    );
    const report = await run();
    const put = (await rows()).filter((r) => r.tool === 'Grep');
    expect(put).toHaveLength(1);
    expect(put[0]).toMatchObject({ id: 'lost-grep', agent_id: 'agent-7', tool_use_id: 'h1' });
    expect(put[0].repaired).toBeDefined();
    expect(report.added.helperCalls).toBe(1);
    expect((await run()).added.events).toBe(0);
  });

  it('imports no helper call when the index has lost nothing for it', async () => {
    await writeFile(indexPath(), '');
    await helper('agent-7.jsonl', helperCall('h1', 49));
    await run();
    expect((await rows()).filter((r) => r.tool === 'Grep')).toHaveLength(0);
  });

  it('counts sessions showing more prompts than the raw file holds', async () => {
    await writeFile(
      path('archive'),
      jsonl([
        stored('p1', 0, { prompt: 'first question' }),
        stored('n', 5, { prompt: 'a notification' }),
        stored('n2', 6, { prompt: 'another' }),
      ])
    );
    expect((await run()).moreThanRaw).toEqual({ before: 1, after: 1 });
  });
});

describe('the live data folder', () => {
  const live = () => join(root, 'home', '.claude', 'angeleye');

  beforeEach(async () => {
    vi.stubEnv('HOME', join(root, 'home'));
    await mkdir(join(live(), 'archive'), { recursive: true });
  });

  it('is refused, however it is reached', async () => {
    await symlink(live(), join(root, 'link'));
    await mkdir(join(root, 'partly'));
    await symlink(join(live(), 'archive'), join(root, 'partly', 'archive'));
    for (const dir of [
      live(),
      join(root, 'link'),
      join(root, 'partly'),
      join(live(), 'archive'),
      join(root, 'home'),
    ]) {
      expect(liveDataRefusal(dir), dir).toContain('live');
      await expect(repair({ dataDir: dir, projectsDir, write: false })).rejects.toThrow('live');
      await expect(undo({ dataDir: dir, write: false })).rejects.toThrow('live');
    }
  });

  it('does not refuse a copy', () => {
    expect(liveDataRefusal(dataDir)).toBeNull();
    expect(homedir()).toBe(join(root, 'home'));
  });
});
