import { createServer, request as httpRequest, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { rmSync } from 'node:fs';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  loadConfigFromFile,
  createServer as createVite,
  type ProxyOptions,
  type ViteDevServer,
} from 'vite';
import { refresh } from '../conversation-list/refresh.js';
import { sid, tempDir, threeMacs, user } from '../conversation-list/test-helpers.js';
import { app } from '../index.js';

const root = tempDir();
const t = threeMacs(root);
const previous = process.env.CONVERSATION_LIST_PATH;

beforeAll(async () => {
  const { a, b, c } = t.macs;
  a.claude('-keep', `${sid(900)}.jsonl`, [user('2026-11-02T01:00:00Z', 'keep a')]);
  b.claude('-keep', `${sid(901)}.jsonl`, [user('2026-11-02T01:00:00Z', 'keep b')]);
  b.store('a-copy', '-keep', `${sid(902)}.jsonl`, [user('2026-11-02T01:00:00Z', 'keep c')]);
  b.store('b-copy', '-keep', `${sid(903)}.jsonl`, [user('2026-11-02T01:00:00Z', 'keep d')]);
  c.claude('-keep', `${sid(904)}.jsonl`, [user('2026-11-02T01:00:00Z', 'keep e')]);
  for (const [m, n] of [
    [a, 910],
    [b, 911],
    [c, 912],
  ] as const)
    m.angeleye(sid(n), [user('2026-11-02T01:00:00Z', 'keep f')]);
  a.claude('-garden-app', `${sid(2)}.jsonl`, [
    user('2026-11-10T03:00:00Z', 'pruning the lemon tree', { cwd: '/work/garden-app' }),
  ]);
  await refresh({ config: t.config, listPath: t.listPath, readMac: t.readMac });
  process.env.CONVERSATION_LIST_PATH = t.listPath;
});
afterAll(() => {
  if (previous === undefined) delete process.env.CONVERSATION_LIST_PATH;
  else process.env.CONVERSATION_LIST_PATH = previous;
  rmSync(root, { recursive: true, force: true });
});

const find = '/api/conversation-list/find?q=garden';

describe('the find route keeps the “own pages only” rule', () => {
  it('answers this Mac’s own page', async () => {
    const res = await request(app).get(find).set('Origin', 'http://localhost:5050');
    expect(res.status).toBe(200);
    expect(res.body.data.total).toBe(1);
  });
  it.each([
    ['a website', { Origin: 'https://evil.example' }],
    ['a website on the page port', { Origin: 'http://evil.example:5050' }],
    ['a website pointing its name here', { Host: 'evil.example:5051' }],
    ['a lookalike name', { Origin: 'http://localhost.evil.example:5050' }],
  ])('refuses %s', async (_who, headers) => {
    const req = request(app).get(find);
    for (const [k, v] of Object.entries(headers)) req.set(k, v);
    const res = await req;
    expect(res.status).toBe(403);
    expect(JSON.stringify(res.body)).not.toContain('garden');
  });
  it('rejects a date that is not a date', async () => {
    const res = await request(app).get('/api/conversation-list/find?from=yesterday');
    expect(res.status).toBe(400);
  });
});

/** The page goes through Vite's real proxy, with the real settings from client/vite.config.ts. */
describe('through the proxy', () => {
  let upstream: Server;
  let vite: ViteDevServer;
  let port: number;

  beforeAll(async () => {
    upstream = createServer(app);
    await new Promise<void>((r) => upstream.listen(0, '127.0.0.1', r));
    const target = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`;
    const loaded = await loadConfigFromFile(
      { command: 'serve', mode: 'development' },
      fileURLToPath(new URL('../../../client/vite.config.ts', import.meta.url))
    );
    const proxy = Object.fromEntries(
      Object.entries((loaded?.config.server?.proxy ?? {}) as Record<string, ProxyOptions>).map(
        ([k, v]) => [k, { ...v, target }]
      )
    );
    vite = await createVite({
      configFile: false,
      logLevel: 'silent',
      root: tempDir('cl-vite-'),
      server: { port: 0, host: '127.0.0.1', allowedHosts: true, proxy },
    });
    await vite.listen();
    port = (vite.httpServer!.address() as AddressInfo).port;
  });
  afterAll(async () => {
    await vite.close();
    await new Promise((r) => upstream.close(r));
  });

  const ask = (q: string, headers: Record<string, string> = {}) =>
    new Promise<{
      status: number;
      body: { data?: { items: { name: string | null; nameHeldBack: boolean }[]; total: number } };
    }>((resolve, reject) => {
      const req = httpRequest(
        {
          host: '127.0.0.1',
          port,
          path: `/api/conversation-list/find?q=${q}`,
          headers: { Host: 'localhost:5050', ...headers },
        },
        (res) => {
          let body = '';
          res.on('data', (d) => (body += d));
          res.on('end', () => resolve({ status: res.statusCode ?? 0, body: JSON.parse(body) }));
        }
      );
      req.on('error', reject);
      req.end();
    });

  it('the page opened on this Mac sees names that came from typing', async () => {
    const res = await ask('garden');
    expect(res.status).toBe(200);
    expect(res.body.data!.items[0]).toMatchObject({ nameHeldBack: false });
    expect(res.body.data).toMatchObject({ typedNamesHeldBack: false });
    expect(res.body.data!.items[0]!.name).toContain('lemon');
    expect((await ask('lemon')).body.data!.total).toBe(1);
  });

  it.each([
    ['a forwarded address of another Mac', { 'X-Forwarded-For': '100.64.1.2' }],
    ['a made-up Host that the proxy rewrites', { Host: 'mac-b.example:5050' }],
    ['a forwarded host of another name', { 'X-Forwarded-Host': 'mac-b.example:5050' }],
    ['a Forwarded header', { Forwarded: 'for=100.64.1.2' }],
    ['a real-ip header', { 'X-Real-IP': '100.64.1.2' }],
    ['a login-proxy header', { 'Tailscale-User-Login': 'someone' }],
    [
      'a forged local address in front of a real other one',
      { 'X-Forwarded-For': '127.0.0.1, 100.64.1.2' },
    ],
  ])('another Mac (%s): the name never leaves the server', async (_who, headers) => {
    const res = await ask('garden', headers);
    expect(res.status).toBe(200);
    expect(res.body.data!.items[0]).toMatchObject({ name: null, nameHeldBack: true });
    expect(JSON.stringify(res.body)).not.toContain('lemon');
    expect(res.body.data).toMatchObject({ typedNamesHeldBack: true });
    expect((await ask('lemon', headers)).body.data!.total).toBe(0);
  });
});
