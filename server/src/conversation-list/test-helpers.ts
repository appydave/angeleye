/** Made-up Macs for tests: a home folder with the places the reader looks in. Nothing here is real data. */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { ListConfig } from './config.js';
import { makeSpawnReader } from './transport.js';

export const sid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export type Entry = Record<string, unknown>;

export const user = (ts: string, text = 'hello there', extra: Entry = {}): Entry => ({
  type: 'user',
  timestamp: ts,
  cwd: '/work/demo-app',
  message: { role: 'user', content: text },
  ...extra,
});
export const assistant = (ts: string, extra: Entry = {}): Entry => ({
  type: 'assistant',
  timestamp: ts,
  message: { role: 'assistant', content: [{ type: 'text', text: 'ok' }] },
  ...extra,
});

export const jsonl = (entries: (Entry | string)[]) =>
  entries.map((e) => (typeof e === 'string' ? e : JSON.stringify(e))).join('\n') + '\n';

export function tempDir(prefix = 'cl-test-'): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

export function put(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

export interface FakeMac {
  home: string;
  claude(project: string, relative: string, entries: (Entry | string)[]): void;
  store(folder: string, project: string, relative: string, entries: (Entry | string)[]): void;
  angeleye(id: string, entries: (Entry | string)[]): void;
  /** A file that is not a conversation line file, such as a saved tool result. */
  claudeFile(project: string, relative: string, content: string): void;
}

export function fakeMac(root: string, name: string): FakeMac {
  const home = join(root, name);
  mkdirSync(join(home, '.claude/projects'), { recursive: true });
  mkdirSync(join(home, '.claude/angeleye/raw-transcripts'), { recursive: true });
  return {
    home,
    claude: (project, relative, entries) =>
      put(join(home, '.claude/projects', project, relative), jsonl(entries)),
    store: (folder, project, relative, entries) =>
      put(
        join(home, 'claude-transcript-store', folder, 'projects', project, relative),
        jsonl(entries)
      ),
    angeleye: (id, entries) =>
      put(join(home, '.claude/angeleye/raw-transcripts', `${id}.jsonl`), jsonl(entries)),
    claudeFile: (project, relative, content) =>
      put(join(home, '.claude/projects', project, relative), content),
  };
}

/** Three made-up Macs that are all read by running the reader here, each with its own HOME. */
export function threeMacs(root: string) {
  const macs = { a: fakeMac(root, 'a'), b: fakeMac(root, 'b'), c: fakeMac(root, 'c') };
  const config: ListConfig = {
    thisMac: 'a',
    macs: {
      a: { stores: {}, angeleye: true, label: 'Mac A' },
      b: { stores: { 'a-copy': 'a', 'b-copy': 'b' }, angeleye: true, label: 'Mac B' },
      c: { stores: {}, angeleye: true, label: 'Mac C' },
    },
  };
  const readMac = makeSpawnReader('a', config.macs, {
    isLocal: () => true,
    env: (mac) => ({ HOME: macs[mac as keyof typeof macs].home }),
  });
  return { macs, config, readMac, listPath: join(root, 'list', 'list.sqlite') };
}
