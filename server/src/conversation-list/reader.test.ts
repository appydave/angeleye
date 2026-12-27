import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { chmodSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { assistant, fakeMac, jsonl, put, sid, tempDir, user } from './test-helpers.js';
import { commandFor, readerCommand } from './transport.js';

const require = createRequire(import.meta.url);
const reader = require('./reader.cjs') as {
  thaiDay: (ms: number) => string;
  classify: (layout: string, rel: string) => { how: string; sid: string | null } | null;
  scanFile: (
    path: string
  ) => Promise<
    Record<string, unknown> & { days: string[]; first: string; last: string; ua: number }
  >;
  poolSize: (n: unknown) => number;
};

describe('the Thai day', () => {
  it.each([
    ['2026-11-30T16:59:59Z', '2026-11-30'],
    ['2026-11-30T17:00:00Z', '2026-12-01'],
    ['2026-11-30T23:30:00Z', '2026-12-01'],
    ['2026-12-31T23:30:00Z', '2027-01-01'],
  ])('%s is %s in Thai time', (utc, day) => expect(reader.thaiDay(Date.parse(utc))).toBe(day));
});

describe('which conversation a file belongs to', () => {
  const id = sid(1);
  it.each([
    ['projects', `-p/${id}.jsonl`, { how: 'main', sid: id }],
    ['projects', `-p/${id}/subagents/agent-x.jsonl`, { how: 'member', sid: id }],
    ['projects', `-p/${id}/tool-results/out.txt`, { how: 'member', sid: id }],
    ['projects', '-p/agent-abc.jsonl', { how: 'agent', sid: null }],
    ['projects', '-p/memory/notes.md', null],
    ['projects', `${id}.jsonl`, null],
    ['flat', `${id}.jsonl`, { how: 'main', sid: id }],
    ['flat', 'notes.jsonl', null],
  ])('%s %s', (layout, rel, want) => expect(reader.classify(layout, rel)).toEqual(want));
});

describe('reading a file', () => {
  const file = (name: string, body: string) => {
    const path = join(tempDir(), name);
    put(path, body);
    return path;
  };

  it('counts each Thai day with a user or assistant line, by the line’s own time', async () => {
    const f = await reader.scanFile(
      file(
        'a.jsonl',
        jsonl([
          { type: 'summary', timestamp: '2026-01-05T10:00:00Z' },
          user('2026-11-30T23:30:00Z'),
          assistant('2026-12-02T01:00:00Z'),
        ])
      )
    );
    expect(f.days).toEqual(['2026-12-01', '2026-12-02']);
    expect(f.first).toBe('2026-11-30T23:30:00.000Z');
    expect(f.last).toBe('2026-12-02T01:00:00.000Z');
  });

  it('counts a line that cannot be parsed, and goes on', async () => {
    const f = await reader.scanFile(
      file(
        'b.jsonl',
        jsonl([
          user('2026-11-02T01:00:00Z'),
          '{"type":"user","timest',
          assistant('2026-11-03T01:00:00Z'),
        ])
      )
    );
    expect(f.bad).toBe(1);
    expect(f.days).toEqual(['2026-11-02', '2026-11-03']);
  });

  it('reads the time of a very long line, and not one inside a tool result', async () => {
    const big = JSON.stringify({
      type: 'user',
      message: { role: 'user', content: [{ type: 'tool_result', content: 'x'.repeat(2_500_000) }] },
      uuid: sid(9),
      timestamp: '2026-11-05T05:00:00Z',
      toolUseResult: {
        rows: [{ timestamp: '2030-01-01T00:00:00Z', uuid: sid(8) }],
        pad: 'y'.repeat(200_000),
      },
    });
    const f = await reader.scanFile(file('c.jsonl', jsonl([user('2026-11-04T05:00:00Z'), big])));
    expect(f.days).toEqual(['2026-11-04', '2026-11-05']);
    expect(f.big).toBe(1);
    expect(f.bigNoTime).toBe(0);
  });

  it('a timestamp key inside the message is not the line’s own time either', async () => {
    const big = JSON.stringify({
      type: 'assistant',
      message: {
        content: [
          {
            type: 'tool_use',
            input: { label: 'x', timestamp: '2030-01-01T00:00:00Z', pad: 'z'.repeat(150_000) },
          },
        ],
      },
      uuid: sid(6),
      timestamp: '2026-11-07T05:00:00Z',
    });
    const f = await reader.scanFile(file('f.jsonl', jsonl([user('2026-11-06T05:00:00Z'), big])));
    expect(f.days).toEqual(['2026-11-06', '2026-11-07']);
  });

  it('reads the time when it falls across the edge of two blocks of the file', async () => {
    for (const pad of [1_048_576 - 140, 1_048_576 - 150, 1_048_576 - 160, 1_048_576 - 175]) {
      const big = JSON.stringify({
        type: 'assistant',
        message: { content: 'x'.repeat(pad) },
        uuid: sid(7),
        timestamp: '2026-11-09T05:00:00Z',
      });
      const f = await reader.scanFile(file('d.jsonl', jsonl([user('2026-11-08T05:00:00Z'), big])));
      expect(f.days).toEqual(['2026-11-08', '2026-11-09']);
    }
  });

  it('reports a long message line it could not time, and counts nothing for it', async () => {
    const big = JSON.stringify({ type: 'user', message: { content: 'x'.repeat(9_000_000) } });
    const f = await reader.scanFile(file('e.jsonl', jsonl([big])));
    expect(f.days).toEqual([]);
    expect(f.bigNoTime).toBe(1);
  });
});

describe('the reader as a process', () => {
  const run = (home: string, lines: string[], keepOpen: boolean) =>
    new Promise<{ out: string[]; closedBy: string }>((resolve) => {
      const child = spawn('node', ['-e', readerCommand()], { env: { ...process.env, HOME: home } });
      const out: string[] = [];
      child.stdout.on('data', (d: Buffer) => out.push(...d.toString().split('\n').filter(Boolean)));
      child.on('close', () => resolve({ out, closedBy: 'exit' }));
      child.stdin.write(lines.join('\n') + '\n');
      if (!keepOpen) child.stdin.end();
      else
        setTimeout(() => {
          child.stdin.end();
        }, 1500);
    });
  const spec = (n = 4) =>
    JSON.stringify({
      cmd: 'scan',
      roots: [{ id: 'claude', kind: 'claude', path: '~/.claude/projects', layout: 'projects' }],
      concurrency: n,
    });

  it('stops by itself when its input closes in the middle of a scan', async () => {
    const mac = fakeMac(tempDir(), 'm');
    for (let i = 1; i <= 3000; i++)
      mac.claude('-p', `${sid(i)}.jsonl`, [user('2026-11-02T01:00:00Z')]);
    const result = await new Promise<{ out: string[]; code: number | null; ms: number }>(
      (resolve) => {
        const child = spawn('node', ['-e', readerCommand()], {
          env: { ...process.env, HOME: mac.home },
        });
        const out: string[] = [];
        let at = 0;
        child.stdout.on('data', (d: Buffer) => {
          out.push(...d.toString().split('\n').filter(Boolean));
          // the walk is over and files are being read: the connection drops here
          if (!at && out.some((l) => l.includes('"t":"root"'))) {
            at = Date.now();
            child.stdin.end();
          }
        });
        child.on('close', (code) => resolve({ out, code, ms: Date.now() - at }));
        child.stdin.write([spec(), '{"cmd":"go"}'].join('\n') + '\n');
      }
    );
    expect(result.code).toBe(0);
    expect(result.ms).toBeLessThan(3000);
    expect(result.out.some((l) => l.includes('"t":"done"'))).toBe(false);
  });

  it('finishes a scan, and stops when the input closes after it', async () => {
    const mac = fakeMac(tempDir(), 'm');
    mac.claude('-p', `${sid(1)}.jsonl`, [user('2026-11-02T01:00:00Z')]);
    const result = await run(mac.home, [spec(), '{"cmd":"go"}'], true);
    const done = result.out.map((l) => JSON.parse(l)).find((r) => r.t === 'done');
    expect(done).toMatchObject({ files: 1, parsed: 1 });
  });

  it('needs no more than permission to read: it works on files and folders it could not change', async () => {
    const mac = fakeMac(tempDir(), 'm');
    mac.claude('-p', `${sid(1)}.jsonl`, [user('2026-11-02T01:00:00Z')]);
    const folder = join(mac.home, '.claude/projects/-p');
    chmodSync(join(folder, `${sid(1)}.jsonl`), 0o444);
    chmodSync(folder, 0o555);
    try {
      const result = await run(mac.home, [spec(), '{"cmd":"go"}'], true);
      const records = result.out.map((l) => JSON.parse(l));
      expect(records.filter((r) => r.t === 'err')).toEqual([]);
      expect(records.find((r) => r.t === 'f')?.f.days).toEqual(['2026-11-02']);
    } finally {
      chmodSync(folder, 0o755);
    }
  });

  it('writes nothing, moves nothing and removes nothing', async () => {
    const mac = fakeMac(tempDir(), 'm');
    mac.claude('-p', `${sid(1)}.jsonl`, [user('2026-11-02T01:00:00Z')]);
    mac.claude('-p', `${sid(1)}/subagents/agent-1.jsonl`, [assistant('2026-11-03T01:00:00Z')]);
    const snapshot = () => {
      const all: string[] = [];
      const walk = (d: string) => {
        for (const e of readdirSync(d, { withFileTypes: true })) {
          const p = join(d, e.name);
          if (e.isDirectory()) {
            all.push(`${p} dir ${statSync(p).mtimeMs}`);
            walk(p);
          } else all.push(`${p} ${statSync(p).size} ${statSync(p).mtimeMs}`);
        }
      };
      walk(mac.home);
      return all.sort();
    };
    const before = snapshot();
    await run(mac.home, [spec(), '{"cmd":"go"}'], true);
    expect(snapshot()).toEqual(before);
  });
});

describe('how it is sent and how many run', () => {
  it('never reads more than four files at once', () => {
    expect(reader.poolSize(99)).toBe(4);
    expect(reader.poolSize(2)).toBe(2);
    expect(reader.poolSize(0)).toBe(4);
    expect(reader.poolSize(-3)).toBe(1);
  });

  it('goes over ssh as one argument at low priority, with nothing copied across', () => {
    const { command, args } = commandFor(
      'b',
      { ssh: 'other.example', stores: {}, angeleye: true },
      false,
      'PROGRAM'
    );
    expect(command).toBe('ssh');
    expect(args.at(-1)).toBe('nice -n 15 node -e "PROGRAM"');
    expect(args).toContain('other.example');
    expect(`${command} ${args.join(' ')}`).not.toMatch(/scp|sftp|rsync|cat >|tee /);
    expect(commandFor('a', { stores: {}, angeleye: true }, true, 'PROGRAM')).toEqual({
      command: 'nice',
      args: ['-n', '15', 'node', '-e', 'PROGRAM'],
    });
  });
});
