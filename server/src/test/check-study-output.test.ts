import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it, expect, afterEach } from 'vitest';

const SCRIPT = path.resolve(import.meta.dirname, '../../../scripts/check-study-output.mjs');
const dirs: string[] = [];

// Git hooks export GIT_DIR and friends; without this the planted repo would be the real one.
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')));

function check(file: string, content: string) {
  const dir = mkdtempSync(path.join(tmpdir(), 'study-check-'));
  dirs.push(dir);
  execFileSync('git', ['init', '-q'], { cwd: dir, env });
  mkdirSync(path.join(dir, path.dirname(file)), { recursive: true });
  writeFileSync(path.join(dir, file), content);
  execFileSync('git', ['add', '-f', file], { cwd: dir, env });
  return spawnSync('node', [SCRIPT, '--staged'], { cwd: dir, env, encoding: 'utf8' });
}

// Built at run time so this file does not trip the check itself.
const id = (n: number) => `9f3c7a1${n}-4b2d-4e8a-9c6f-1d5e8b7a2c4${n}`;

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('check-study-output', () => {
  it.each([
    'analysis/notes.md',
    'docs/planning/plan.md',
    'docs/intelligence/patterns.md',
    'docs/observations/one.md',
    'scripts/precomputed/batch.json',
    'memory/note.md',
    '.paperclip/spec.md',
    'scripts/w15-session-ids.txt',
    'zz-planted.json',
    'x.md',
    'anywhere/dump.jsonl',
    'anywhere/registry.bak',
    '.env.bak-2026-01-01',
  ])('refuses %s', (file) => {
    const run = check(file, 'hello\n');
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('appyrigs/runs/angeleye-study/');
  });

  it.each([
    ['a sessionId key', ['{"session', 'Id": "a"}'].join('')],
    ['a transcript_path key', ['{"transcript', '_path": "a"}'].join('')],
    ['a transcript folder', ['~/.claude/', 'projects/-Users-someone'].join('')],
    ['four session ids', [1, 2, 3, 4].map(id).join('\n')],
  ])('refuses %s', (_name, content) => {
    expect(check('src/file.txt', content).status).toBe(1);
  });

  it('passes a normal file with a few ids', () => {
    expect(check('src/file.ts', [1, 2, 3].map(id).join('\n')).status).toBe(0);
  });
});
