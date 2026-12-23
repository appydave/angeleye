import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm, stat, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, describe, it, expect, vi } from 'vitest';
import {
  backfillTranscripts,
  extractSessionTitle,
  isRealPrompt,
  skippedProjects,
} from './backfill.service.js';
import { writeEvent } from './sessions.service.js';
import {
  _setDataDir,
  getDataDir,
  initAngelEyeDirs,
  readRegistry,
  updateRegistry,
} from './registry.service.js';

// Passes through; lets one test act while an import is in the middle of writing
vi.mock('./sessions.service.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./sessions.service.js')>();
  return { ...actual, writeEvent: vi.fn(actual.writeEvent) };
});

// Fixtures are real lines copied out of ~/.claude/projects JSONLs (2026-08-21
// census, Claude Code 2.1.235–2.1.238), not shapes invented to match the code.
// Expectations are literals — never re-derived with the expression under test.
const CUSTOM_TITLE = '{"type":"custom-title","customTitle":"angeleye-dev","sessionId":"s1"}';
const AI_TITLE =
  '{"type":"ai-title","aiTitle":"Transfer downloaded files between computers","sessionId":"a56202fe-7917-4bbf-9d87-8335a40684fe"}';
const AGENT_NAME = '{"type":"agent-name","agentName":"angeleye-dev","sessionId":"s1"}';
const USER_LINE =
  '{"type":"user","message":{"role":"user","content":"hi"},"uuid":"u1","timestamp":"2026-08-21T12:00:00.000Z"}';

describe('extractSessionTitle', () => {
  it('returns null when the transcript carries no title entry', () => {
    expect(extractSessionTitle([USER_LINE, AGENT_NAME])).toBeNull();
  });

  it('reads a user-chosen custom-title', () => {
    expect(extractSessionTitle([USER_LINE, CUSTOM_TITLE])).toEqual({
      title: 'angeleye-dev',
      source: 'custom-title',
    });
  });

  it('reads a model-generated ai-title — the type AngelEye used to ignore entirely', () => {
    expect(extractSessionTitle([USER_LINE, AI_TITLE])).toEqual({
      title: 'Transfer downloaded files between computers',
      source: 'ai-title',
    });
  });

  it('prefers the user-chosen title even when the ai-title was written LAST', () => {
    // This is the whole point of the precedence rule: /rename appends, and an
    // ai-title regenerated afterwards must not overwrite the user's choice.
    expect(extractSessionTitle([CUSTOM_TITLE, AI_TITLE])).toEqual({
      title: 'angeleye-dev',
      source: 'custom-title',
    });
  });

  it('prefers the user-chosen title when the ai-title came first', () => {
    expect(extractSessionTitle([AI_TITLE, CUSTOM_TITLE])).toEqual({
      title: 'angeleye-dev',
      source: 'custom-title',
    });
  });

  it('last wins within a kind — a second /rename supersedes the first', () => {
    const renamed = '{"type":"custom-title","customTitle":"angeleye-q2","sessionId":"s1"}';
    expect(extractSessionTitle([CUSTOM_TITLE, renamed])).toEqual({
      title: 'angeleye-q2',
      source: 'custom-title',
    });
  });

  it('last wins within ai-title too', () => {
    const later = '{"type":"ai-title","aiTitle":"Second guess","sessionId":"s1"}';
    expect(extractSessionTitle([AI_TITLE, later])).toEqual({
      title: 'Second guess',
      source: 'ai-title',
    });
  });

  it('skips malformed lines instead of throwing', () => {
    expect(extractSessionTitle(['{not json', '', CUSTOM_TITLE])).toEqual({
      title: 'angeleye-dev',
      source: 'custom-title',
    });
  });

  it('ignores a title entry whose value is not a string', () => {
    const bad = '{"type":"ai-title","aiTitle":null,"sessionId":"s1"}';
    expect(extractSessionTitle([bad])).toBeNull();
  });
});

