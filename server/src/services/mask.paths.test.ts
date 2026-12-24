/** No secret value reaches AngelEye's files, whichever way the text came in. Values are made up. */
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AngelEyeEvent } from '@appystack/shared';
import { logger } from '../config/logger.js';
import { errorHandler } from '../middleware/errorHandler.js';
import { createHooksRouter, drainHookQueue } from '../routes/hooks.js';
import { backfillTranscripts } from './backfill.service.js';
import {
  detectPiiFlags,
  extractTriggerArguments,
  findFirstRealPrompt,
} from './classifier.service.js';
import { appendEnrichmentPass } from './enrichment.service.js';
import { _setDataDir, initAngelEyeDirs, updateRegistry } from './registry.service.js';
import { repair } from './repair.service.js';
import { loadSession } from './session-events.js';
import { saveFinding, saveRun } from './watchers/store.js';

const V = 'FAKE' + '0123456789abcdef';
const SECRET = 'GH_TOKEN=' + V;
const MASKED = 'GH_TOKEN=[MASKED]';
const emit = vi.fn();

let root: string;
let dataDir: string;
let projectsDir: string;
let app: express.Express;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'angeleye-mask-test-'));
  dataDir = join(root, 'data');
  projectsDir = join(root, 'projects');
  await mkdir(join(projectsDir, '-made-up'), { recursive: true });
  _setDataDir(dataDir);
  await initAngelEyeDirs();
  emit.mockClear();
  app = express();
  app.use(express.json({ limit: '20mb' }));
  app.use(createHooksRouter({ emit } as never));
  app.use(errorHandler);
});

afterEach(async () => {
  vi.restoreAllMocks();
  await drainHookQueue();
  await rm(root, { recursive: true, force: true });
});

const hook = async (body: Record<string, unknown>) => {
  await request(app)
    .post(`/hooks/${String(body.hook_event_name)}`)
    .send({ session_id: 's', cwd: '/made/up', ...body })
    .expect(202);
  await drainHookQueue();
};

async function everything(dir = dataDir): Promise<string> {
  let out = '';
  for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
    if (entry.isFile()) out += await readFile(join(entry.parentPath, entry.name), 'utf-8');
  }
  return out;
}

const events = async () => (await loadSession('s'))?.events ?? [];

describe('the hook route', () => {
  it('stores and sends no value, from any field', async () => {
    await hook({
      hook_event_name: 'UserPromptSubmit',
      prompt: `/deploy ${SECRET} CONTROLWORD`,
      session_title: `title ${SECRET}`,
    });
    await hook({
      hook_event_name: 'PostToolUse',
      tool_name: 'Bash',
      tool_input: { command: `${SECRET} node t.js` },
      tool_response: { stdout: SECRET, nested: { token: V } },
      extra_new_field: { note: SECRET },
    });
    await hook({
      hook_event_name: 'PostToolUseFailure',
      tool_name: 'Bash',
      tool_input: { command: SECRET },
      error: `Exit code 1\n${SECRET}`,
    });
    await hook({ hook_event_name: 'Stop', last_assistant_message: `done, ${SECRET}` });
    await hook({ hook_event_name: 'Notification', message: SECRET });
    await hook({ hook_event_name: 'SessionEnd', reason: 'other' });

    const all = await everything();
    // the watchers leave a flagged session alone, as they did when the value was stored
    expect(detectPiiFlags(await events())).toContain('masked_secret');
    expect(all).not.toContain(V);
    expect(all).toContain('CONTROLWORD');
    expect(all).toContain(MASKED);
    expect(JSON.stringify(emit.mock.calls)).not.toContain(V);
  });

  it('masks before it cuts', async () => {
    const tail = ' ghp_' + V + 'abcd';
    const part = ('ghp_' + V).slice(0, 14);
    await hook({
      hook_event_name: 'PostToolUse',
      tool_name: 'Bash',
      tool_input: { command: 'a'.repeat(285) + tail },
      tool_response: { stdout: 'b'.repeat(1985) + tail },
      note: 'c'.repeat(485) + tail,
    });
    await hook({ hook_event_name: 'UserPromptSubmit', prompt: 'd'.repeat(185) + tail });
    expect(await everything()).not.toContain(part.slice(4));
  });

  it('hashes the masked input, so a short value cannot be guessed from the hash', async () => {
    const tool_input = { command: SECRET };
    await hook({ hook_event_name: 'PostToolUseFailure', tool_name: 'Bash', tool_input });
    const [event] = await events();
    const sha = (v: unknown) =>
      createHash('sha1').update(JSON.stringify(v)).digest('hex').slice(0, 12);
    expect(event?.input_hash).toBe(sha({ command: MASKED }));
  });

  it('keeps the event, blanked, when masking throws', async () => {
    const log = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    const depth = 200_000;
    const body =
      `{"hook_event_name":"PostToolUse","session_id":"s","tool_name":"Bash",` +
      `"tool_input":{"command":"${SECRET}"},"tool_response":${'['.repeat(depth)}"${SECRET}"${']'.repeat(depth)}}`;
    await request(app)
      .post('/hooks/PostToolUse')
      .set('content-type', 'application/json')
      .send(body)
      .expect(202);
    await drainHookQueue();
    const [event] = await events();
    expect(event).toMatchObject({ event: 'tool_use', tool: 'Bash' });
    expect(event?.tool_response).toBe('[could not be masked]');
    expect(await everything()).not.toContain(V);
    expect(log).toHaveBeenCalled();
    expect(JSON.stringify(log.mock.calls)).not.toContain(V);
  });

  it('does not log the body of a post it cannot read', async () => {
    const log = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    await request(app)
      .post('/hooks/Stop')
      .set('content-type', 'application/json')
      .send(`{"last_assistant_message":"${SECRET}"`);
    expect(log).toHaveBeenCalled();
    const logged = log.mock.calls.map((c) =>
      JSON.stringify(c, (_k, v) => (v instanceof Error ? { ...v, m: v.message, s: v.stack } : v))
    );
    expect(logged.join('')).not.toContain(V);
  });
});

