import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { Registry, RegistryEntry } from '@appystack/shared';
import { parseDerivedFrom, walkChain, buildChain, childrenOf } from './chain.service.js';
import { _setDataDir, initAngelEyeDirs, readRegistry } from './registry.service.js';
import { backfillTranscripts } from './backfill.service.js';

const DERIVED = (id: string, parent: string, via = 'clear') =>
  JSON.stringify({
    type: 'derived-from',
    v: 1,
    sessionId: id,
    sessions: [{ type: 'claude_code_session', id: parent, via }],
  });

function reg(rows: Record<string, { parent?: string; start?: string }>): Registry {
  const r: Registry = {};
  for (const [id, v] of Object.entries(rows)) {
    r[id] = {
      session_id: id,
      started_at: v.start ?? '2026-12-14T00:00:00Z',
      last_active: '2026-12-14T00:00:00Z',
      ...(v.parent && { continued_from: [{ id: v.parent, via: 'clear' }] }),
    } as RegistryEntry;
  }
  return r;
}

describe('parseDerivedFrom', () => {
  it('reads parent id and via', () => {
    expect(parseDerivedFrom(['{"type":"x"}', DERIVED('new', 'old')])).toEqual([
      { id: 'old', via: 'clear' },
    ]);
  });
  it('keeps unknown via values and every sessions entry', () => {
    const line = JSON.stringify({
      type: 'derived-from',
      sessions: [
        { id: 'a', via: 'fork' },
        { id: 'b', via: 'clear' },
      ],
    });
    expect(parseDerivedFrom([line])).toEqual([
      { id: 'a', via: 'fork' },
      { id: 'b', via: 'clear' },
    ]);
  });
  it('dedupes identical links, skips malformed lines and bad entries', () => {
    expect(
      parseDerivedFrom([
        DERIVED('n', 'o'),
        DERIVED('n', 'o'),
        'derived-from {bad',
        '{"type":"derived-from","sessions":[null,{"via":"clear"}]}',
      ])
    ).toEqual([{ id: 'o', via: 'clear' }]);
  });
  it('returns [] when absent', () => {
    expect(parseDerivedFrom(['{"type":"user"}'])).toEqual([]);
  });
});

describe('walkChain', () => {
  it('orders root first from any member and finds descendants', () => {
    const r = reg({
      a: { start: '1' },
      b: { parent: 'a', start: '2' },
      c: { parent: 'b', start: '3' },
    });
    for (const id of ['a', 'b', 'c']) expect(walkChain(r, id).ids).toEqual(['a', 'b', 'c']);
    expect(childrenOf(r, 'a')).toEqual(['b']);
  });
  it('a session with no links is a chain of one', () => {
    expect(walkChain(reg({ a: {} }), 'a').ids).toEqual(['a']);
  });
  it('guards against cycles', () => {
    const r = reg({ a: { parent: 'b' }, b: { parent: 'a' } });
    const { ids } = walkChain(r, 'a');
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.sort()).toEqual(['a', 'b']);
  });
  it('keeps a stub for a missing parent', async () => {
    const r = reg({ b: { parent: 'gone' } });
    const c = await buildChain(r, 'b');
    expect(c.chain.map((m) => [m.session_id, m.known])).toEqual([
      ['gone', false],
      ['b', true],
    ]);
    expect(c.chain[1]!.via).toBe('clear');
  });
});

describe('backfill links chains idempotently', () => {
  let dir: string;
  let projects: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'angeleye-chain-'));
    _setDataDir(join(dir, 'data'));
    await initAngelEyeDirs();
    projects = join(dir, 'projects', '-p');
    await mkdir(projects, { recursive: true });
    const user = (t: string) =>
      JSON.stringify({
        type: 'user',
        cwd: '/p',
        timestamp: t,
        message: { role: 'user', content: 'hello' },
      });
    await writeFile(join(projects, 'old.jsonl'), user('2026-12-14T01:00:00Z') + '\n');
    await writeFile(
      join(projects, 'new.jsonl'),
      DERIVED('new', 'old') + '\n' + user('2026-12-14T02:00:00Z') + '\n'
    );
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('links on first import, adds no duplicates on re-run, and links pre-existing rows', async () => {
    const first = await backfillTranscripts(join(dir, 'projects'));
    expect(first.linked).toBe(1);
    let r = await readRegistry();
    expect(r.new!.continued_from).toEqual([{ id: 'old', via: 'clear' }]);
    expect(r.old!.continued_from).toBeUndefined();

    const second = await backfillTranscripts(join(dir, 'projects'));
    expect(second.linked).toBe(0);
    r = await readRegistry();
    expect(r.new!.continued_from).toHaveLength(1);

    // pre-existing row without links gets linked
    const { updateRegistry } = await import('./registry.service.js');
    await updateRegistry('new', { continued_from: undefined });
    const third = await backfillTranscripts(join(dir, 'projects'));
    expect(third.linked).toBe(1);
    expect((await readRegistry()).new!.continued_from).toEqual([{ id: 'old', via: 'clear' }]);
  });
});