describe('isRealPrompt', () => {
  const user = (content: unknown, isMeta = false) => ({
    type: 'user',
    isMeta,
    message: { content },
  });

  it('counts typed text and a typed skill', () => {
    expect(isRealPrompt(user('hi'))).toBe(true);
    expect(
      isRealPrompt(
        user(
          '<command-message>shot-list</command-message>\n<command-name>/shot-list</command-name>'
        )
      )
    ).toBe(true);
  });

  it("leaves out Claude Code's own commands, reminders, meta entries and tool results", () => {
    expect(isRealPrompt(user('<command-name>/clear</command-name>\n<command-message>clear'))).toBe(
      false
    );
    expect(isRealPrompt(user('<system-reminder>x</system-reminder>'))).toBe(false);
    expect(isRealPrompt(user('hi', true))).toBe(false);
    expect(isRealPrompt(user([{ type: 'tool_result' }]))).toBe(false);
  });
});

describe('backfillTranscripts', () => {
  const before = getDataDir();
  afterEach(() => {
    _setDataDir(before);
    delete process.env.ANGELEYE_SKIP_PROJECTS;
  });

  it('imports a session that only ran a skill, and never reads a skipped folder', async () => {
    const root = await mkdtemp(join(tmpdir(), 'angeleye-backfill-'));
    _setDataDir(join(root, 'data'));
    await initAngelEyeDirs();
    const line = (id: string) =>
      JSON.stringify({
        type: 'user',
        cwd: '/w/app',
        sessionId: id,
        timestamp: '2026-12-22T12:00:00.000Z',
        message: {
          content:
            '<command-message>shot-list</command-message>\n<command-name>/shot-list</command-name>',
        },
      });
    for (const [dir, id] of [
      ['-w-app', 'work'],
      ['-w-personal', 'personal'],
    ] as const) {
      await mkdir(join(root, 'projects', dir), { recursive: true });
      await writeFile(join(root, 'projects', dir, `${id}.jsonl`), line(id));
    }
    process.env.ANGELEYE_SKIP_PROJECTS = ' -w-personal, ';
    expect(skippedProjects()).toEqual(new Set(['-w-personal']));
    const result = await backfillTranscripts(join(root, 'projects'));
    expect(result).toMatchObject({ scanned: 1, imported: 1, skipped: 0 });
    expect(Object.keys(await readRegistry())).toEqual(['work']);
  });
});

// ── What counts as typed ─────────────────────────────────────────────────────
// Made-up text in the shapes a 2026-12-24 count of real transcripts found.

const REMINDER = '<system-reminder>\nmade-up context\n</system-reminder>';
const CAVEAT = '<local-command-caveat>Caveat: made up.</local-command-caveat>';
const CLEAR =
  '<command-name>/clear</command-name>\n <command-message>clear</command-message>\n <command-args></command-args>';
const STDOUT = '<local-command-stdout></local-command-stdout>';
const PASTED = '<pasted_content id="a1b2">\npasted words\n</pasted_content id="a1b2">';
const textBlock = (text: string) => ({ type: 'text', text });

/** [what it is, message content, stored prompt (null = no event), makes the session worth importing] */
const SHAPES: [string, unknown, string | null, boolean][] = [
  ['a plain string', 'hello there', 'hello there', true],
  ['a list of text blocks', [textBlock('one'), textBlock('two')], 'one\ntwo', true],
  ['an image beside text', [{ type: 'image' }, textBlock('look')], 'look', true],
  ['text behind a reminder', `${REMINDER}\n\nfix it`, 'fix it', true],
  ['text behind a reminder block', [textBlock(REMINDER), textBlock('fix it')], 'fix it', true],
  ['text before a reminder', `fix it\n${REMINDER}`, 'fix it', true],
  ['a paste', PASTED, PASTED, true],
  ['a paste behind a reminder', `${REMINDER}\n${PASTED}`, PASTED, true],
  ['text after /clear', `${CAVEAT}\n${CLEAR}\n${STDOUT}\nnext job`, 'next job', true],
  ['a paste after /clear', `${CAVEAT}\n${CLEAR}\n${STDOUT}\n${PASTED}`, PASTED, true],
  ['/clear alone', `${CAVEAT}\n${CLEAR}\n${STDOUT}`, '/clear', false],
  [
    'a typed skill',
    '<command-message>sesh:go</command-message>\n<command-name>/sesh:go</command-name>\n<command-args>now</command-args>',
    '/sesh:go now',
    true,
  ],
  ['a message from another tool', '<hc from="t1">ship it</hc>', '<hc from="t1">ship it</hc>', true],
  ['typed markup', '<div> is not centred', '<div> is not centred', true],
  ['a reminder alone', REMINDER, null, false],
  ['command output alone', STDOUT, null, false],
  ['an interrupt', [textBlock('[Request interrupted by user]')], null, false],
  ['a tool result', [{ type: 'tool_result', tool_use_id: 't', content: 'out' }], null, false],
  [
    'a task notification',
    '<task-notification>\n<task-id>x</task-id>\n</task-notification>',
    null,
    false,
  ],
  ['a teammate message', '<teammate-message teammate_id="lead">go</teammate-message>', null, false],
  ['a ! shell command', '<bash-input>ls</bash-input>', null, false],
  ['an unclosed harness tag', '<system-reminder>cut off', null, false],
  ['an empty list', [], null, false],
  ['two reminders after text', `go\n${REMINDER}\n${REMINDER}`, 'go', true],
];