describe('text copied out of events stored before this change', () => {
  const old: AngelEyeEvent[] = [
    {
      id: '1',
      session_id: 's',
      ts: '2026-01-01T00:00:00.000Z',
      source: 'hook',
      event: 'user_prompt',
      prompt: `/go ${'e'.repeat(30)} ${SECRET}`,
    },
  ];

  it('is masked before the classifier cuts it', () => {
    expect(findFirstRealPrompt(old)).not.toContain(V.slice(0, 8));
    expect(extractTriggerArguments(old)).not.toContain(V.slice(0, 4));
  });

  it('is masked in the registry, watcher files and enrichments', async () => {
    await updateRegistry('s', { name: SECRET, first_real_prompt: SECRET });
    await saveFinding({ id: 'f', ts: old[0]!.ts, evidence: SECRET, summary: SECRET } as never);
    await saveRun({ ts: old[0]!.ts, error: SECRET } as never);
    await appendEnrichmentPass('s', {
      version: 1,
      enriched_at: old[0]!.ts,
      model: 'm',
      changes: {},
      notes: SECRET,
    });
    expect(await everything()).not.toContain(V);
  });
});

// ── The importer and the repair match by text ────────────────────────────────

const at = (second: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, second)).toISOString();
const said = (uuid: string, second: number, text: string) => ({
  type: 'user',
  uuid,
  timestamp: at(second),
  cwd: '/made/up',
  message: { role: 'user', content: text },
});
const row = (id: string, second: number, prompt: string, source = 'hook') => ({
  id,
  session_id: 's',
  ts: at(second),
  source,
  event: 'user_prompt',
  prompt,
});
const jsonl = (rows: object[]) => rows.map((r) => JSON.stringify(r) + '\n').join('');
const file = (kind: 'archive' | 'sessions') => join(dataDir, kind, 'session-s.jsonl');
const bytes = async () =>
  Promise.all((['archive', 'sessions'] as const).map((k) => readFile(file(k)).catch(() => null)));
const shown = async () => (await events()).map((e) => e.prompt);

const FIRST = `use ${SECRET} now`;
const FIRST_MASKED = `use ${MASKED} now`;
const OTHER = `and MY_API_KEY=${V} too`;
const OTHER_MASKED = 'and MY_API_KEY=[MASKED] too';

