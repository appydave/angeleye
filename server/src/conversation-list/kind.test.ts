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
