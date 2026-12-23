/**
 * The holder against the real server, on spare ports with a temporary HOME. The live app, port and
 * data folder are never touched.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';

const ROOT = resolve(fileURLToPath(import.meta.url), '../../../..');
const TSX = join(ROOT, 'node_modules/.bin/tsx');
const HOLDER = join(ROOT, 'scripts/hold-hooks.ts');
const REPAIR = join(ROOT, 'scripts/repair-sessions.ts');
const SESSION = 'e2e-session';

let home: string;
let data: string;
let port: number;
let env: NodeJS.ProcessEnv;
const running: ChildProcess[] = [];
const clients: (() => Promise<void>)[] = [];

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

const freePort = () =>
  new Promise<number>((done) => {
    const server = createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number };
      server.close(() => done(port));
    });
  });

function start(command: string, args: string[], cwd = ROOT) {
  const child = spawn(command, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
  running.push(child);
  let output = '';
  child.stdout!.on('data', (d) => (output += d));
  child.stderr!.on('data', (d) => (output += d));
  const ended = new Promise<number | null>((done) => child.on('close', (code) => done(code)));
  return { child, ended, output: () => output };
}

async function until(check: () => unknown, what: string, ms = 30_000) {
  const end = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await sleep(20);
  }
}

const healthy = () =>
  fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(500) })
    .then((r) => r.ok)
    .catch(() => false);

/** The server writes its pid, so that a wrapped command can stop it. */
// It runs from a folder under the temporary HOME: the server reads `../.env` with override, and the
// .env of the checkout would send it to the real port
const serverScript = () => `
cd '${join(home, 'run/server')}'
TSX_TSCONFIG_PATH='${join(ROOT, 'server/tsconfig.json')}' nohup '${process.execPath}' --import '${join(ROOT, 'node_modules/tsx/dist/loader.mjs')}' '${join(ROOT, 'server/src/index.ts')}' >>'${join(home, 'server.log')}' 2>&1 &
echo $! > '${join(home, 'server.pid')}'
`;
const restartScript = () => `
old=$(cat '${join(home, 'server.pid')}')
kill $old
while kill -0 $old 2>/dev/null; do sleep 0.05; done
sleep 0.5
${serverScript()}`;

async function startServer() {
  await start('bash', ['-c', serverScript()]).ended;
  await until(healthy, 'the server');
  // Only ever post to the server this test started, on its own port and folder
  await until(
    () => readFileSync(join(home, 'server.log'), 'utf-8').includes(`localhost:${port} `),
    'the port in the server log'
  );
  expect(existsSync(join(data, 'registry.json'))).toBe(true);
}

/** Posts numbered prompts as a hook does, one every 20 ms, until stopped. */
function client() {
  const posted: number[] = [];
  let on = true;
  const done = (async () => {
    while (on) {
      const n = posted.length;
      posted.push(Date.now());
      const body = JSON.stringify({ session_id: SESSION, prompt: `number ${n}` });
      const curl = start('curl', [
        ...['-s', '--max-time', '1', '-H', 'Content-Type: application/json', '-d', body],
        `http://localhost:${port}/hooks/UserPromptSubmit`,
      ]);
      await curl.ended;
      running.splice(running.indexOf(curl.child), 1);
      await sleep(Math.max(0, posted[n]! + 20 - Date.now()));
    }
  })();
  const stop = () => {
    on = false;
    return done;
  };
  clients.push(stop);
  return { posted, stop };
}

const lines = async (path: string) =>
  (await readFile(path, 'utf-8').catch(() => ''))
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Record<string, string>);

const storedNumbers = async () =>
  (await lines(join(data, 'sessions', `session-${SESSION}.jsonl`))).flatMap((e) =>
    e.prompt?.startsWith('number ') ? [{ n: Number(e.prompt.slice(7)), at: Date.parse(e.ts!) }] : []
  );

const drained = () => fetch(`http://127.0.0.1:${port}/hooks/drain`).then((r) => r.ok);

