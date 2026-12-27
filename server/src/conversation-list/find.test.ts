import { rmSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findConversations, type FindQuery } from './find.js';
import { refresh } from './refresh.js';
import { assistant, sid, tempDir, threeMacs, user } from './test-helpers.js';

const root = tempDir();
const t = threeMacs(root);
const sdk = { entrypoint: 'sdk-cli', promptSource: 'sdk' };
const garden = { cwd: '/work/garden-app' };
const boat = { cwd: '/work/boat-app' };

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
  // a: October start, December pick-up; a custom title
  a.claude('-garden-app', `${sid(1)}.jsonl`, [
    user('2026-10-05T03:00:00Z', 'plant tomatoes', { ...garden }),
    user('2026-12-10T03:00:00Z', 'more', { ...garden }),
    { type: 'custom-title', customTitle: 'Tomato plan' },
  ]);
  // a: November, name from typing only
  a.claude('-garden-app', `${sid(2)}.jsonl`, [
    user('2026-11-10T03:00:00Z', 'pruning the lemon tree', { ...garden }),
    assistant('2026-11-10T03:05:00Z'),
  ]);
  // a: last day of November in UTC is December in Thai time
  a.claude('-boat-app', `${sid(3)}.jsonl`, [
    user('2026-11-30T23:30:00Z', 'sail plan', boat),
    { type: 'ai-title', aiTitle: 'Sail plan notes' },
  ]);
  // b: a script run and an agent seat, both with garden in the project
  b.claude('-garden-app', `${sid(4)}.jsonl`, [
    user('2026-11-12T03:00:00Z', 'nightly run', { ...garden, ...sdk }),
    assistant('2026-11-12T03:01:00Z', { entrypoint: 'sdk-cli' }),
  ]);
  b.claude('-garden-app', `${sid(5)}.jsonl`, [
    user('2026-11-13T03:00:00Z', '<teammate-message teammate_id="x">hi</teammate-message>', {
      ...garden,
    }),
  ]);
  b.claude('-garden-app', `${sid(6)}.jsonl`, [
    user('2026-11-14T03:00:00Z', 'water schedule', { ...garden }),
    { type: 'ai-title', aiTitle: 'Water schedule' },
  ]);
  await refresh({ config: t.config, listPath: t.listPath, readMac: t.readMac });
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

const base: FindQuery = {
  q: '',
  macs: [],
  showHidden: false,
  page: 1,
  pageSize: 50,
  fromThisMac: true,
};
const find = (q: Partial<FindQuery> = {}) => findConversations(t.listPath, { ...base, ...q });
const ids = (r: ReturnType<typeof find>) => r.items.map((i) => i.sessionId);

describe('searching', () => {
  it('several words must all match, in name, project or session id', () => {
    expect(ids(find({ q: 'garden tomato' }))).toEqual([sid(1)]);
    expect(ids(find({ q: 'GARDEN' }))).toContain(sid(2));
    expect(find({ q: 'garden sailing' }).total).toBe(0);
    expect(ids(find({ q: sid(3).slice(-6) }))).toEqual([sid(3)]);
  });

  it('newest first, paged, with the total', () => {
    const all = find({ q: 'app' });
    const dates = all.items.map((i) => i.lastDay);
    expect([...dates].sort().reverse()).toEqual(dates);
    const first = find({ q: 'app', pageSize: 2 });
    const second = find({ q: 'app', pageSize: 2, page: 2 });
    expect(first.total).toBe(all.total);
    expect(first.items).toHaveLength(2);
    expect([...ids(first), ...ids(second)]).toEqual(ids(all).slice(0, 4));
  });

  it('one conversation on a Mac button', () => {
    expect(find({ q: 'garden', macs: ['b'] }).items.every((i) => i.mac === 'b')).toBe(true);
    expect(find({ q: 'garden', macs: ['c'] }).total).toBe(0);
  });
});

