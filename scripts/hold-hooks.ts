#!/usr/bin/env tsx
/**
 * Hold AngelEye's hook events while a command runs (a restart, a repair), then pass them on.
 *
 *   npx tsx scripts/hold-hooks.ts [--port 5051] -- <command> [args]
 *   npx tsx scripts/hold-hooks.ts [--port 5051] --replay <holding file>
 *
 * Claude Code posts to `localhost`, and curl tries ::1 first. The server listens on 127.0.0.1, so a
 * listener on [::1] gets every hook while the server carries on, or is down.
 *
 * A held post is written to a private file before it is answered, and passed on in arrival order with
 * the time it arrived. Prints totals only, never a body. Uses nothing but Node, so it runs from any
 * checkout.
 *
 * It goes on holding until a server that takes the arrival time is healthy: closing sooner would lose
 * every hook after it. `--wait <seconds>` gives up instead, keeping the held posts in the file.
 */
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { appendFileSync, readFileSync, unlinkSync } from 'node:fs';
import { mkdir, open } from 'node:fs/promises';
import { createServer, request, type IncomingMessage, type ServerResponse } from 'node:http';
import { connect } from 'node:net';
import { constants, homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

const MAX_BYTES = 20 * 1024 * 1024; // as the server allows
/** Longer than the hooks' `curl --max-time 1`: after this, nothing sent before we listened is still arriving. */
const SETTLE_MS = 1500;
/** The server ignores a received-at time over a day old, so such a post would be stored with a wrong one. */
const MAX_AGE_MS = 23 * 3_600_000;

interface Held {
  id: string;
  at: string;
  path: string;
  type: string;
  body: string; // base64
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    port: { type: 'string', default: '5051' },
    dir: { type: 'string', default: join(homedir(), '.claude', 'angeleye-hold') },
    replay: { type: 'string' },
    wait: { type: 'string' },
  },
});

const port = Number(values.port);
const waitMs = values.wait ? Number(values.wait) * 1000 : Infinity;
const DRAIN_MS = 120_000;
const say = (line: string) => process.stderr.write(`hold-hooks: ${line}\n`);
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const die = (line: string): never => {
  say(line);
  process.exit(1);
};

// ── Talking to the server ────────────────────────────────────────────────────

/** Status and body, or null when nothing answered. `refused` says nothing is listening at all. */
function call(
  host: string,
  path: string,
  { method = 'GET', headers = {}, body = undefined as Buffer | undefined, timeout = 10_000 } = {}
): Promise<{ status: number; body: string } | { status: null; refused: boolean }> {
  return new Promise((done) => {
    const req = request({ host, port, path, method, headers, agent: false }, (res) => {
      let text = '';
      res.setEncoding('utf-8');
      res.on('data', (d) => (text += d));
      res.on('end', () => done({ status: res.statusCode!, body: text }));
    });
    req.setTimeout(timeout, () => req.destroy(new Error('timeout')));
    req.on('error', (err: NodeJS.ErrnoException) =>
      done({ status: null, refused: err.code === 'ECONNREFUSED' })
    );
    req.end(body);
  });
}

const listening = (host: string) =>
  new Promise<boolean>((done) => {
    const socket = connect({ host, port });
    socket.once('connect', () => {
      socket.destroy();
      done(true);
    });
    socket.once('error', () => done(false));
  });

/** `GET /hooks/drain` answers once everything the server accepted is stored. Older servers don't have it. */
async function drain() {
  const res = await call('127.0.0.1', '/hooks/drain', { timeout: DRAIN_MS });
  if (res.status === 200 && res.body.includes('"drained":true')) return 'drained';
  if (res.status === null) return res.refused ? 'no-server' : 'no-answer';
  // Older code has no such route: 404, or in production mode the app's page
  return res.status === 404 || res.status === 200 ? 'cannot-say' : 'no-answer';
}

/** Wait for a healthy server that takes the received-at time. Without that, sending would misdate. */
async function serverReady(): Promise<boolean> {
  const end = Date.now() + waitMs;
  let remind = Date.now() + 15_000;
  for (;;) {
    const health = await call('127.0.0.1', '/health', { timeout: 2000 });
    const answer = health.status === 200 ? await drain() : null;
    if (answer === 'drained') return true;
    if (Date.now() > end) return false;
    if (Date.now() > remind) {
      say(
        answer === 'cannot-say'
          ? 'still holding: the server that is up is older code, which would give held posts the wrong time'
          : `still holding: no healthy server on 127.0.0.1:${port}. Start it`
      );
      remind = Date.now() + 15_000;
    }
    await sleep(200);
  }
}

