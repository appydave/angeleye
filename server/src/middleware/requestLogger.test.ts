import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { requestLogger } from './requestLogger.js';

function buildApp() {
  const app = express();
  app.use(requestLogger);
  app.get('/ok', (_req, res) => {
    res.json({ ok: true });
  });
  app.get('/client-error', (_req, res) => {
    res.status(404).json({ error: 'not found' });
  });
  app.get('/server-error', (_req, res) => {
    res.status(500).json({ error: 'crash' });
  });
  app.get('/redirect', (_req, res) => {
    res.status(301).redirect('/ok');
  });
  return app;
}

describe('requestLogger middleware', () => {
  it('allows a successful request to pass through', async () => {
    const res = await request(buildApp()).get('/ok');
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
  });

  it('does not block 4xx responses', async () => {
    const res = await request(buildApp()).get('/client-error');
    expect(res.status).toBe(404);
  });

  it('does not block 5xx responses', async () => {
    const res = await request(buildApp()).get('/server-error');
    expect(res.status).toBe(500);
  });
});

describe('requestLogger customLogLevel', () => {
  // Request lines are written by pino-http's own child of the app logger.
  let info: ReturnType<typeof vi.spyOn>;
  let warn: ReturnType<typeof vi.spyOn>;
  let error: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    info = vi.spyOn(requestLogger.logger, 'info');
    warn = vi.spyOn(requestLogger.logger, 'warn');
    error = vi.spyOn(requestLogger.logger, 'error');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    ['2xx', '/ok', 'info'],
    ['3xx', '/redirect', 'info'],
    ['4xx', '/client-error', 'warn'],
    ['5xx', '/server-error', 'error'],
  ])('logs %s responses at the right level', async (_name, path, level) => {
    await request(buildApp()).get(path).redirects(0);
    expect(info).toHaveBeenCalledTimes(level === 'info' ? 1 : 0);
    expect(warn).toHaveBeenCalledTimes(level === 'warn' ? 1 : 0);
    expect(error).toHaveBeenCalledTimes(level === 'error' ? 1 : 0);
  });
});

describe.each(['development', 'production'])('requestLogger output (%s)', (nodeEnv) => {
  // A separate process, because the pretty form is written by a worker thread straight to stdout.
  async function output(route: string): Promise<string[]> {
    const dir = await mkdtemp(join(tmpdir(), 'angeleye-log-'));
    try {
      const cwd = join(dir, 'server'); // env.ts reads ../.env: there is none here
      await mkdir(cwd);
      const require = createRequire(import.meta.url);
      const { stdout } = await promisify(execFile)(
        process.execPath,
        [
          '--import',
          require.resolve('tsx'),
          fileURLToPath(new URL('../test/fixtures/log-one-request.ts', import.meta.url)),
          route,
        ],
        { cwd, env: { PATH: process.env.PATH, NODE_ENV: nodeEnv } }
      );
      // eslint-disable-next-line no-control-regex
      const plain = stdout.replace(/\u001b\[[0-9;]*m/g, '');
      return plain.split('\n').filter((l) => l.trim() !== '');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  const requestLines = (lines: string[]) => lines.filter((l) => /GET \/api\/thing/.test(l));

  it('writes exactly one line, with no headers and no query string', async () => {
    const lines = await output('ok');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/GET \/api\/thing\/ok 200 \d+ms/);
    expect(lines[0]).not.toMatch(
      /headers|x-made-up-header|made-up-value|user-agent|accept|"host"|secret/i
    );
  });

  it('writes one line for a 500 that has no error behind it', async () => {
    const lines = await output('refused');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/GET \/api\/thing\/refused 500 \d+ms/);
  });

  it('still logs a thrown error with its stack', async () => {
    const lines = await output('boom');
    expect(requestLines(lines)).toHaveLength(1);
    expect(lines.join('\n')).toMatch(/made-up failure/);
    expect(lines.join('\n')).toMatch(/at .*log-one-request\.ts/);
    expect(lines.join('\n')).not.toMatch(/made-up-header/);
  });
});