/** Stored files, and the prompts the raw transcript holds. */
const CASES = [
  {
    name: 'stored unmasked, transcript unmasked',
    archive: [row('p1', 18, FIRST)],
    sessions: [] as object[],
    typed: [FIRST],
  },
  {
    name: 'stored masked, transcript unmasked',
    archive: [row('p1', 18, FIRST_MASKED)],
    sessions: [],
    typed: [FIRST],
  },
  {
    name: 'a session with both kinds',
    archive: [row('p1', 18, FIRST), row('p2', 58, OTHER_MASKED)],
    sessions: [],
    typed: [FIRST, OTHER],
  },
  {
    name: 'a session split over sessions/ and archive/',
    archive: [row('p1', 18, FIRST)],
    // the importer's masked copy of the archived row, and one row written after a resume
    sessions: [row('c1', 0, FIRST_MASKED, 'transcript'), row('p2', 58, OTHER_MASKED)],
    typed: [FIRST, OTHER],
  },
];

const masked = (s: string | undefined) => s?.split(V).join('[MASKED]');

describe.each(CASES)('matching: $name', ({ archive, sessions, typed }) => {
  async function setUp(missing: boolean) {
    await writeFile(join(dataDir, 'registry.json'), JSON.stringify({ s: {} }));
    await writeFile(file('archive'), jsonl(archive));
    if (sessions.length) {
      await writeFile(file('sessions'), jsonl(sessions));
      // older than the repair's hour, or it is left alone as active
      await utimes(file('sessions'), new Date(at(60)), new Date(at(60)));
    }
    // Each typed prompt is well before its stored row. The missing one comes first and is near the
    // first row, so by time alone it would take that row and the stored prompt would be added again.
    const raw = typed.map((t, i) => said(`u${i}`, i * 40, t));
    if (missing) raw.unshift(said('new', -10, 'a later question'));
    await writeFile(join(projectsDir, '-made-up', 's.jsonl'), jsonl(raw));
  }
  const run = () => repair({ dataDir, projectsDir, write: true });

  it('adds nothing and shows nothing twice, run twice', async () => {
    await setUp(false);
    const before = await bytes();
    for (let i = 0; i < 2; i++) {
      expect(await run()).toMatchObject({ added: { events: 0 }, skippedActive: 0 });
      await backfillTranscripts(projectsDir);
      expect(await bytes()).toEqual(before);
      expect((await shown()).map(masked)).toEqual(typed.map(masked));
    }
  });

  it('puts back only what is missing, once', async () => {
    await setUp(true);
    expect((await run()).added.events).toBe(1);
    const after = await bytes();
    expect((await shown()).map(masked).sort()).toEqual(
      [...typed, 'a later question'].map(masked).sort()
    );
    expect((await run()).added.events).toBe(0);
    expect(await bytes()).toEqual(after);
  });
});

describe('the joined view', () => {
  it('gives a masked copy to its unmasked row, not to a nearer one', async () => {
    await writeFile(
      file('archive'),
      jsonl([row('x', 1, 'another question'), row('p1', 18, FIRST)])
    );
    await writeFile(
      file('sessions'),
      jsonl([
        row('c1', 0, FIRST_MASKED, 'transcript'),
        row('c2', -58, 'another question', 'transcript'),
      ])
    );
    expect((await events()).map((e) => e.id)).toEqual(['x', 'p1']);
  });
});

describe('the importer', () => {
  it('stores a new session masked, and adds nothing the second time', async () => {
    await writeFile(
      join(projectsDir, '-made-up', 's.jsonl'),
      jsonl([said('u', 0, FIRST), { type: 'custom-title', customTitle: SECRET }])
    );
    expect((await backfillTranscripts(projectsDir)).imported).toBe(1);
    expect(await everything()).not.toContain(V);
    const before = await bytes();
    await backfillTranscripts(projectsDir);
    expect((await repair({ dataDir, projectsDir, write: true })).added.events).toBe(0);
    expect(await bytes()).toEqual(before);
  });

  it('leaves a stored file holding an old value byte for byte', async () => {
    await writeFile(join(dataDir, 'registry.json'), JSON.stringify({ s: {} }));
    const stored = jsonl([row('p1', 0, FIRST)]) + '  {"torn';
    await writeFile(file('archive'), stored);
    await writeFile(join(projectsDir, '-made-up', 's.jsonl'), jsonl([said('u', 0, FIRST)]));
    await initAngelEyeDirs();
    await backfillTranscripts(projectsDir);
    await repair({ dataDir, projectsDir, write: true });
    expect(await readFile(file('archive'), 'utf-8')).toBe(stored);
  });
});