/** `wait`: how long it waits for a server afterwards. */
let wait = '30';
/** Run as one node process, so a kill reaches the holder itself and not a launcher above it. */
const holdHooks = (...args: string[]) =>
  start(process.execPath, ['--import', 'tsx', HOLDER, '--port', String(port), ...args]);
const holder = (...command: string[]) => holdHooks('--wait', wait, '--', ...command);

/** A session with one lost prompt for the repair to put back. */
async function lostPrompt() {
  const ts = '2026-01-01T00:00:00.000Z';
  await writeFile(join(data, 'registry.json'), JSON.stringify({ [SESSION]: { source: 'hook' } }));
  await mkdir(join(home, '.claude/projects/-made-up'), { recursive: true });
  await writeFile(
    join(home, '.claude/projects/-made-up', `${SESSION}.jsonl`),
    JSON.stringify({
      type: 'user',
      uuid: 'u1',
      timestamp: ts,
      message: { role: 'user', content: 'made-up lost prompt' },
    }) + '\n'
  );
  await writeFile(
    join(data, 'event-index.tsv'),
    [SESSION, ts, 'user_prompt', '', 'lost-id'].join('\t') + '\n'
  );
}

/** Make the session look idle, then become the repair: it skips a session used in the last hour. */
const repairCommand = () => [
  'bash',
  '-c',
  `touch -t 202601010000 '${join(data, 'sessions', `session-${SESSION}.jsonl`)}' && ` +
    `exec '${TSX}' '${REPAIR}' --data '${data}' --live --write`,
];

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'angeleye-hold-test-'));
  data = join(home, '.claude/angeleye');
  port = await freePort();
  wait = '30';
  env = { ...process.env, HOME: home, PORT: String(port), HOST: '127.0.0.1' };
  env.NODE_ENV = 'development';
  for (const key of Object.keys(env)) if (key.startsWith('VITEST')) delete env[key];
  delete env.DATA_DIR;
  delete env.ANGELEYE_HOLD_PORT;
  await mkdir(data, { recursive: true });
  await mkdir(join(home, 'run/server'), { recursive: true });
});

afterEach(async () => {
  for (const stop of clients.splice(0)) await stop();
  for (const child of running.splice(0)) if (child.exitCode === null) child.kill('SIGKILL');
  try {
    process.kill(Number(readFileSync(join(home, 'server.pid'), 'utf-8')), 'SIGKILL');
  } catch {
    // no server, or already gone
  }
  await rm(home, { recursive: true, force: true });
});

describe('restart and repair while hooks keep arriving', () => {
  it('with the holder, stores every event once, in order, at the time it was posted', async () => {
    await lostPrompt();
    // With no event file the start-up import would put the prompt back itself
    await mkdir(join(data, 'sessions'));
    await writeFile(
      join(data, 'sessions', `session-${SESSION}.jsonl`),
      JSON.stringify({
        id: 'first',
        session_id: SESSION,
        ts: '2026-01-01T00:00:01.000Z',
        source: 'hook',
        event: 'stop',
      }) + '\n'
    );
    await startServer();
    const posting = client();
    await sleep(500);

    const restart = holder('bash', '-c', restartScript());
    expect(await restart.ended, restart.output()).toBe(0);
    await sleep(300);
    const repairing = holder(...repairCommand());
    expect(await repairing.ended, repairing.output()).toBe(0);
    expect(repairing.output()).toContain('"touched": 1');
    expect(repairing.output()).not.toContain('number ');
    await sleep(500);
    await posting.stop();
    await drained();

    const stored = await storedNumbers();
    expect(stored.map((s) => s.n)).toEqual(posting.posted.map((_, n) => n));
    const late = stored.filter((s) => Math.abs(s.at - posting.posted[s.n]!) > 1000);
    expect(late).toEqual([]);
    const file = await readFile(join(data, 'sessions', `session-${SESSION}.jsonl`), 'utf-8');
    expect(file).toContain('made-up lost prompt');
    expect(await readdir(join(home, '.claude/angeleye-hold'))).toEqual([]);
    const caught = [restart, repairing].map((r) => /caught (\d+)/.exec(r.output())![1]);
    console.log(`posted ${posting.posted.length}, held ${caught.join(' + ')}, lost 0`);
  }, 60_000);

  it('without the holder, loses events over the same restart', async () => {
    await startServer();
    const posting = client();
    await sleep(500);
    await start('bash', ['-c', restartScript()]).ended;
    await until(healthy, 'the server again');
    await sleep(500);
    await posting.stop();
    await drained();

    const lost = posting.posted.length - (await storedNumbers()).length;
    console.log(`without the holder: posted ${posting.posted.length}, lost ${lost}`);
    expect(lost).toBeGreaterThan(0);
  }, 60_000);
});

