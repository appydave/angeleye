/**
 * The real server, on its own port and data folder: no made-up value sent through the hook may be in
 * any file it wrote. It starts in an empty folder, so that no `.env` can give it the live app's port
 * (startup kills whatever listens there), and with HOME inside it, which is where its data goes.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const serverDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const tsx = join(serverDir, '..', 'node_modules', '.bin', 'tsx');

const made = (n: string) => 'FAKE' + `${n}123456789abcdef`;
const PROMPT = made('1');
const COMMAND = made('2');
const RESULT = made('3');

let root: string;
let server: ChildProcess;
let url: string;

async function freePort(): Promise<number> {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address() as { port: number };
  probe.close();
  return port;
}

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'angeleye-mask-e2e-'));
  await mkdir(join(root, 'cwd'));
  const port = await freePort();
  url = `http://127.0.0.1:${port}`;
  server = spawn(tsx, [join(serverDir, 'src', 'index.ts')], {
    cwd: join(root, 'cwd'),
    env: { PATH: process.env.PATH, HOME: root, PORT: String(port), NODE_ENV: 'development' },
    stdio: 'ignore',
  });
  for (let i = 0; i < 200; i++) {
    if ((await fetch(`${url}/health`).catch(() => null))?.ok) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not start');
}, 30_000);

afterAll(async () => {
  if (server.exitCode === null) {
    server.kill('SIGTERM');
    await once(server, 'exit');
  }
  await rm(root, { recursive: true, force: true });
});

const hook = async (name: string, body: object) => {
  const res = await fetch(`${url}/hooks/${name}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ hook_event_name: name, session_id: 'e2e', cwd: '/made/up', ...body }),
  });
  expect(res.status).toBe(202);
};

const found = (text: string) =>
  spawnSync('grep', ['-r', '-l', '-F', text, join(root, '.claude', 'angeleye')], {
    encoding: 'utf-8',
  }).stdout.trim();

describe('the real server', () => {
  it('writes the control word and none of the values', async () => {
    await hook('SessionStart', {});
    await hook('UserPromptSubmit', { prompt: `CONTROLWORD GH_TOKEN=${PROMPT}` });
    await hook('PostToolUse', {
      tool_name: 'Bash',
      tool_input: { command: `API_KEY=${COMMAND} node t.js` },
      tool_response: { stdout: `"client_secret": "${RESULT}"`, stderr: '' },
    });
    await hook('Stop', { last_assistant_message: 'done' });
    await hook('SessionEnd', { reason: 'other' });
    await fetch(`${url}/hooks/drain`);

    expect(found('CONTROLWORD')).toContain('session-e2e.jsonl');
    expect(found('GH_TOKEN=[MASKED]')).not.toBe('');
    for (const value of [PROMPT, COMMAND, RESULT]) expect(found(value)).toBe('');
  }, 30_000);
});