// ── The holding file ─────────────────────────────────────────────────────────

function parseHeld(file: string) {
  const held = new Map<string, Held>();
  const sent = new Set<string>();
  for (const line of readFileSync(file, 'utf-8').split('\n')) {
    try {
      const entry = JSON.parse(line) as Held & { sent?: string };
      if (entry.sent) sent.add(entry.sent);
      else if (entry.id) held.set(entry.id, entry);
    } catch {
      // a torn last line was never acknowledged
    }
  }
  return { caught: held.size, pending: [...held.values()].filter((h) => !sent.has(h.id)) };
}

/**
 * Send one post. 'sent' is noted in the file; 'refused' stays in it and the rest go on; 'no-answer'
 * stays in it and stops the pass, so that nothing overtakes it.
 */
async function send(file: string, held: Held, resend: boolean) {
  if (Date.now() - Date.parse(held.at) > MAX_AGE_MS) return 'refused';
  const body = Buffer.from(held.body, 'base64');
  const res = await call('127.0.0.1', held.path, {
    method: 'POST',
    headers: {
      'Content-Type': held.type,
      'Content-Length': body.length,
      'x-angeleye-received-at': held.at,
      'x-angeleye-event-id': held.id,
      // It may have got there before: the server looks for the id first
      ...(resend && { 'x-angeleye-resend': '1' }),
    },
    body,
  });
  if (res.status === null) return 'no-answer';
  if (res.status < 200 || res.status > 299) return 'refused';
  appendFileSync(file, `${JSON.stringify({ sent: held.id })}\n`);
  return 'sent';
}

function finish(file: string, caught: number, left: number, why = ''): number {
  say(`caught ${caught}, passed on ${caught - left}, left ${left}${why && ` (${why})`}`);
  if (left === 0) unlinkSync(file);
  else say(`kept in ${file}; send the rest with --port ${port} --replay ${file}`);
  return left;
}

// ── Replay ───────────────────────────────────────────────────────────────────

async function replay(file: string): Promise<number> {
  const holder = await call('::1', '/_hold', { timeout: 2000 });
  if (holder.status === 200 && (JSON.parse(holder.body) as { file: string }).file === file) {
    die('that file belongs to a holder that is still running');
  }
  const { caught, pending } = parseHeld(file);
  // A torn last line must not swallow the first note
  appendFileSync(file, '\n');
  if (pending.length > 0 && !(await serverReady())) {
    return finish(file, caught, pending.length, 'no server ready');
  }
  let sent = 0;
  for (const held of pending) {
    const result = await send(file, held, true);
    if (result === 'no-answer') break;
    if (result === 'sent') sent++;
  }
  const left = pending.length - sent;
  return finish(file, caught, left, left > 0 ? 'refused, unanswered or over a day old' : '');
}

// ── Hold, run, pass on ───────────────────────────────────────────────────────

