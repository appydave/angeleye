import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import type { RegistryEntry, SessionSubtype } from '@appystack/shared';
import { createHooksRouter, drainHookQueue } from '../routes/hooks.js';
import { _setDataDir, initAngelEyeDirs, readRegistry, updateRegistry } from './registry.service.js';
import { getSessionEvents, getRawTranscript } from './sessions.service.js';
import { buildIndex, hydrate, queryIndex } from './event-index.service.js';

let testDir: string;

const file = (dir: 'sessions' | 'archive', id = 's') => join(testDir, dir, `session-${id}.jsonl`);
const jsonl = (rows: object[]) => rows.map((r) => JSON.stringify(r) + '\n').join('');
const row = (id: string, second: number, source: 'hook' | 'transcript' = 'hook') => ({
  id,
  session_id: 's',
  ts: new Date(Date.UTC(2026, 0, 1, 0, 0, second)).toISOString(),
  source,
  event: 'user_prompt',
});

beforeEach(async () => {
  testDir = await mkdtemp(join(tmpdir(), 'angeleye-events-test-'));
  _setDataDir(testDir);
  await initAngelEyeDirs();
});

afterEach(async () => {
  await drainHookQueue();
  await rm(testDir, { recursive: true, force: true });
});

/** An archived hook row, the importer's copy of it, and one row only sessions/ has. */
async function twoFiles() {
  await writeFile(file('archive'), jsonl([row('a', 10)]));
  await writeFile(file('sessions'), jsonl([row('copy', 11, 'transcript'), row('b', 900)]));
}

const ids = (events: unknown[]) => events.map((e) => (e as { id: string }).id);

describe('reading a session that has both files', () => {
  it('gives the joined events', async () => {
    await twoFiles();
    expect(ids(await getSessionEvents('s'))).toEqual(['a', 'b']);
  });

  it('gives one file exactly as it is, order included', async () => {
    await writeFile(file('sessions'), jsonl([row('late', 50), row('early', 5)]));
    expect(ids(await getSessionEvents('s'))).toEqual(['late', 'early']);
  });

  it('skips a torn line and keeps the others', async () => {
    await writeFile(file('archive'), jsonl([row('a', 10)]) + '{"torn\n');
    await writeFile(file('sessions'), jsonl([row('b', 900)]));
    expect(ids(await getSessionEvents('s'))).toEqual(['a', 'b']);
  });

  it('gives the joined events as the last-step transcript', async () => {
    await twoFiles();
    const transcript = await getRawTranscript('s', '/made/up/nowhere');
    expect(transcript?.source).toBe('archive');
    expect(ids(transcript!.lines)).toEqual(['a', 'b']);
  });

  it('indexes the joined events', async () => {
    await twoFiles();
    expect((await buildIndex()).events_indexed).toBe(2);
    expect(ids((await queryIndex({ desc: false })).locators)).toEqual(['a', 'b']);
  });

  it('hydrates a row by its id from either file', async () => {
    await twoFiles();
    const locators = ['a', 'b', 'copy'].map((id) => ({
      session_id: 's',
      ts: '-',
      event: 'user_prompt',
      id,
    }));
    expect(ids(await hydrate(locators))).toEqual(['a', 'b', 'copy']);
  });
});

describe('junk marks on a resumed session', () => {
  const hooks = async (...names: string[]) => {
    const app = express();
    app.use(express.json());
    app.use(createHooksRouter({ emit: () => true } as never));
    for (const hook_event_name of names) {
      const res = await request(app).post(`/hooks/${hook_event_name}`).send({
        hook_event_name,
        session_id: 's',
        cwd: '/made/up',
        prompt: 'please explain how this made up thing works',
      });
      expect(res.status).toBe(202);
    }
    await drainHookQueue();
  };
  const entry = async () => (await readRegistry())['s'] as RegistryEntry;
  const reopened = ['SessionStart', 'Stop', 'SessionEnd'];

  it('a real session reopened and closed without a prompt is not junk', async () => {
    await hooks('SessionStart', 'UserPromptSubmit', 'SessionEnd');
    await hooks(...reopened);
    const e = await entry();
    expect(e.is_junk).toBe(false);
    expect(e.session_subtype).toBeUndefined();
    expect(e.session_class).toBe('dialog');
  });

  it('loses a silent mark at its next session_end once it has a prompt', async () => {
    await hooks('SessionStart', 'SessionEnd');
    expect((await entry()).session_subtype).toBe('meta.silent_session');
    await hooks('SessionStart', 'UserPromptSubmit', 'SessionEnd');
    const e = await entry();
    expect(e.is_junk).toBe(false);
    expect(e.session_subtype).toBeUndefined();
  });

  it.each([
    ['with a prompt', ['SessionStart', 'UserPromptSubmit', 'Stop', 'SessionEnd']],
    ['without one', reopened],
  ])('leaves a junk mark with another subtype alone, %s', async (_name, events) => {
    await updateRegistry('s', {
      is_junk: true,
      session_subtype: 'meta.accidental' as SessionSubtype,
    });
    await hooks(...events);
    const e = await entry();
    expect(e.is_junk).toBe(true);
    expect(e.session_subtype).toBe('meta.accidental');
  });
});
