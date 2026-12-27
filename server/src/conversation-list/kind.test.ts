import { createRequire } from 'node:module';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isScriptedRun } from '../services/scripted.service.js';
import { distil, kindOf, type RawFacts } from './aggregate.js';
import { assistant, jsonl, put, tempDir, user, type Entry } from './test-helpers.js';

const require = createRequire(import.meta.url);
const reader = require('./reader.cjs') as { scanFile: (p: string) => Promise<RawFacts> };

const sdk = { entrypoint: 'sdk-cli', promptSource: 'sdk' };
const cases: [string, Entry[]][] = [
  [
    'one message sent by the SDK',
    [
      user('2026-11-01T01:00:00Z', 'do it', sdk),
      assistant('2026-11-01T01:01:00Z', { entrypoint: 'sdk-cli' }),
    ],
  ],
  [
    'two messages',
    [user('2026-11-01T01:00:00Z', 'a', sdk), user('2026-11-01T01:01:00Z', 'b', sdk)],
  ],
  [
    'typed in the terminal',
    [user('2026-11-01T01:00:00Z', 'a', { entrypoint: 'cli', promptSource: 'user' })],
  ],
  [
    'an entrypoint that is not the SDK',
    [
      user('2026-11-01T01:00:00Z', 'a', sdk),
      assistant('2026-11-01T01:01:00Z', { entrypoint: 'cli' }),
    ],
  ],
  ['an app chat folder', [user('2026-11-01T01:00:00Z', 'a', { ...sdk, cwd: '/work/thing.fli' })]],
  ['sent through Buzz', [user('2026-11-01T01:00:00Z', '[Base] hello', sdk)]],
  ['no prompt source', [user('2026-11-01T01:00:00Z', 'a', { entrypoint: 'sdk-cli' })]],
  [
    'a message that is only a harness reminder',
    [user('2026-11-01T01:00:00Z', '<system-reminder>x</system-reminder>', sdk)],
  ],
];

describe('script or typed: the same answer as the app’s own isScriptedRun', () => {
  it.each(cases)('%s', async (_name, entries) => {
    const path = join(tempDir(), 'x.jsonl');
    put(path, jsonl(entries));
    const facts = distil(await reader.scanFile(path));
    expect(facts.scripted).toBe(await isScriptedRun(entries.map((e) => JSON.stringify(e))));
    expect(kindOf(facts)).toBe(
      facts.scripted ? 'script' : facts.messages > 0 ? 'typed' : 'unknown'
    );
  });
});

describe('long first messages (FIX-1)', () => {
  const scan = async (entries: (Entry | string)[]) => {
    const path = join(tempDir(), 'x.jsonl');
    put(path, jsonl(entries));
    return distil(await reader.scanFile(path));
  };
  const pad = (n: number) => 'filler words '.repeat(Math.ceil(n / 13)).slice(0, n);

  it('a script run whose first message is 100 KB is a script, with a name', async () => {
    const f = await scan([
      user('2026-11-01T01:00:00Z', `Summarise this. ${pad(100_000)}`, sdk),
      assistant('2026-11-01T01:01:00Z', { entrypoint: 'sdk-cli' }),
    ]);
    expect(kindOf(f)).toBe('script');
    expect(f.typed).toMatch(/^Summarise this\./);
  });

  it('a typed conversation that starts with a 100 KB paste is typed, with a name', async () => {
    const f = await scan([
      user('2026-11-01T01:00:00Z', `My notes: ${pad(100_000)}`, {
        entrypoint: 'cli',
        promptSource: 'user',
      }),
    ]);
    expect(kindOf(f)).toBe('typed');
    expect(f.typed).toMatch(/^My notes:/);
    expect(f.typed!.length).toBeLessThanOrEqual(80);
  });

  it('a 60 MB first line does not blow the memory, and still tells a script and gives a name', async () => {
    const path = join(tempDir(), 'big.jsonl');
    const head =
      '{"type":"user","entrypoint":"sdk-cli","promptSource":"sdk","cwd":"/work/demo-app","timestamp":"2026-11-01T01:00:00Z","message":{"role":"user","content":"START ';
    const { createWriteStream } = await import('node:fs');
    await new Promise<void>((resolve, reject) => {
      const out = createWriteStream(path);
      out.on('error', reject).on('finish', () => resolve());
      out.write(head);
      const block = 'q'.repeat(1 << 20);
      for (let i = 0; i < 60; i++) out.write(block);
      out.write('"}}\n');
      out.end();
    });
    let peak = 0;
    const base = process.memoryUsage().rss;
    const timer = setInterval(() => (peak = Math.max(peak, process.memoryUsage().rss - base)), 5);
    const f = distil(await reader.scanFile(path));
    clearInterval(timer);
    expect(peak).toBeLessThan(45 * 1024 * 1024);
    expect(kindOf(f)).toBe('script');
    expect(f.typed).toMatch(/^START/);
  });

  it('a long tool result after the first message is not taken for another message', async () => {
    const result = {
      type: 'user',
      timestamp: '2026-11-01T01:02:00Z',
      message: { role: 'user', content: [{ type: 'tool_result', content: pad(200_000) }] },
    };
    const f = await scan([
      user('2026-11-01T01:00:00Z', 'do it', sdk),
      result,
      assistant('2026-11-01T01:03:00Z', { entrypoint: 'sdk-cli' }),
    ]);
    expect(kindOf(f)).toBe('script');
  });
});

describe('queued messages count as the app counts them', () => {
  const queued = (ts: string, prompt: string, extra: Entry = {}): Entry => ({
    type: 'attachment',
    timestamp: ts,
    attachment: {
      type: 'queued_command',
      commandMode: 'prompt',
      origin: { kind: 'human' },
      prompt,
      ...extra,
    },
  });
  const cases2: [string, Entry[]][] = [
    [
      'a second message typed while Claude was busy',
      [user('2026-11-01T01:00:00Z', 'first', sdk), queued('2026-11-01T01:01:00Z', 'second one')],
    ],
    [
      'a queued record that repeats an ordinary message',
      [user('2026-11-01T01:00:00Z', 'first', sdk), queued('2026-11-01T01:00:01Z', 'first')],
    ],
    [
      'a queued record from another agent',
      [
        user('2026-11-01T01:00:00Z', 'first', sdk),
        queued('2026-11-01T01:01:00Z', 'other', { origin: { kind: 'agent' } }),
      ],
    ],
    [
      'a queued record through Buzz',
      [user('2026-11-01T01:00:00Z', 'first', sdk), queued('2026-11-01T01:01:00Z', '[Base] hi')],
    ],
  ];
  it.each(cases2)('%s', async (_n, entries) => {
    const path = join(tempDir(), 'q.jsonl');
    put(path, jsonl(entries));
    const facts = distil(await reader.scanFile(path));
    expect(facts.scripted).toBe(await isScriptedRun(entries.map((e) => JSON.stringify(e))));
  });
});
