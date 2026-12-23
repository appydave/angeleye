// The live app, parsers and all. index.ts does not listen under vitest.
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { app } from './index.js';
import { _setDataDir, initAngelEyeDirs } from './services/registry.service.js';
import { drainHookQueue } from './routes/hooks.js';

const MB = 1024 * 1024;
const realHome = process.env.HOME;
let dir: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'angeleye-body-'));
  process.env.HOME = dir;
  _setDataDir(join(dir, 'data'));
  await initAngelEyeDirs();
});

afterAll(async () => {
  await drainHookQueue();
  process.env.HOME = realHome;
  await rm(dir, { recursive: true, force: true });
});

const event = (sessionId: string, size: number) => ({
  hook_event_name: 'PostToolUse',
  session_id: sessionId,
  tool_name: 'Read',
  tool_input: { file_path: '/made/up/file' },
  tool_response: { content: 'x'.repeat(size) },
});

async function storedLines(sessionId: string): Promise<string[]> {
  await drainHookQueue();
  const raw = await readFile(join(dir, 'data', 'sessions', `session-${sessionId}.jsonl`), 'utf-8');
  return raw.split('\n').filter(Boolean);
}

describe('request body limits', () => {
  it('accepts a 1 MB hook event and stores a small line', async () => {
    const res = await request(app).post('/hooks/PostToolUse').send(event('made-up-big', MB));
    expect(res.status).toBe(202);
    const lines = await storedLines('made-up-big');
    expect(lines).toHaveLength(1);
    expect(Buffer.byteLength(lines[0])).toBeLessThan(10 * 1024);
  });

  it('still refuses the same body on a route that is not a hook', async () => {
    const res = await request(app).post('/api/affinity-groups').send(event('made-up-other', MB));
    // 500, not 413: the error handler turns every parser error into 500.
    expect(res.status).toBe(500);
  });

  it('refuses a hook event over 20 MB and takes the next one', async () => {
    const res = await request(app)
      .post('/hooks/PostToolUse')
      .send(event('made-up-huge', 21 * MB));
    expect(res.status).toBe(500);
    await expect(storedLines('made-up-huge')).rejects.toThrow();

    const next = await request(app).post('/hooks/PostToolUse').send(event('made-up-next', 10));
    expect(next.status).toBe(202);
    expect(await storedLines('made-up-next')).toHaveLength(1);
  });
});