describe('holder stopped part way', () => {
  it('--replay sends the rest, none missing and none doubled', async () => {
    const total = 400;
    await startServer();
    // Hold while the server is down, post a batch, then bring the server back
    const go = join(home, 'go');
    const held = holder(
      'bash',
      '-c',
      `old=$(cat '${join(home, 'server.pid')}'); kill $old; while kill -0 $old 2>/dev/null; do sleep 0.05; done
       touch '${join(home, 'down')}'; while [ ! -e '${go}' ]; do sleep 0.05; done; ${serverScript()}`
    );
    await until(() => existsSync(join(home, 'down')), 'the server to stop');
    for (let n = 0; n < total; n++) {
      const res = await fetch(`http://[::1]:${port}/hooks/UserPromptSubmit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ session_id: SESSION, prompt: `number ${n}` }),
      });
      expect(res.status).toBe(202);
    }
    const folder = join(home, '.claude/angeleye-hold');
    const [name] = await readdir(folder);
    const file = join(folder, name!);
    const marks = () => {
      if (!existsSync(file)) throw new Error(`the holder finished first: ${held.output()}`);
      return readFileSync(file, 'utf-8').split('{"sent":').length - 1;
    };
    writeFileSync(go, '');
    // The pass takes a fraction of a second, so watch without yielding and kill at once
    const end = Date.now() + 30_000;
    while (marks() < 20 && Date.now() < end);
    held.child.kill('SIGKILL');
    await held.ended;
    const passed = marks();
    expect(passed).toBeLessThan(total);

    // As if it died between the server's answer and the note of it
    const text = readFileSync(file, 'utf-8');
    writeFileSync(file, text.slice(0, text.lastIndexOf('{"sent":')));
    await until(healthy, 'the server again');
    const replay = holdHooks('--replay', file);
    expect(await replay.ended, replay.output()).toBe(0);
    await drained();

    expect((await storedNumbers()).map((s) => s.n)).toEqual([...Array(total).keys()]);
    expect(existsSync(file)).toBe(false);
    console.log(`killed after ${passed} of ${total}; replayed the rest`);
  }, 60_000);

  it('keeps the posts, and says so, when no server comes back', async () => {
    wait = '1';
    const held = holder('sleep', '2');
    await sleep(2000);
    const res = await fetch(`http://[::1]:${port}/hooks/Stop`, { method: 'POST', body: '{}' });
    expect(res.status).toBe(202);
    // A health check must not take the holder for the app
    await expect(fetch(`http://[::1]:${port}/health`)).rejects.toThrow();
    expect(await held.ended, held.output()).toBe(75);
    expect(held.output()).toContain('caught 1, passed on 0, left 1');
    const folder = join(home, '.claude/angeleye-hold');
    const [name] = await readdir(folder);
    expect((await stat(join(folder, name!))).mode & 0o777).toBe(0o600);
    expect((await stat(folder)).mode & 0o777).toBe(0o700);
  }, 30_000);

  // The server running before this change: no drain route. In production mode it answers with the page
  it.each([404, 200])(
    'runs the command under an older server that answers %i, and sends it nothing',
    async (status) => {
      wait = '1';
      let posts = 0;
      const old = createHttpServer((req, res) => {
        if (req.method === 'POST') posts++;
        res.writeHead(req.url === '/health' ? 200 : status).end('<html></html>');
      });
      await new Promise<void>((done) => old.listen(port, '127.0.0.1', done));
      const held = holder('sh', '-c', 'echo ran-it; sleep 1');
      await sleep(1000);
      await fetch(`http://[::1]:${port}/hooks/Stop`, { method: 'POST', body: '{}' });
      expect(await held.ended, held.output()).toBe(75);
      expect(held.output()).toContain('ran-it');
      expect(held.output()).toContain('left 1');
      expect(posts).toBe(0);
      old.close();
    },
    30_000
  );

  it('refuses to start when something already listens on the port', async () => {
    const other = createServer();
    await new Promise<void>((done) => other.listen(port, '::1', done));
    const held = holder('true');
    expect(await held.ended).not.toBe(0);
    expect(held.output()).toContain('already listens');
    other.close();
  }, 30_000);
});

describe('repair --live', () => {
  const repair = (...args: string[]) => start(TSX, [REPAIR, '--projects', home, ...args]);
  const before = async () => readFile(join(data, 'event-index.tsv'), 'utf-8');

  beforeEach(async () => {
    wait = '1'; // these have no server
    await lostPrompt();
    await mkdir(join(data, 'sessions'));
    await mkdir(join(data, 'archive'));
  });

  const refused = async (run: ReturnType<typeof start>, why: RegExp) => {
    expect(await run.ended, run.output()).toBe(1);
    expect(run.output()).toMatch(why);
    expect(await readdir(join(data, 'sessions'))).toEqual([]);
    expect((await before()).split('\n')).toHaveLength(2);
  };

  it('refuses without the holder, for the repair and for --undo', async () => {
    await refused(repair('--data', data, '--live', '--write'), /hold-hooks/);
    await refused(repair('--data', data, '--live', '--write', '--undo'), /hold-hooks/);
    await refused(repair('--data', data, '--write'), /Refused: .* live data folder/);
  }, 30_000);

  it('refuses when the holder is running some other command', async () => {
    const other = holder('sleep', '8');
    await sleep(2500);
    env.ANGELEYE_HOLD_PORT = String(port);
    await refused(repair('--data', data, '--live', '--write'), /hold-hooks/);
    other.child.kill('SIGTERM');
    await other.ended;
  }, 30_000);

  it('refuses a folder that is not the live one, also under the holder', async () => {
    const copy = join(home, 'copy');
    await mkdir(copy);
    await writeFile(join(copy, 'registry.json'), '{}');
    await refused(repair('--data', copy, '--live', '--write'), /--live is only for/);
    const held = holder(TSX, REPAIR, '--data', copy, '--live', '--write');
    await refused(held, /--live is only for/);
  }, 30_000);

  it('refuses the live folder reached through a symlink', async () => {
    const link = join(home, 'link');
    await symlink(data, link);
    const held = holder(TSX, REPAIR, '--data', link, '--live', '--write');
    await refused(held, /--live is only for/);
  }, 30_000);

  it('repairs, then undoes, as the command of the holder', async () => {
    const run = (...more: string[]) => holder(TSX, REPAIR, '--data', data, '--live', ...more);
    await writeFile(join(data, 'archive', `session-${SESSION}.jsonl`), '');
    const repaired = run('--projects', join(home, '.claude/projects'), '--write');
    expect(await repaired.ended, repaired.output()).toBe(0);
    expect(repaired.output()).toContain('"touched": 1');
    const undone = run('--write', '--undo');
    expect(await undone.ended, undone.output()).toBe(0);
    expect(undone.output()).toContain('"events": 1');
  }, 30_000);

  it('reports without the holder, and writes nothing', async () => {
    const run = repair('--data', data, '--live');
    expect(await run.ended, run.output()).toBe(0);
    expect(run.output()).toContain('report only');
  }, 30_000);
});
