import { appendFileSync, chmodSync, existsSync, readFileSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { parseConfig } from './config.js';
import { openReadOnly } from './list-db.js';
import { refresh, type RefreshReport } from './refresh.js';
import { assistant, jsonl, put, sid, tempDir, threeMacs, user } from './test-helpers.js';

const dirs: string[] = [];
function setup() {
  const root = tempDir();
  dirs.push(root);
  const t = threeMacs(root);
  const run = (over: Partial<Parameters<typeof refresh>[0]> = {}) =>
    refresh({ config: t.config, listPath: t.listPath, readMac: t.readMac, ...over });
  return { ...t, root, run };
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const db = (path: string) => new DatabaseSync(path, { readOnly: true });
const rows = (path: string) =>
  db(path).prepare('SELECT * FROM conversations ORDER BY mac, session_id').all() as Record<
    string,
    unknown
  >[];
const daysOf = (path: string, mac: string, id: string) =>
  (
    db(path)
      .prepare('SELECT day FROM conversation_days WHERE mac = ? AND session_id = ? ORDER BY day')
      .all(mac, id) as { day: string }[]
  ).map((r) => r.day);
const places = (r: Record<string, unknown>) =>
  JSON.parse(r.places as string) as {
    mac: string;
    place: string;
    kind: string;
    path: string;
    gone: boolean;
  }[];
const baseline = (s: ReturnType<typeof setup>) => {
  // every expected place needs something in it
  s.macs.a.claude('-keep', `${sid(900)}.jsonl`, [user('2026-11-02T01:00:00Z')]);
  s.macs.b.claude('-keep', `${sid(901)}.jsonl`, [user('2026-11-02T01:00:00Z')]);
  s.macs.b.store('a-copy', '-keep', `${sid(902)}.jsonl`, [user('2026-11-02T01:00:00Z')]);
  s.macs.b.store('b-copy', '-keep', `${sid(903)}.jsonl`, [user('2026-11-02T01:00:00Z')]);
  s.macs.c.claude('-keep', `${sid(904)}.jsonl`, [user('2026-11-02T01:00:00Z')]);
  for (const [m, n] of [
    ['a', 910],
    ['b', 911],
    ['c', 912],
  ] as const)
    s.macs[m].angeleye(sid(n), [user('2026-11-02T01:00:00Z')]);
};

describe('what makes a day active', () => {
  it('a conversation started in October and picked up in December is not in November', async () => {
    const s = setup();
    baseline(s);
    s.macs.a.claude('-p', `${sid(1)}.jsonl`, [
      user('2026-10-05T03:00:00Z'),
      assistant('2026-10-05T03:05:00Z'),
      user('2026-12-10T03:00:00Z'),
    ]);
    await s.run();
    const days = daysOf(s.listPath, 'a', sid(1));
    expect(days).toEqual(['2026-10-05', '2026-12-10']);
    const november = db(s.listPath)
      .prepare(
        "SELECT COUNT(*) n FROM conversation_days WHERE mac = 'a' AND session_id = ? AND day BETWEEN '2026-11-01' AND '2026-11-30'"
      )
      .get(sid(1)) as { n: number };
    expect(november.n).toBe(0);
  });

  it('23:30 UTC on the last day of a month is the next month in Thai time', async () => {
    const s = setup();
    baseline(s);
    s.macs.a.claude('-p', `${sid(2)}.jsonl`, [user('2026-11-30T23:30:00Z')]);
    await s.run();
    expect(daysOf(s.listPath, 'a', sid(2))).toEqual(['2026-12-01']);
  });

  it('file dates mean nothing: only the lines’ own times count', async () => {
    const s = setup();
    baseline(s);
    s.macs.a.claude('-p', `${sid(3)}.jsonl`, [user('2026-03-03T03:00:00Z')]);
    await s.run();
    expect(daysOf(s.listPath, 'a', sid(3))).toEqual(['2026-03-03']);
    expect(rows(s.listPath).find((r) => r.session_id === sid(3))?.last_active).toBe(
      '2026-03-03T03:00:00.000Z'
    );
  });

  it('a subagent finishing after the main file moves the last activity, and its day counts', async () => {
    const s = setup();
    baseline(s);
    s.macs.a.claude('-p', `${sid(4)}.jsonl`, [user('2026-11-10T03:00:00Z')]);
    s.macs.a.claude('-p', `${sid(4)}/subagents/agent-1.jsonl`, [assistant('2026-11-12T03:00:00Z')]);
    s.macs.a.claudeFile('-p', `${sid(4)}/tool-results/out.txt`, 'saved output');
    await s.run();
    const row = rows(s.listPath).find((r) => r.session_id === sid(4))!;
    expect(row.last_active).toBe('2026-11-12T03:00:00.000Z');
    expect(daysOf(s.listPath, 'a', sid(4))).toEqual(['2026-11-10', '2026-11-12']);
    expect(row.files).toBe(3);
  });

  it('an old-style agent file belongs to the session id written inside it', async () => {
    const s = setup();
    baseline(s);
    s.macs.a.claude('-p', `${sid(5)}.jsonl`, [user('2026-11-10T03:00:00Z')]);
    s.macs.a.claude('-p', 'agent-old.jsonl', [
      { ...assistant('2026-11-20T03:00:00Z'), sessionId: sid(5) },
    ]);
    const report = await s.run();
    expect(daysOf(s.listPath, 'a', sid(5))).toEqual(['2026-11-10', '2026-11-20']);
    expect(report.orphanFiles).toBe(0);
  });

  it('a conversation with no user or assistant line is counted and not listed', async () => {
    const s = setup();
    baseline(s);
    s.macs.a.claude('-p', `${sid(6)}.jsonl`, [
      { type: 'summary', timestamp: '2026-11-01T00:00:00Z' },
    ]);
    const report = await s.run();
    expect(report.withoutUsableLine).toBe(1);
    expect(rows(s.listPath).some((r) => r.session_id === sid(6))).toBe(false);
  });
});

describe('one row per conversation per Mac', () => {
  it('the same conversation in three places is one row with three places, and the Mac is where it came from', async () => {
    const s = setup();
    baseline(s);
    const lines = [user('2026-11-10T03:00:00Z')];
    s.macs.a.claude('-p', `${sid(7)}.jsonl`, lines);
    s.macs.a.angeleye(sid(7), lines);
    s.macs.b.store('a-copy', '-p', `${sid(7)}.jsonl`, lines);
    await s.run();
    const mine = rows(s.listPath).filter((r) => r.session_id === sid(7));
    expect(mine).toHaveLength(1);
    expect(mine[0]!.mac).toBe('a');
    expect(
      places(mine[0]!)
        .map((p) => `${p.mac}:${p.place}`)
        .sort()
    ).toEqual(['a:angeleye', 'a:claude', 'b:store-a-copy']);
    expect(places(mine[0]!).every((p) => p.path.includes(sid(7)))).toBe(true);
  });

  it('the same id on two Macs is two rows', async () => {
    const s = setup();
    baseline(s);
    s.macs.a.claude('-p', `${sid(8)}.jsonl`, [user('2026-11-10T03:00:00Z')]);
    s.macs.c.claude('-p', `${sid(8)}.jsonl`, [user('2026-11-11T03:00:00Z')]);
    await s.run();
    expect(
      rows(s.listPath)
        .filter((r) => r.session_id === sid(8))
        .map((r) => r.mac)
    ).toEqual(['a', 'c']);
  });
});

describe('names and kinds', () => {
  const sk = 'sk-ant-' + 'A1b2C3d4E5f6G7h8I9j0';
  it('the title David gave beats Claude’s, which beats the first thing typed; typed words are masked and cut to 80', async () => {
    const s = setup();
    baseline(s);
    const long = `${'first words here '.repeat(8)} ${sk} END-OF-LONG-MESSAGE`;
    s.macs.a.claude('-p', `${sid(10)}.jsonl`, [
      user('2026-11-10T03:00:00Z', 'typed one'),
      { type: 'ai-title', aiTitle: 'Claude title' },
      { type: 'custom-title', customTitle: 'My own title' },
    ]);
    s.macs.a.claude('-p', `${sid(11)}.jsonl`, [
      user('2026-11-10T03:00:00Z', 'typed two'),
      { type: 'ai-title', aiTitle: 'Claude title' },
    ]);
    s.macs.a.claude('-p', `${sid(12)}.jsonl`, [
      user('2026-11-10T03:00:00Z', `${sk} ${long}`),
      user('2026-11-10T03:01:00Z', 'SECOND-TYPED-MESSAGE'),
    ]);
    await s.run();
    const by = (n: number) => rows(s.listPath).find((r) => r.session_id === sid(n))!;
    expect([by(10).name, by(10).name_source]).toEqual(['My own title', 'custom-title']);
    expect([by(11).name, by(11).name_source]).toEqual(['Claude title', 'ai-title']);
    expect(by(12).name_source).toBe('typed');
    expect((by(12).name as string).length).toBeLessThanOrEqual(80);
    expect(by(12).name).not.toContain('A1b2C3d4E5f6G7h8I9j0');
    expect(by(12).name).toContain('[MASKED]');
  });

  it('no other typed words, answers or tool output are anywhere in the list file', async () => {
    const s = setup();
    baseline(s);
    s.macs.a.claude('-p', `${sid(13)}.jsonl`, [
      user('2026-11-10T03:00:00Z', 'the opening words'),
      user('2026-11-10T03:01:00Z', 'SECOND-TYPED-MESSAGE'),
      assistant('2026-11-10T03:02:00Z', {
        message: { content: [{ type: 'text', text: 'ANSWER-TEXT-MARKER' }] },
      }),
      {
        type: 'user',
        timestamp: '2026-11-10T03:03:00Z',
        message: { content: [{ type: 'tool_result', content: 'TOOL-OUTPUT-MARKER' }] },
      },
    ]);
    await s.run();
    const bytes = readFileSync(s.listPath).toString('latin1');
    for (const marker of ['SECOND-TYPED-MESSAGE', 'ANSWER-TEXT-MARKER', 'TOOL-OUTPUT-MARKER'])
      expect(bytes).not.toContain(marker);
    expect(bytes).toContain('the opening words');
  });

  it('tells typed, script and agent seat apart, and says unknown when it cannot tell', async () => {
    const s = setup();
    baseline(s);
    const sdk = { entrypoint: 'sdk-cli', promptSource: 'sdk' };
    s.macs.a.claude('-p', `${sid(20)}.jsonl`, [user('2026-11-10T03:00:00Z', 'hi')]);
    s.macs.a.claude('-p', `${sid(21)}.jsonl`, [
      user('2026-11-10T03:00:00Z', 'do the thing', sdk),
      assistant('2026-11-10T03:01:00Z', { entrypoint: 'sdk-cli' }),
    ]);
    s.macs.a.claude('-p', `${sid(22)}.jsonl`, [
      user('2026-11-10T03:00:00Z', '<teammate-message teammate_id="lead">go</teammate-message>'),
    ]);
    s.macs.a.claude('-p', `${sid(23)}.jsonl`, [assistant('2026-11-10T03:00:00Z')]);
    s.macs.a.claude('-p', `${sid(24)}.jsonl`, [
      user('2026-11-10T03:00:00Z', 'one', sdk),
      user('2026-11-10T03:01:00Z', 'two', sdk),
    ]);
    await s.run();
    const kind = (n: number) => rows(s.listPath).find((r) => r.session_id === sid(n))!.kind;
    expect([20, 21, 22, 23, 24].map(kind)).toEqual([
      'typed',
      'script',
      'agent',
      'unknown',
      'typed',
    ]);
  });
});

describe('the refresh', () => {
  it('reads only what changed the second time, and reads everything again when asked', async () => {
    const s = setup();
    baseline(s);
    s.macs.a.claude('-p', `${sid(30)}.jsonl`, [user('2026-11-10T03:00:00Z')]);
    const first = await s.run();
    const total = (r: RefreshReport, f: 'parsed' | 'unchanged') =>
      r.macs.flatMap((m) => Object.values(m.places)).reduce((a, p) => a + p[f], 0);
    expect(total(first, 'parsed')).toBeGreaterThan(5);
    const second = await s.run();
    expect(total(second, 'parsed')).toBe(0);
    expect(total(second, 'unchanged')).toBe(total(first, 'parsed'));
    appendFileSync(
      join(s.macs.a.home, '.claude/projects/-p', `${sid(30)}.jsonl`),
      jsonl([user('2026-12-20T03:00:00Z')])
    );
    const third = await s.run();
    expect(total(third, 'parsed')).toBe(1);
    expect(daysOf(s.listPath, 'a', sid(30))).toEqual(['2026-11-10', '2026-12-20']);
    const full = await s.run({ full: true });
    expect(total(full, 'parsed')).toBe(total(first, 'parsed'));
  });

  it('a Mac that is off keeps its old rows and its old “last good read”, says so, and the others go on', async () => {
    const s = setup();
    baseline(s);
    s.macs.c.claude('-p', `${sid(31)}.jsonl`, [user('2026-11-10T03:00:00Z')]);
    s.macs.a.claude('-p', `${sid(32)}.jsonl`, [user('2026-11-10T03:00:00Z')]);
    let clock = Date.parse('2026-12-27T01:00:00Z');
    await s.run({ now: () => new Date(clock) });
    const goodBefore = (
      db(s.listPath).prepare("SELECT last_good FROM macs WHERE mac = 'c'").get() as {
        last_good: string;
      }
    ).last_good;

    s.macs.a.claude('-p', `${sid(33)}.jsonl`, [user('2026-12-11T03:00:00Z')]);
    clock += 3600_000;
    const off = async (
      mac: string,
      request: Parameters<typeof s.readMac>[1],
      on: Parameters<typeof s.readMac>[2]
    ) => {
      if (mac === 'c') throw new Error('Connection timed out');
      return s.readMac(mac, request, on);
    };
    const report = await s.run({ readMac: off, now: () => new Date(clock) });
    expect(report.errors.join(' ')).toMatch(/c: not read \(Connection timed out\)/);
    expect(rows(s.listPath).some((r) => r.session_id === sid(31) && r.mac === 'c')).toBe(true);
    expect(rows(s.listPath).some((r) => r.session_id === sid(33))).toBe(true);
    const c = db(s.listPath).prepare("SELECT * FROM macs WHERE mac = 'c'").get() as Record<
      string,
      string
    >;
    expect(c.last_good).toBe(goodBefore);
    expect(c.last_try).not.toBe(goodBefore);
    expect(c.why_failed).toBe('Connection timed out');
    const a = db(s.listPath).prepare("SELECT * FROM macs WHERE mac = 'a'").get() as Record<
      string,
      string
    >;
    expect(a.last_good).toBe(a.last_try);
    expect(a.why_failed).toBeNull();
  });

  it('a row is never dropped because a file has gone: the place is marked gone', async () => {
    const s = setup();
    baseline(s);
    s.macs.a.claude('-p', `${sid(34)}.jsonl`, [user('2026-11-10T03:00:00Z')]);
    s.macs.a.angeleye(sid(34), [user('2026-11-10T03:00:00Z')]);
    await s.run();
    rmSync(join(s.macs.a.home, '.claude/projects/-p', `${sid(34)}.jsonl`));
    await s.run();
    let row = rows(s.listPath).find((r) => r.session_id === sid(34))!;
    expect(places(row).map((p) => [p.place, p.gone])).toEqual([
      ['claude', true],
      ['angeleye', false],
    ]);
    rmSync(join(s.macs.a.home, '.claude/angeleye/raw-transcripts', `${sid(34)}.jsonl`));
    await s.run();
    row = rows(s.listPath).find((r) => r.session_id === sid(34))!;
    expect(places(row).every((p) => p.gone)).toBe(true);
    expect(daysOf(s.listPath, 'a', sid(34))).toEqual(['2026-11-10']);
  });

  it('0 files from a place that should have some is an error, and changes nothing for that place', async () => {
    const s = setup();
    baseline(s);
    s.macs.a.claude('-p', `${sid(35)}.jsonl`, [user('2026-11-10T03:00:00Z')]);
    await s.run();
    rmSync(join(s.macs.b.home, 'claude-transcript-store/a-copy'), { recursive: true });
    put(join(s.macs.b.home, 'claude-transcript-store/a-copy/projects/.keep'), '');
    const report = await s.run();
    expect(report.errors.join(' ')).toMatch(/b: .*store-a-copy: 0 files/);
    expect(rows(s.listPath).some((r) => r.session_id === sid(902))).toBe(true);
    const row = rows(s.listPath).find((r) => r.session_id === sid(902))!;
    expect(places(row).some((p) => p.gone)).toBe(false);
    const b = db(s.listPath).prepare("SELECT * FROM macs WHERE mac = 'b'").get() as Record<
      string,
      string
    >;
    expect(b.why_failed).toMatch(/0 files/);
  });

  it('prints counts per Mac and per place, and the files and lines it could not read', async () => {
    const s = setup();
    baseline(s);
    s.macs.a.claude('-p', `${sid(36)}.jsonl`, [
      '{"type":"user","timest',
      user('2026-11-10T03:00:00Z'),
    ]);
    const report = await s.run();
    const a = report.macs.find((m) => m.mac === 'a')!;
    expect(a.places.claude).toMatchObject({ files: 2, parsed: 2 });
    expect(a.places.angeleye).toMatchObject({ files: 1 });
    expect(a.badLines).toBe(1);
    expect(a.unreadable).toEqual([]);
    expect(report.macs.find((m) => m.mac === 'b')!.places['store-a-copy']).toMatchObject({
      files: 1,
      conversations: 1,
    });
  });

  it('a run that stops before the end leaves the old list whole', async () => {
    const s = setup();
    baseline(s);
    await s.run();
    const before = readFileSync(s.listPath);
    s.macs.a.claude('-p', `${sid(37)}.jsonl`, [user('2026-11-10T03:00:00Z')]);
    await expect(
      s.run({
        beforeSwap: () => {
          throw new Error('stopped');
        },
      })
    ).rejects.toThrow('stopped');
    expect(readFileSync(s.listPath).equals(before)).toBe(true);
    expect(existsSync(`${s.listPath}.new`)).toBe(false);
  });

  it('keeps the list folder private (700) and the file private (600), and the server’s door cannot write', async () => {
    const s = setup();
    baseline(s);
    await s.run();
    expect(statSync(dirname(s.listPath)).mode & 0o777).toBe(0o700);
    expect(statSync(s.listPath).mode & 0o777).toBe(0o600);
    const open = openReadOnly(s.listPath)!;
    expect(() => open.exec("INSERT INTO meta (key, value) VALUES ('x', 'y')")).toThrow();
    expect(() => open.exec('DELETE FROM conversations')).toThrow();
    open.close();
  });
});

describe('FIX-1: read again, and not read is not gone', () => {
  it('facts from an older reader are read again by themselves, without --full', async () => {
    const s = setup();
    baseline(s);
    await s.run();
    const w = new DatabaseSync(s.listPath);
    w.exec("UPDATE files SET facts = json_set(facts, '$.v', 1) WHERE facts IS NOT NULL");
    w.close();
    const report = await s.run();
    const parsed = report.macs
      .flatMap((m) => Object.values(m.places))
      .reduce((a, p) => a + p.parsed, 0);
    expect(parsed).toBeGreaterThan(5);
    const again = await s.run();
    expect(
      again.macs.flatMap((m) => Object.values(m.places)).reduce((a, p) => a + p.parsed, 0)
    ).toBe(0);
  });

  it('a file that could not be read keeps its old state and is reported, not marked gone', async () => {
    const s = setup();
    baseline(s);
    const file = join(s.macs.a.home, '.claude/projects/-p', `${sid(50)}.jsonl`);
    s.macs.a.claude('-p', `${sid(50)}.jsonl`, [user('2026-11-10T03:00:00Z')]);
    await s.run();
    appendFileSync(file, jsonl([user('2026-11-11T03:00:00Z')]));
    chmodSync(file, 0o000);
    try {
      const report = await s.run();
      expect(report.macs.find((m) => m.mac === 'a')!.unreadable).toHaveLength(1);
      const row = rows(s.listPath).find((r) => r.session_id === sid(50))!;
      expect(places(row).every((p) => !p.gone)).toBe(true);
      expect(daysOf(s.listPath, 'a', sid(50))).toEqual(['2026-11-10']);
    } finally {
      chmodSync(file, 0o644);
    }
  });

  it('a folder that could not be read does not make its files gone', async () => {
    const s = setup();
    baseline(s);
    s.macs.a.claude('-p', `${sid(51)}.jsonl`, [user('2026-11-10T03:00:00Z')]);
    s.macs.a.claude('-p', `${sid(51)}/subagents/agent-1.jsonl`, [
      assistant('2026-11-12T03:00:00Z'),
    ]);
    await s.run();
    const dir = join(s.macs.a.home, '.claude/projects/-p');
    chmodSync(dir, 0o000);
    try {
      const report = await s.run();
      expect(report.macs.find((m) => m.mac === 'a')!.unreadable.length).toBeGreaterThan(0);
      const row = rows(s.listPath).find((r) => r.session_id === sid(51))!;
      expect(places(row).every((p) => !p.gone)).toBe(true);
      expect(daysOf(s.listPath, 'a', sid(51))).toEqual(['2026-11-10', '2026-11-12']);
    } finally {
      chmodSync(dir, 0o755);
    }
  });
});

describe('the settings', () => {
  it('which Mac this is comes from the config, and it must be one of the Macs', () => {
    const ok = parseConfig('{"thisMac":"x","macs":{"x":{}, "y":{"ssh":"y.example"}}}');
    expect(ok.thisMac).toBe('x');
    expect(() => parseConfig('{"thisMac":"z","macs":{"x":{}}}')).toThrow(/not in macs/);
  });
});