async function importEntries(entries: Record<string, unknown>[]) {
  const dir = await mkdtemp(join(tmpdir(), 'ae-typed-'));
  _setDataDir(join(dir, 'data'));
  await initAngelEyeDirs();
  await mkdir(join(dir, 'projects', 'proj'), { recursive: true });
  const lines = entries.map((e) => JSON.stringify(e)).join('\n');
  await writeFile(join(dir, 'projects', 'proj', 's1.jsonl'), lines);
  const run = () => backfillTranscripts(join(dir, 'projects'));
  const prompts = async () => {
    const raw = await readFile(join(dir, 'data', 'sessions', 's1.jsonl'), 'utf-8').catch(() =>
      readFile(join(dir, 'data', 'sessions', 'session-s1.jsonl'), 'utf-8')
    );
    return raw
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l))
      .filter((e) => e.event === 'user_prompt')
      .map((e) => e.prompt as string);
  };
  return { run, prompts };
}

const user = (content: unknown, extra: Record<string, unknown> = {}) => ({
  type: 'user',
  cwd: '/tmp/made-up',
  message: { role: 'user', content },
  ...extra,
});

describe('what counts as typed', () => {
  const original = getDataDir();
  afterEach(() => _setDataDir(original));

  it.each(SHAPES)('%s', async (_name, content, stored, counts) => {
    expect(isRealPrompt(user(content))).toBe(counts);
    // A second, plain message gets the session imported, so the shape's own event shows
    const { run, prompts } = await importEntries([user(content), user('anchor')]);
    await run();
    expect(await prompts()).toEqual(stored === null ? ['anchor'] : [stored, 'anchor']);
  });

  it.each([
    ['a meta entry', { isMeta: true }],
    ['a compaction summary', { isCompactSummary: true }],
  ])('leaves out %s', async (_name, extra) => {
    expect(isRealPrompt(user('some words', extra))).toBe(false);
    const { run, prompts } = await importEntries([user('some words', extra), user('anchor')]);
    await run();
    expect(await prompts()).toEqual(['anchor']);
  });

  it('imports a session whose only message is behind a reminder, once', async () => {
    const { run, prompts } = await importEntries([user([textBlock(REMINDER), textBlock('only')])]);
    expect((await run()).imported).toBe(1);
    expect((await run()).imported).toBe(0);
    expect(await prompts()).toEqual(['only']);
  });

  it.each([
    ['an unclosed tag', '<system-reminder>' + 'x<'.repeat(2_500_000)],
    ['a tag that never ends', '<a ' + ' '.repeat(5_000_000)],
    ['thousands of blocks', REMINDER.repeat(90_000) + 'end'],
    ['thousands of trailing blocks', 'start' + REMINDER.repeat(90_000)],
    ['only opening tags', 'a' + '<system-reminder>'.repeat(300_000) + '</system-reminder>'],
  ])('handles 5 MB of %s quickly', (_name, text) => {
    const began = performance.now();
    expect(() => isRealPrompt(user(text))).not.toThrow();
    expect(performance.now() - began).toBeLessThan(1000);
  });
});

// ── Sessions the live hooks got to first ─────────────────────────────────────