describe('the date range means active on any day in it', () => {
  it('October to December is not November, and December is December', () => {
    const nov = find({ from: '2026-11-01', to: '2026-11-30' });
    expect(ids(nov)).not.toContain(sid(1));
    expect(ids(nov)).toContain(sid(2));
    expect(ids(find({ from: '2026-10-01', to: '2026-10-31', q: 'tomato' }))).toEqual([sid(1)]);
    expect(ids(find({ from: '2026-12-01', to: '2026-12-31', q: 'tomato' }))).toEqual([sid(1)]);
  });

  it('the last night of November in UTC is a December conversation in Thai time', () => {
    expect(ids(find({ from: '2026-11-01', to: '2026-11-30' }))).not.toContain(sid(3));
    expect(ids(find({ from: '2026-12-01', to: '2026-12-31' }))).toContain(sid(3));
  });

  it('shows the days active as a range', () => {
    const item = find({ q: 'tomato' }).items[0]!;
    expect([item.firstDay, item.lastDay, item.daysActive]).toEqual(['2026-10-05', '2026-12-10', 2]);
  });
});

describe('script and helper runs', () => {
  it('are hidden by default, and the count of hidden matches is said', () => {
    const r = find({ q: 'garden' });
    expect(ids(r)).not.toContain(sid(4));
    expect(ids(r)).not.toContain(sid(5));
    expect(r.hidden).toBe(2);
    expect(r.total).toBe(3);
  });

  it('a search that only hidden runs match is not “nothing found”', () => {
    const r = find({ q: sid(4).slice(-6) });
    expect(r.total).toBe(0);
    expect(r.hidden).toBe(1);
    expect(find({ q: sid(4).slice(-6), showHidden: true }).items).toHaveLength(1);
  });

  it('show them with one click: everything is there and nothing is called hidden', () => {
    const r = find({ q: 'garden', showHidden: true });
    expect(r.total).toBe(5);
    expect(r.hidden).toBe(0);
    expect(r.items.map((i) => i.kind).sort()).toEqual([
      'agent',
      'script',
      'typed',
      'typed',
      'typed',
    ]);
  });
});

describe('names that came from typed words', () => {
  it('are shown on this Mac, marked as from typing', () => {
    const item = find({ q: 'lemon' }).items[0]!;
    expect(item.name).toContain('lemon');
    expect(item.nameFromTyping).toBe(true);
  });

  it('never go to another Mac: not in the result, and not as a match for a search on them', () => {
    const other = find({ q: 'lemon', fromThisMac: false });
    expect(other.total).toBe(0);
    const byProject = find({ q: 'garden', fromThisMac: false });
    const held = byProject.items.find((i) => i.sessionId === sid(2))!;
    expect(held.name).toBeNull();
    expect(held.nameHeldBack).toBe(true);
    expect(JSON.stringify(byProject)).not.toContain('lemon');
    expect(find({ q: sid(2).slice(-6), fromThisMac: false }).items[0]!.nameHeldBack).toBe(true);
  });

  it('titles David or Claude gave still go to another Mac', () => {
    const r = find({ q: 'tomato', fromThisMac: false });
    expect(r.items[0]!.name).toBe('Tomato plan');
    expect(find({ q: 'sail', fromThisMac: false }).items[0]!.name).toBe('Sail plan notes');
  });
});

describe('how fresh each Mac is', () => {
  it('says which Mac was read and when, and none is missing', () => {
    const r = find();
    expect(r.freshness.map((f) => f.mac)).toEqual(['a', 'b', 'c']);
    expect(r.freshness.every((f) => f.lastGood && !f.never && f.why === null)).toBe(true);
    expect(r.freshness.map((f) => f.label)).toEqual(['Mac A', 'Mac B', 'Mac C']);
  });

  it('says there is no list when there is none', () => {
    const r = findConversations(`${t.listPath}.missing`, base);
    expect(r).toMatchObject({ hasList: false, total: 0, items: [] });
  });

  it('shows the place of each full copy with its path', () => {
    const item = find({ q: 'tomato' }).items[0]!;
    expect(item.places[0]).toMatchObject({ mac: 'a', kind: 'claude', gone: false });
    expect(item.places[0]!.path).toContain(`${sid(1)}.jsonl`);
  });
});
