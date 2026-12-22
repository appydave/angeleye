import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, it, expect } from 'vitest';
import {
  backfillTranscripts,
  extractSessionTitle,
  isRealPrompt,
  skippedProjects,
} from './backfill.service.js';
import { _setDataDir, getDataDir, initAngelEyeDirs, readRegistry } from './registry.service.js';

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