describe('a session the hooks got to first', () => {
  const original = getDataDir();
  afterEach(() => _setDataDir(original));

  async function setUp(ids: string[]) {
    const dir = await mkdtemp(join(tmpdir(), 'ae-race-'));
    const data = join(dir, 'data');
    _setDataDir(data);
    await initAngelEyeDirs();
    await mkdir(join(dir, 'projects', 'proj'), { recursive: true });
    for (const id of ids) {
      await writeFile(join(dir, 'projects', 'proj', `${id}.jsonl`), JSON.stringify(user(id)));
    }
    const events = async (folder: string, id: string) =>
      (await readFile(join(data, folder, `session-${id}.jsonl`), 'utf-8').catch(() => ''))
        .split('\n')
        .filter(Boolean).length;
    return { data, events, run: () => backfillTranscripts(join(dir, 'projects')) };
  }

  const hookEvent = JSON.stringify({ event: 'user_prompt', source: 'hook', prompt: 'live' });

  it.each([
    ['with its first event', true],
    ['with no event yet', false],
  ])('keeps a row registered in the middle of an import, %s', async (_name, withEvent) => {
    const { data, events, run } = await setUp(['a-first', 'b-live']);
    const { writeEvent: real } =
      await vi.importActual<typeof import('./sessions.service.js')>('./sessions.service.js');
    // While the first session is being written, the hooks register the second
    vi.mocked(writeEvent).mockImplementationOnce(async (event) => {
      if (withEvent) await writeFile(join(data, 'sessions', 'session-b-live.jsonl'), hookEvent);
      await updateRegistry('b-live', { status: 'active', source: 'hook', tags: ['mine'] });
      await real(event);
    });

    const result = await run();

    expect((await readRegistry())['b-live']).toMatchObject({
      status: 'active',
      source: 'hook',
      tags: ['mine'],
    });
    expect(await events('sessions', 'b-live')).toBe(withEvent ? 1 : 0);
    expect(result).toMatchObject({ imported: 1, skipped: 1, errors: 0 });
  });

  it.each(['sessions', 'archive'])(
    'leaves alone a session with an event file in %s and no row',
    async (folder) => {
      const { data, events, run } = await setUp(['orphan']);
      await writeFile(join(data, folder, 'session-orphan.jsonl'), hookEvent);

      const result = await run();

      expect(await readRegistry()).toEqual({});
      expect(await events(folder, 'orphan')).toBe(1);
      expect(await events(folder === 'sessions' ? 'archive' : 'sessions', 'orphan')).toBe(0);
      expect(result).toMatchObject({ imported: 0, skipped: 1, errors: 0 });
    }
  );
});

// ── Repairing a missing event file ───────────────────────────────────────────

describe('repair of a session that already has a row', () => {
  const original = getDataDir();
  afterEach(() => _setDataDir(original));

  async function setUp() {
    const dir = await mkdtemp(join(tmpdir(), 'ae-repair-'));
    const data = join(dir, 'data');
    _setDataDir(data);
    await initAngelEyeDirs();
    await mkdir(join(dir, 'projects', 'proj'), { recursive: true });
    await writeFile(
      join(dir, 'projects', 'proj', 'known.jsonl'),
      [JSON.stringify(user('hi')), CUSTOM_TITLE].join('\n')
    );
    await updateRegistry('known', { status: 'ended', source: 'hook', name: null });
    return { data, run: () => backfillTranscripts(join(dir, 'projects')) };
  }

  it('leaves an archived session in the archive, and still names it', async () => {
    const { data, run } = await setUp();
    const archived = join(data, 'archive', 'session-known.jsonl');
    await writeFile(archived, '{"event":"session_start"}\n{"event":"stop"}\n');

    const result = await run();

    expect(await readdir(join(data, 'sessions'))).toEqual([]);
    expect(await readFile(archived, 'utf-8')).toBe('{"event":"session_start"}\n{"event":"stop"}\n');
    expect(result.repaired).toBe(0);
    expect((await readRegistry())['known']!.name).toBe('angeleye-dev');
  });

  it('still repairs a session with no event file anywhere', async () => {
    const { data, run } = await setUp();

    expect((await run()).repaired).toBe(1);
    expect(await readdir(join(data, 'sessions'))).toEqual(['session-known.jsonl']);
  });
});

