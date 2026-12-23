import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import { repair } from './repair.service.js';
import type * as SessionEvents from './session-events.js';

// A reader that loses the first stored row as soon as a put-back row is there
vi.mock('./session-events.js', async (importOriginal) => {
  const actual = await importOriginal<typeof SessionEvents>();
  return {
    ...actual,
    mergeLines: (...args: Parameters<typeof actual.mergeLines>) => {
      const out = actual.mergeLines(...args);
      return out.some((l) => l.event?.repaired) ? out.slice(1) : out;
    },
  };
});

describe('the repair checks its own result', () => {
  it('does not write a session that would lose an event from view', async () => {
    const root = await mkdtemp(join(tmpdir(), 'angeleye-viewcheck-'));
    const data = join(root, 'data');
    for (const d of ['data/sessions', 'data/archive', 'projects/-made-up']) {
      await mkdir(join(root, d), { recursive: true });
    }
    const archive = join(data, 'archive', 'session-s.jsonl');
    const stored = `${JSON.stringify({ id: 'p1', ts: '2026-01-01T00:00:00.000Z', event: 'stop' })}\n`;
    await writeFile(join(data, 'registry.json'), JSON.stringify({ s: {} }));
    await writeFile(archive, stored);
    await writeFile(
      join(root, 'projects', '-made-up', 's.jsonl'),
      `${JSON.stringify({ type: 'user', uuid: 'u', timestamp: '2026-01-01T00:05:00.000Z', message: { content: 'a question' } })}\n`
    );

    const report = await repair({
      dataDir: data,
      projectsDir: join(root, 'projects'),
      write: true,
    });

    expect(report).toMatchObject({ refused: 1, touched: 0, added: { events: 0 } });
    expect(await readFile(archive, 'utf-8')).toBe(stored);
    await rm(root, { recursive: true, force: true });
  });
});
