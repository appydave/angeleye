import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { backfillTranscripts } from './backfill.service.js';
import { _setDataDir, initAngelEyeDirs } from './registry.service.js';
import { getSessionEvents } from './sessions.service.js';

let root: string;

const at = (second: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, second)).toISOString();
const said = (uuid: string, second: number, content: string) => ({
  type: 'user',
  uuid,
  timestamp: at(second),
  cwd: '/made/up',
  message: { role: 'user', content },
});
const queued = (uuid: string, second: number, prompt: unknown, extra: object = {}) => ({
  type: 'attachment',
  uuid,
  timestamp: at(second),
  cwd: '/made/up',
  attachment: {
    type: 'queued_command',
    commandMode: 'prompt',
    origin: { kind: 'human' },
    prompt,
    ...extra,
  },
});

async function imported(...entries: object[]): Promise<string[]> {
  await writeFile(
    join(root, 'projects', '-made-up', 's.jsonl'),
    entries.map((e) => JSON.stringify(e)).join('\n') + '\n'
  );
  await backfillTranscripts(join(root, 'projects'));
  return (await getSessionEvents('s')).flatMap((e) => e.prompt ?? []);
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'angeleye-queued-test-'));
  await mkdir(join(root, 'projects', '-made-up'), { recursive: true });
  _setDataDir(join(root, 'data'));
  await initAngelEyeDirs();
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('messages typed while Claude is busy', () => {
  it('are imported in their place, pasted and block content included', async () => {
    expect(
      await imported(
        said('u1', 0, 'first'),
        queued('q1', 10, 'typed while busy'),
        queued('q2', 20, [{ type: 'text', text: 'typed with a picture' }]),
        queued('q3', 30, '<pasted_content>pasted</pasted_content>')
      )
    ).toEqual([
      'first',
      'typed while busy',
      'typed with a picture',
      '<pasted_content>pasted</pasted_content>',
    ]);
  });

  it('leaves out machine text: notifications, other agents, reminders alone', async () => {
    expect(
      await imported(
        said('u1', 0, 'first'),
        queued('q1', 10, '<task-notification>done</task-notification>', {
          commandMode: 'task-notification',
          origin: { kind: 'task-notification' },
        }),
        queued('q2', 20, 'from another agent', { origin: { kind: 'peer' }, isMeta: true }),
        queued('q3', 30, 'no origin at all', { origin: undefined }),
        queued('q4', 40, '<system-reminder>note</system-reminder>')
      )
    ).toEqual(['first']);
  });

  it('is counted once when the file also has it as an ordinary entry', async () => {
    expect(
      await imported(
        said('u1', 0, 'first'),
        queued('q1', 10, 'twice recorded'),
        said('u2', 12, 'twice recorded'),
        queued('q2', 900, 'twice recorded')
      )
    ).toEqual(['first', 'twice recorded', 'twice recorded']);
  });

  it('does not bring a stored session in again', async () => {
    await imported(said('u1', 0, 'first'));
    expect(await imported(said('u1', 0, 'first'), queued('q1', 10, 'later'))).toEqual(['first']);
  });
});