// ── scripts/audits/importer-shortfall.ts ─────────────────────────────────────

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));

function shortfall(projects: string, data: string) {
  return promisify(execFile)(
    join(ROOT, 'node_modules/.bin/tsx'),
    ['scripts/audits/importer-shortfall.ts', '--projects', projects, '--data', data],
    { cwd: ROOT }
  );
}

async function fileStamps(dir: string): Promise<string[]> {
  const names = await readdir(dir, { recursive: true });
  return Promise.all(names.sort().map(async (n) => `${n} ${(await stat(join(dir, n))).mtimeMs}`));
}

describe('importer-shortfall', () => {
  it('prints what the old rule missed, and writes nothing', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ae-shortfall-'));
    const projects = join(dir, 'projects');
    const data = join(dir, 'data');
    await mkdir(join(projects, 'proj'), { recursive: true });
    await mkdir(join(data, 'sessions'), { recursive: true });
    const jsonl = (rows: unknown[]) => rows.map((r) => JSON.stringify(r)).join('\n');
    const session = (id: string, rows: unknown[]) =>
      writeFile(join(projects, 'proj', `${id}.jsonl`), jsonl(rows));
    const stored = (id: string, prompts: string[]) =>
      writeFile(
        join(data, 'sessions', `session-${id}.jsonl`),
        jsonl(prompts.map((prompt) => ({ event: 'user_prompt', prompt })))
      );

    // Stored from a transcript without its paste, and with a summary nobody typed
    const summary = user('summary of earlier work', { isCompactSummary: true });
    await session('imported', [user('plain'), user(PASTED), summary]);
    await stored('imported', ['plain', 'summary of earlier work']);
    // Left out whole by the old rule
    await session('missed', [user([textBlock(REMINDER), textBlock('only')])]);
    // Recorded live, one message short
    await session('live', [user('first'), user('second')]);
    await stored('live', ['first']);
    await session('empty', [user('meta words', { isMeta: true })]);
    await writeFile(
      join(data, 'registry.json'),
      JSON.stringify({ imported: { source: 'transcript' }, live: { source: 'hook' } })
    );

    const before = await fileStamps(data);
    const { stdout } = await shortfall(projects, data);

    expect(stdout.trim().split('\n')).toEqual([
      'session files read: 4',
      "too big to read whole, the importer can't import these: 0",
      'files with an unreadable line (the importer rejects these whole): 0',
      'sessions the importer would import, old rule: 2',
      'sessions the importer would import, new rule: 3',
      'messages, old rule: 4',
      'messages, new rule: 5',
      'compaction summaries the old rule counted as messages: 1',
      'new-rule sessions not in the registry: 1 (old rule would also import: 0)',
      'stored from a transcript: 1 sessions, 1 short, 1 messages missing (0 with no event file)',
      'recorded live by hooks (not the importer): 1 sessions, 1 short, 1 messages missing (0 with no event file)',
    ]);
    expect(await fileStamps(data)).toEqual(before);
  }, 60_000);

  it('counts a file too big to read whole, and goes on', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ae-shortfall-'));
    await mkdir(join(dir, 'projects', 'proj'), { recursive: true });
    const huge = join(dir, 'projects', 'proj', 'a-huge.jsonl');
    // Sparse: just over the longest string Node can hold, without using the disk
    await writeFile(huge, '');
    await truncate(huge, 537_000_000);
    await writeFile(join(dir, 'projects', 'proj', 'b-small.jsonl'), JSON.stringify(user('hi')));
    await writeFile(join(dir, 'registry.json'), '{}');

    const { stdout } = await shortfall(join(dir, 'projects'), dir);
    await rm(dir, { recursive: true });

    expect(stdout).toContain('session files read: 1\n');
    expect(stdout).toContain("too big to read whole, the importer can't import these: 1\n");
    expect(stdout).toContain('messages, new rule: 1\n');
  }, 60_000);

  it('fails, and creates nothing, when the data folder is not there', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ae-shortfall-'));
    await expect(shortfall(dir, join(dir, 'absent'))).rejects.toThrow(/registry\.json/);
    expect(await readdir(dir)).toEqual([]);
  }, 60_000);
});
