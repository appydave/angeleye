import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  appendFile,
  chmod,
  mkdir,
  mkdtemp,
  open,
  readdir,
  readFile,
  rm,
  statfs,
  writeFile,
} from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { randomFillSync } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { backupUpstreamJSONL } from './sessions.service.js';
import { _rawTranscriptsDir, _setDataDir } from './registry.service.js';
import { encodeProjectPath } from './claude-paths.js';
import { logger } from '../config/logger.js';

// A switch that makes `cp` fail after writing part of its output, as a real failure could.
const cp = vi.hoisted(() => ({ fails: false }));
vi.mock('node:child_process', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:child_process')>();
  const { writeFileSync } = await import('node:fs');
  const execFile = (file: string, args: string[], done: (err: Error | null) => void) => {
    if (cp.fails && file === '/bin/cp') {
      writeFileSync(args[args.length - 1], 'half');
      return done(new Error('made-up cp failure'));
    }
    return real.execFile(file, args, done);
  };
  return { ...real, execFile };
});

const ID = 'made-up-session';
const PROJECT = '/made/up/project';

let root: string;
let original: string;
let copy: string;
const realHome = process.env.HOME;

beforeEach(async () => {
  cp.fails = false;
  root = await mkdtemp(join(tmpdir(), 'angeleye-copy-'));
  process.env.HOME = root;
  _setDataDir(join(root, 'data'));
  await mkdir(_rawTranscriptsDir(), { recursive: true });
  const dir = join(root, '.claude', 'projects', encodeProjectPath(PROJECT));
  await mkdir(dir, { recursive: true });
  original = join(dir, `${ID}.jsonl`);
  copy = join(_rawTranscriptsDir(), `${ID}.jsonl`);
  await writeFile(original, '{"type":"user","n":1}\n');
});

afterEach(async () => {
  process.env.HOME = realHome;
  vi.restoreAllMocks();
  await rm(root, { recursive: true, force: true });
});

const backup = () => backupUpstreamJSONL(ID, PROJECT);
const leftBehind = async () => await readdir(_rawTranscriptsDir());

describe('backupUpstreamJSONL copy', () => {
  it('has the same content as the original', async () => {
    await backup();
    expect(await readFile(copy, 'utf-8')).toBe('{"type":"user","n":1}\n');
    expect(await leftBehind()).toEqual([`${ID}.jsonl`]);
  });

  it('replaces an older copy with a longer original', async () => {
    await backup();
    await appendFile(original, '{"type":"assistant","n":2}\n');
    await backup();
    expect(await readFile(copy, 'utf-8')).toBe(await readFile(original, 'utf-8'));
  });

  it('stays whole after the original grows and is deleted', async () => {
    await backup();
    await appendFile(original, '{"type":"assistant","n":2}\n');
    await rm(original);
    expect(await readFile(copy, 'utf-8')).toBe('{"type":"user","n":1}\n');
  });

  it('writes a full copy and warns once when cp fails', async () => {
    const warn = vi.spyOn(logger, 'warn');
    cp.fails = true;
    await backup();
    expect(await readFile(copy, 'utf-8')).toBe('{"type":"user","n":1}\n');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(await leftBehind()).toEqual([`${ID}.jsonl`]);
  });

  it('keeps the older copy and no temporary file when the copy cannot be made', async () => {
    await backup();
    cp.fails = true;
    await chmod(original, 0o000);
    await expect(backup()).rejects.toThrow();
    expect(await readFile(copy, 'utf-8')).toBe('{"type":"user","n":1}\n');
    expect(await leftBehind()).toEqual([`${ID}.jsonl`]);
  });

  it('copes with two copies of one session at once', async () => {
    await writeFile(original, '{"type":"user"}\n'.repeat(50_000));
    await Promise.all([backup(), backup()]);
    expect(await readFile(copy, 'utf-8')).toBe(await readFile(original, 'utf-8'));
    expect(await leftBehind()).toEqual([`${ID}.jsonl`]);
  });

  it.runIf(process.platform === 'darwin')(
    'takes no room for a 200 MB file',
    async () => {
      const file = await open(original, 'w');
      const chunk = Buffer.alloc(10 * 1024 * 1024);
      for (let i = 0; i < 20; i++) await file.write(randomFillSync(chunk));
      await file.close();
      const free = async () => {
        execFileSync('/bin/sync');
        const fs = await statfs(root);
        return fs.bavail * fs.bsize;
      };
      // Other programs write to this disk too, so it gets three tries.
      const usedMB: number[] = [];
      for (let attempt = 0; attempt < 3; attempt++) {
        await rm(copy, { force: true });
        const before = await free();
        await backup();
        usedMB.push(Math.round((before - (await free())) / 1e6));
        if (usedMB[attempt] <= 50) break;
      }
      expect(Math.min(...usedMB), `MB used per try: ${usedMB.join(', ')}`).toBeLessThanOrEqual(50);
    },
    120_000
  );
});
