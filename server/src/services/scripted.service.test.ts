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

/** A user entry. By default a script's: sent by `sdk`, from an SDK entrypoint. */
const user = (promptSource?: string, content: unknown = 'a made up question', extra = {}) =>
  JSON.stringify({
    type: 'user',
    ...(promptSource && { promptSource }),
    entrypoint: 'sdk-cli',
    cwd: '/made/up',
    timestamp: '2026-01-01T00:00:00.000Z',
    message: { role: 'user', content },
    ...extra,
  });
const typed = () => user('typed', 'a made up question', { entrypoint: 'claude-desktop' });
const queued = (prompt: string, kind = 'human') =>
  JSON.stringify({
    type: 'attachment',
    entrypoint: 'sdk-cli',
    timestamp: '2026-01-01T00:05:00.000Z',
    attachment: { type: 'queued_command', commandMode: 'prompt', origin: { kind }, prompt },
  });
const reply = (entrypoint: string) => JSON.stringify({ type: 'assistant', entrypoint });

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
  const one = user('sdk');
  const cwd = (dir: string) => user('sdk', 'a made up question', { cwd: dir });
  const also = (content: unknown, extra = {}) => [one, user(undefined, content, extra)];

  it.each([
    // 1. the first promptSource is sdk
    ['sdk', [one], true],
    ['sdk after entries without one', ['{torn', reply('sdk-cli'), one], true],
    ['typed', [user('typed')], false],
    ['no promptSource at all', [user()], false],
    ['typed first, sdk later', [user('typed'), one], false],
    ['the words only inside a message', [JSON.stringify({ text: '"promptSource":"sdk"' })], false],
    // 2. every entrypoint is an SDK one
    ['sdk-ts and sdk-py', [user('sdk', 'q', { entrypoint: 'sdk-ts' }), reply('sdk-py')], true],
    ['an app entrypoint', [user('sdk', 'q', { entrypoint: 'claude-desktop' })], false],
    ['resumed in the terminal later', [one, reply('cli')], false],
    ['no entrypoint at all', [user('sdk', 'q', { entrypoint: undefined })], false],
    // 3. exactly one message
    ['two messages', also('and another'), false],
    ['one queued while busy', [one, queued('and another')], false],
    ['no message', [JSON.stringify({ promptSource: 'sdk', entrypoint: 'sdk-cli' })], false],
    ['the same message also queued', [one, queued('a made up question')], true],
    ['a queued task notification', [one, queued('done', 'task-notification')], true],
    ['a meta entry', also('expanded skill', { isMeta: true }), true],
    ['a sidechain entry', also('helper prompt', { isSidechain: true }), true],
    ['a compaction summary', also('the story so far', { isCompactSummary: true }), true],
    ['a tool result', also([{ type: 'tool_result', content: 'ok' }]), true],
    ['a task notification', also('<task-notification>done</task-notification>'), true],
    ['an interrupt', also('[Request interrupted by user]'), true],
    ['only a system reminder', also('<system-reminder>note</system-reminder>'), true],
    // 4. not an app chat's folder
    ['an ordinary folder ending in chat', [cwd('/made/up/chat')], true],
    ['flistudio chat', [cwd('/made/up/flistudio-chat-cwd')], false],
    ['a .fli folder', [cwd('/made/up/.fli/work')], false],
    ['a folder ending in chat/cwd', [cwd('/made/up/chat/cwd')], false],
    // 5. not through Buzz
    ['[Base] later in the text', [user('sdk', 'what is [Base] here')], true],
    ['starts with [Base]', [user('sdk', '[Base]\nhello')], false],
    ['a Buzz context', [user('sdk', 'hi <context>\n  Scope: thread')], false],
    [
      'a Buzz context in a text block',
      [user('sdk', [{ type: 'text', text: '<context> Scope:' }])],
      false,
    ],
    [
      'a Buzz context after 3,000 characters',
      [user('sdk', `${'x'.repeat(3000)}<context> Scope:`)],
      true,
    ],
    ['a queued Buzz message', [one, queued('[Base] hello', 'peer')], false],
  ])('%s', async (_name, lines, expected) => {
    expect(await isScriptedRun(lines)).toBe(expected);
  });

  it('stops reading at the first thing that says no', async () => {
    function* lines() {
      yield reply('cli');
      throw new Error('read past the answer');
    }
    expect(await isScriptedRun(lines())).toBe(false);
  });
});

describe('the importer', () => {
  it('marks a scripted run machine_signal as it adds it, and no other', async () => {
    await transcript('scripted', user('sdk'));
    await transcript('chat', typed());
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
    await transcript('typed', typed());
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

describe('POST /api/registry/backfill-scripted with unmark', () => {
  const app = () => express().use(express.json()).use(sessionsRouter);
  const post = (body: object) =>
    request(app())
      .post('/api/registry/backfill-scripted')
      .send({ unmark: true, ...body });
  const ids = ['chat', 'script', 'gone', 'live', 'plain', 'norow'];
  const marked = { session_class: 'machine_signal' as const, source: 'transcript' as const };

  beforeEach(async () => {
    await updateRegistry('chat', marked);
    await updateRegistry('script', marked);
    await updateRegistry('gone', marked);
    await updateRegistry('unasked', marked);
    await updateRegistry('live', { ...marked, source: 'hook' });
    await updateRegistry('plain', { source: 'transcript', session_class: 'dialog' });
    for (const id of ['chat', 'unasked', 'live', 'plain']) await transcript(id, typed());
    await transcript('script', user('sdk'));
  });

  const classes = async () =>
    Object.fromEntries(
      Object.entries(await readRegistry()).map(([id, e]) => [id, e.session_class ?? null])
    );
  const counts = {
    asked: 6,
    unmarked: 1,
    still_scripted: 1,
    no_raw_file: 1,
    not_eligible: 2,
    no_row: 1,
  };

  it('changes nothing on a dry run', async () => {
    const before = await classes();
    const res = await post({ ids, dry_run: true });
    expect(res.body.data).toEqual({ ...counts, dry_run: true });
    expect(await classes()).toEqual(before);
  });

  it('unmarks only imported, marked, asked rows the rule says are not scripted', async () => {
    const res = await post({ ids });
    expect(res.body.data).toEqual({ ...counts, dry_run: false });
    expect(await classes()).toEqual({
      chat: null,
      script: 'machine_signal',
      gone: 'machine_signal',
      unasked: 'machine_signal',
      live: 'machine_signal',
      plain: 'dialog',
    });
    expect((await readRegistry())['chat']).not.toHaveProperty('session_class');
  });

  it('with force, undoes a whole batch, still only imported rows', async () => {
    const res = await post({ ids, force: true });
    expect(res.body.data).toEqual({
      ...counts,
      unmarked: 3,
      still_scripted: 0,
      no_raw_file: 0,
      dry_run: false,
    });
    expect(await classes()).toEqual({
      chat: null,
      script: null,
      gone: null,
      unasked: 'machine_signal',
      live: 'machine_signal',
      plain: 'dialog',
    });
  });

  it('refuses force without unmark', async () => {
    const res = await request(app())
      .post('/api/registry/backfill-scripted')
      .send({ ids, force: true });
    expect(res.status).toBe(400);
  });
});
