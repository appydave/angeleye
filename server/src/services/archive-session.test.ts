import { chmod, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import { createHooksRouter, drainHookQueue } from '../routes/hooks.js';
import { _setDataDir, initAngelEyeDirs } from './registry.service.js';
import { archiveSession } from './sessions.service.js';

let testDir: string;

const live = (id: string) => join(testDir, 'sessions', `session-${id}.jsonl`);
const archived = (id: string) => join(testDir, 'archive', `session-${id}.jsonl`);
const jsonl = (rows: object[]) => rows.map((r) => JSON.stringify(r) + '\n').join('');
const at = (seconds: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, seconds)).toISOString();

interface Row {
  id: string;
  ts: string;
  source: 'hook' | 'transcript';
  event: string;
  tool?: string;
  prompt?: string;
}
const row = (id: string, seconds: number, extra: Partial<Row> = {}): Row => ({
  id,
  ts: at(seconds),
  source: 'hook',
  event: 'user_prompt',
  ...extra,
});
const copy = (id: string, seconds: number, extra: Partial<Row> = {}) =>
  row(id, seconds, { source: 'transcript', ...extra });

async function archivedIds(id: string): Promise<string[]> {
  const raw = await readFile(archived(id), 'utf-8');
  return raw
    .split('\n')
    .filter(Boolean)
    .map((l) => (JSON.parse(l) as Row).id);
}

beforeEach(async () => {
  testDir = await mkdtemp(join(tmpdir(), 'angeleye-archive-test-'));
  _setDataDir(testDir);
  await initAngelEyeDirs();
});

afterEach(async () => {
  await drainHookQueue();
  await rm(testDir, { recursive: true, force: true });
});

describe('a resumed session, through the hook route', () => {
  it('keeps both halves in the archive', async () => {
    const app = express();
    app.use(express.json());
    app.use(createHooksRouter({ emit: () => true } as never));
    const half = async (prompt: string) => {
      for (const [hook_event_name, extra] of [
        ['SessionStart', {}],
        ['UserPromptSubmit', { prompt }],
        ['SessionEnd', {}],
      ] as const) {
        const res = await request(app)
          .post(`/hooks/${hook_event_name}`)
          .send({ hook_event_name, session_id: 'resumed', cwd: '/made/up', ...extra });
        expect(res.status).toBe(202);
      }
      await drainHookQueue();
    };

    await half('first made-up question');
    await half('second made-up question');

    const events = (await readFile(archived('resumed'), 'utf-8'))
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l) as { event: string; prompt?: string });
    expect(events.map((e) => e.event)).toEqual([
      'session_start',
      'user_prompt',
      'session_end',
      'session_start',
      'user_prompt',
      'session_end',
    ]);
    expect(events.flatMap((e) => e.prompt ?? [])).toEqual([
      'first made-up question',
      'second made-up question',
    ]);
    await expect(readFile(live('resumed'))).rejects.toMatchObject({ code: 'ENOENT' });
  });
});

describe('archiveSession onto an existing archive', () => {
  async function both(archiveRows: object[], liveRows: object[]) {
    await writeFile(archived('s'), jsonl(archiveRows));
    await writeFile(live('s'), jsonl(liveRows));
    await archiveSession('s');
    return archivedIds('s');
  }

  it("drops the importer's copy of a row it already holds, keeps what it lacks", async () => {
    const ids = await both(
      [row('a', 0, { prompt: 'one' })],
      [copy('t1', 1, { prompt: 'one' }), copy('t2', 500, { prompt: 'two' })]
    );
    expect(ids).toEqual(['a', 't2']);
  });

  it('keeps a hook row that only looks like an archived one', async () => {
    expect(await both([row('a', 0)], [row('b', 1)])).toEqual(['a', 'b']);
  });

  it('lets one archived row match one copy only', async () => {
    expect(await both([row('a', 0)], [copy('t1', 1), copy('t2', 2)])).toEqual(['a', 't2']);
  });

  it('matches a tool up to 600 s later, never more than 60 s earlier', async () => {
    const tool = { event: 'tool_use', tool: 'Bash' };
    const ids = await both(
      [row('late', 600, tool), row('toolate', 2601, tool), row('early', 4000, tool)],
      [copy('t1', 0, tool), copy('t2', 2000, tool), copy('t3', 4061, tool)]
    );
    expect(ids).toEqual(['late', 't2', 'toolate', 'early', 't3']);
  });

  it('does not match a different tool, or a prompt 61 s away', async () => {
    const ids = await both(
      [row('a', 0, { event: 'tool_use', tool: 'Read' }), row('p', 100)],
      [copy('t1', 0, { event: 'tool_use', tool: 'Bash' }), copy('t2', 161)]
    );
    expect(ids).toEqual(['a', 't1', 'p', 't2']);
  });

  it('takes the same prompt text first, then the nearest in time', async () => {
    const ids = await both(
      [row('near', 10, { prompt: 'other' }), row('far', 40, { prompt: 'same' })],
      [copy('t1', 11, { prompt: 'same' }), copy('t2', 12, { prompt: 'other' })]
    );
    expect(ids).toEqual(['near', 'far']);
  });

  it('adds nothing when done again after a crash before the sessions file was removed', async () => {
    const liveRows = [copy('t1', 1), copy('t2', 2), row('b', 900)];
    await both([row('a', 0)], liveRows);
    const first = await readFile(archived('s'), 'utf-8');
    await writeFile(live('s'), jsonl(liveRows));
    await archiveSession('s');
    expect(await readFile(archived('s'), 'utf-8')).toBe(first);
  });

  it('keeps torn lines from both files, byte for byte, and every other line', async () => {
    const torn = Buffer.from([0x7b, 0x22, 0xe2, 0x80]); // cut inside a character
    await writeFile(
      archived('s'),
      Buffer.concat([Buffer.from(jsonl([row('a', 0)])), torn, Buffer.from('\n')])
    );
    await writeFile(
      live('s'),
      Buffer.concat([Buffer.from('not json\n' + jsonl([row('b', 5)])), torn, Buffer.from('x')])
    );

    await archiveSession('s');

    const out = await readFile(archived('s'));
    const lines = out.toString('latin1').split('\n').filter(Boolean);
    expect(lines).toContain(torn.toString('latin1'));
    expect(lines).toContain(torn.toString('latin1') + 'x');
    expect(lines).toContain('not json');
    expect(lines.filter((l) => l.includes('"id"'))).toHaveLength(2);
  });

  it('leaves both files as they were when the write fails, with no temporary file', async () => {
    await writeFile(archived('s'), jsonl([row('a', 0)]));
    await writeFile(live('s'), jsonl([row('b', 5)]));
    await chmod(join(testDir, 'archive'), 0o500);
    try {
      await expect(archiveSession('s')).rejects.toThrow();
    } finally {
      await chmod(join(testDir, 'archive'), 0o700);
    }
    expect(await readFile(archived('s'), 'utf-8')).toBe(jsonl([row('a', 0)]));
    expect(await readFile(live('s'), 'utf-8')).toBe(jsonl([row('b', 5)]));
    expect(await readdir(join(testDir, 'archive'))).toEqual(['session-s.jsonl']);
  });
});
