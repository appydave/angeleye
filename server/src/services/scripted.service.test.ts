import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import sessionsRouter from '../routes/sessions.js';
import { backfillTranscripts } from './backfill.service.js';
import {
  _rawTranscriptsDir,
  _setDataDir,
  initAngelEyeDirs,
  readRegistry,
  updateRegistry,
} from './registry.service.js';
import { isScriptedRun } from './scripted.service.js';

let testDir: string;
let projects: string;

const user = (promptSource?: string) =>
  JSON.stringify({
    type: 'user',
    ...(promptSource && { promptSource }),
    entrypoint: 'claude-desktop',
    cwd: '/made/up',
    timestamp: '2026-01-01T00:00:00.000Z',
    message: { role: 'user', content: 'a made up question' },
  });

const transcript = (id: string, ...lines: string[]) =>
  writeFile(join(projects, `${id}.jsonl`), lines.join('\n') + '\n');

beforeEach(async () => {
  testDir = await mkdtemp(join(tmpdir(), 'angeleye-scripted-test-'));
  vi.stubEnv('HOME', testDir);
  projects = join(testDir, '.claude', 'projects', '-made-up');
  await mkdir(projects, { recursive: true });
  _setDataDir(join(testDir, 'data'));
  await initAngelEyeDirs();
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(testDir, { recursive: true, force: true });
});

describe('isScriptedRun', () => {
  it.each([
    ['sdk', [user('sdk')], true],
    ['typed', [user('typed')], false],
    ['no promptSource at all', [user()], false],
    ['sdk after entries without one', ['{torn', user(), user('sdk')], true],
    ['typed first, sdk later', [user('typed'), user('sdk')], false],
    ['the words only inside a message', [JSON.stringify({ text: '"promptSource":"sdk"' })], false],
  ])('%s', async (_name, lines, expected) => {
    expect(await isScriptedRun(lines)).toBe(expected);
  });
});

describe('the importer', () => {
  it('marks a scripted run machine_signal as it adds it, and no other', async () => {
    await transcript('scripted', user('sdk'));
    await transcript('chat', user('typed'));
    await backfillTranscripts(join(testDir, '.claude', 'projects'));
    const registry = await readRegistry();
    expect(registry['scripted']?.session_class).toBe('machine_signal');
    expect(registry['chat']?.session_class).toBeUndefined();
  });
});

describe('POST /api/registry/backfill-scripted', () => {
  const app = () => express().use(express.json()).use(sessionsRouter);
  const post = (body: object) => request(app()).post('/api/registry/backfill-scripted').send(body);
  const ids = ['live', 'saved', 'typed', 'nofile', 'classed', 'norow'];

  beforeEach(async () => {
    for (const id of ['live', 'saved', 'typed', 'nofile', 'classed', 'unasked']) {
      await updateRegistry(id, { project_dir: '/made/up' });
    }
    await updateRegistry('classed', { session_class: 'dialog' });
    await transcript('live', user('sdk'));
    await writeFile(join(_rawTranscriptsDir(), 'saved.jsonl'), user('sdk') + '\n');
    await transcript('typed', user('typed'));
    await transcript('classed', user('sdk'));
    await transcript('unasked', user('sdk'));
    await transcript('norow', user('sdk'));
  });

  const counts = {
    asked: 6,
    marked: 2,
    not_scripted: 1,
    no_raw_file: 1,
    already_classed: 1,
    no_row: 1,
  };
  const classes = async () =>
    Object.fromEntries(
      Object.entries(await readRegistry()).map(([id, e]) => [id, e.session_class ?? null])
    );

  it('changes nothing on a dry run', async () => {
    const before = await classes();
    const res = await post({ ids, dry_run: true });
    expect(res.body.data).toEqual({ ...counts, dry_run: true });
    expect(await classes()).toEqual(before);
  });

  it('marks only the asked, unclassed, scripted rows, and adds no row', async () => {
    const res = await post({ ids });
    expect(res.body.data).toEqual({ ...counts, dry_run: false });
    expect(await classes()).toEqual({
      live: 'machine_signal',
      saved: 'machine_signal',
      typed: null,
      nofile: null,
      classed: 'dialog',
      unasked: null,
    });
  });

  it('takes a marked row out of the default list but not out of include_classes', async () => {
    await post({ ids: ['live'] });
    const listed = async (query: string) =>
      (await request(app()).get(`/api/sessions${query}`)).body.data.sessions.map(
        (s: { session_id: string }) => s.session_id
      );
    expect(await listed('')).not.toContain('live');
    expect(await listed('?include_classes=machine_signal')).toContain('live');
  });

  it.each([{}, { ids: 'live' }, { ids: [1] }, { dry_run: false }])('refuses %j', async (body) => {
    const res = await post(body);
    expect(res.status).toBe(400);
    expect((await classes())['live']).toBeNull();
  });
});
