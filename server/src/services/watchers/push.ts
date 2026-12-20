/** Push sinks. Every one is OFF until push.enabled is set by hand in watchers.json. */
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import type { Finding, PromiseRecord, WatcherSettings } from '@appystack/shared';

export type Exec = (cmd: string, args: string[]) => Promise<unknown>;
const run: Exec = (cmd, args) => promisify(execFile)(cmd, args, { timeout: 30_000 });

const TODO_DIR = '/Users/davidcruwys/dev/ad/brains/openrig/rigs/exec/coord';

export interface PushDeps {
  exec?: Exec;
  wait?: (ms: number) => Promise<void>;
  todoStore?: () => Promise<string>;
}

async function retry(fn: () => Promise<unknown>, wait: (ms: number) => Promise<void>) {
  for (let attempt = 1; ; attempt++) {
    try {
      await fn();
      return;
    } catch (err) {
      if (attempt >= 3) throw err;
      await wait(200_000);
    }
  }
}

/** Frustration -> Sage: the 12-word evidence, never the typed line. */
export function sageRow(f: Finding, lineChars: number): string {
  return JSON.stringify({
    kind: 'frustration',
    at: f.ts,
    session_id: f.session_id,
    project: f.project,
    score: f.answer.frustration,
    cause: f.answer.cause,
    evidence: f.evidence,
    line_chars: lineChars,
  });
}

export function todoAddArgs(p: PromiseRecord): string[] {
  return [
    `${TODO_DIR}/tools/todo.py`,
    'add',
    p.id,
    `agent:${p.project}`,
    'run',
    `Promised: ${p.what} (${p.project})`,
  ];
}

export async function push(
  watcher: WatcherSettings,
  finding: Finding,
  extra: { lineChars?: number; promise?: PromiseRecord },
  deps: PushDeps = {}
): Promise<'ok' | 'sink_failed' | null> {
  if (!watcher.push.enabled || watcher.mode !== 'live') return null;
  const exec = deps.exec ?? run;
  const wait = deps.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms).unref()));
  try {
    if (watcher.push.target === 'sage') {
      const row = sageRow(finding, extra.lineChars ?? 0);
      await retry(() => exec('rig', ['send', 'sage@inner-circle', row]), wait);
    } else if (watcher.push.target === 'todo' && extra.promise) {
      // todo.py add was not shown to refuse a repeated id, so check the store first.
      const store = await (
        deps.todoStore ?? (() => readFile(`${TODO_DIR}/todo/live.json`, 'utf-8'))
      )();
      if (!store.includes(`"${extra.promise.id}"`)) {
        await exec('python3', todoAddArgs(extra.promise));
      }
    } else {
      return null;
    }
    return 'ok';
  } catch {
    return 'sink_failed';
  }
}