async function hold(command: string[]): Promise<number> {
  const busy = `something already listens on [::1]:${port}`;
  if (await listening('::1')) die(busy);

  await mkdir(values.dir, { recursive: true, mode: 0o700 });
  const file = join(
    resolve(values.dir),
    `held-${new Date().toISOString().replace(/[:.]/g, '-')}-${process.pid}.jsonl`
  );
  // Append mode: the 'sent' notes go into the same file while posts are still arriving
  const disk = await open(file, 'ax', 0o600);

  const queue: Held[] = [];
  let caught = 0;
  let unsaved = 0;
  let connections = 0;
  let commandPid: number | null = null;
  let drainedAs = 'not-yet';

  // One write and fsync for however many posts are waiting
  let waiting: { line: string; done: (ok: boolean) => void }[] = [];
  let writing = false;
  const save = (line: string) =>
    new Promise<boolean>((done) => {
      waiting.push({ line, done });
      if (writing) return;
      writing = true;
      void (async () => {
        while (waiting.length > 0) {
          const batch = waiting;
          waiting = [];
          let ok = true;
          try {
            await disk.appendFile(batch.map((b) => b.line).join(''));
            await disk.sync();
          } catch {
            ok = false;
          }
          for (const b of batch) b.done(ok);
        }
        writing = false;
      })();
    });

  const receive = (req: IncomingMessage, res: ServerResponse) => {
    if (req.method === 'GET' && req.url === '/_hold') {
      res.end(JSON.stringify({ commandPid, drained: drainedAs, file }));
      return;
    }
    // Anything else must find nothing here, or a health check would take the holder for the app
    if (req.method !== 'POST' || !req.url?.startsWith('/hooks/')) {
      req.socket.destroy();
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size <= MAX_BYTES) chunks.push(chunk);
    });
    req.on('end', () => {
      if (size > MAX_BYTES) {
        unsaved++;
        res.writeHead(413).end();
        return;
      }
      const held: Held = {
        id: randomUUID(),
        at: new Date().toISOString(),
        path: req.url!,
        type: req.headers['content-type'] ?? 'application/json',
        body: Buffer.concat(chunks).toString('base64'),
      };
      void save(`${JSON.stringify(held)}\n`).then((ok) => {
        if (!ok) {
          unsaved++;
          res.writeHead(500).end();
          return;
        }
        caught++;
        queue.push(held);
        res.writeHead(202, { 'Content-Type': 'application/json' }).end('{"continue":true}');
      });
    });
  };

  const server = createServer(receive);
  // Counted from the connection, not the request: closing cuts off one that has sent nothing yet
  server.on('connection', (socket) => {
    connections++;
    socket.once('close', () => connections--);
  });
  await new Promise<void>((done) => {
    server.once('error', () => die(busy));
    server.listen({ port, host: '::1', ipv6Only: true }, done);
  });

  let child: ReturnType<typeof spawn> | undefined;
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    process.on(signal, () => {
      child?.kill(signal);
      say(`stopped by ${signal}; held posts stay in ${file}`);
      say(`send them with --port ${port} --replay ${file}`);
      process.exit(128 + constants.signals[signal]);
    });
  }

  say(`holding on [::1]:${port}`);
  await sleep(SETTLE_MS);
  drainedAs = await drain();

  let code = 1;
  if (drainedAs === 'no-answer') {
    say('the server did not say it had finished its queue: the command was NOT run');
  } else {
    if (drainedAs === 'cannot-say') {
      say('this server cannot say when its queue is done (older code): waiting 5 s');
      await sleep(5000);
    }
    code = await new Promise<number>((done) => {
      child = spawn(command[0]!, command.slice(1), {
        stdio: 'inherit',
        env: { ...process.env, ANGELEYE_HOLD_PORT: String(port) },
      });
      commandPid = child.pid ?? null;
      child.once('error', () => done(127));
      child.once('exit', (status, signal) =>
        done(status ?? 128 + (signal ? constants.signals[signal] : 0))
      );
    });
    commandPid = null;
  }

  // Pass on, still catching. Close only when nothing is queued or arriving.
  let refused = 0;
  let listeningStill = true;
  const close = () => {
    listeningStill = false;
    return new Promise<void>((done) => server.close(() => done()));
  };
  /**
   * No connection, even one waiting to be accepted. Two setImmediates: we get here from a reply's
   * callback, and the first runs in that same turn of the loop, before it looks for connections again.
   * No pause first. The moment just after a hook was answered is the safest to close, as the session's
   * next one is still starting its curl; waiting for silence closes on top of it.
   */
  const quiet = async () => {
    await new Promise((done) => setImmediate(() => setImmediate(done)));
    return queue.length === 0 && connections === 0 && !writing;
  };
  const ready = await serverReady();
  if (ready) {
    let busyUntil = 0;
    for (;;) {
      const next = queue.shift();
      if (next) {
        const result = await send(file, next, false);
        if (result === 'no-answer') break;
        if (result === 'refused') refused++;
        continue;
      }
      if (!listeningStill) break;
      // With hooks arriving without a pause there may be no quiet moment: close after 10 s anyway
      busyUntil ||= Date.now() + 10_000;
      if ((await quiet()) || Date.now() > busyUntil) await close();
      else await sleep(1);
    }
  }
  if (listeningStill) await close();
  await disk.close();

  const left = parseHeld(file).pending.length;
  const why = !ready
    ? 'no server ready to take them'
    : refused > 0
      ? `${refused} refused`
      : 'the server stopped answering';
  finish(file, caught, left, left > 0 ? why : '');
  if (unsaved > 0) say(`${unsaved} posts could NOT be saved (too big, or the disk)`);
  return code || (left > 0 || unsaved > 0 ? 75 : 0);
}

if (values.replay) process.exit((await replay(resolve(values.replay))) > 0 ? 75 : 0);
if (positionals.length === 0) die('usage: hold-hooks [--port N] -- <command> [args]');
process.exit(await hold(positionals));
