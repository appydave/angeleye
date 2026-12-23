#!/usr/bin/env tsx
/**
 * Put back events that stored sessions have lost. Prints totals only, never text, titles, project
 * names or session ids. Refuses the live data folder unless --live: otherwise work on a copy.
 *
 * Run: npx tsx scripts/repair-sessions.ts --data <dir> [--write] [--undo] [--projects <dir>]
 * Without --write it only reports. --undo takes the put-back rows out again.
 *
 * --live is for ~/.claude/angeleye itself. Writing there is allowed only as the command of the hook
 * holder: npx tsx scripts/hold-hooks.ts -- npx tsx scripts/repair-sessions.ts --data ... --live --write
 */
import { execFileSync } from 'node:child_process';
import { homedir, userInfo } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { repair, undo } from '../server/src/services/repair.service.js';

const { values } = parseArgs({
  options: {
    data: { type: 'string' },
    projects: { type: 'string', default: join(homedir(), '.claude', 'projects') },
    write: { type: 'boolean', default: false },
    undo: { type: 'boolean', default: false },
    live: { type: 'boolean', default: false },
  },
});

/** Whether this process is (or was started by) `pid`. */
function runsUnder(pid: number): boolean {
  for (let at = process.pid; at > 1; ) {
    if (at === pid) return true;
    at = Number(execFileSync('ps', ['-o', 'ppid=', '-p', String(at)], { encoding: 'utf-8' }));
  }
  return false;
}

/** Why a write to the live folder may not go ahead, or null. */
async function holderRefusal(): Promise<string | null> {
  const need =
    'Refused: run this as the command of scripts/hold-hooks.ts, so no hook writes meanwhile';
  const port = Number(process.env.ANGELEYE_HOLD_PORT);
  if (!port) return need;
  // The real hooks post to 5051; another port is only for a test with its own HOME
  if (homedir() === userInfo().homedir && port !== 5051) return `${need} (on port 5051)`;
  try {
    const res = await fetch(`http://[::1]:${port}/_hold`, { signal: AbortSignal.timeout(2000) });
    const { commandPid, drained } = (await res.json()) as { commandPid: number; drained: string };
    if (!commandPid || !runsUnder(commandPid)) return need;
    if (drained !== 'drained' && drained !== 'no-server') {
      return 'Refused: the server could not say its queue was done. Restart it on the new code first';
    }
    return null;
  } catch {
    return need;
  }
}

if (!values.data) {
  console.error('--data <dir> is required');
  process.exit(1);
}

const started = Date.now();
const options = {
  dataDir: values.data,
  projectsDir: values.projects!,
  write: values.write!,
  live: values.live!,
};
try {
  if (values.live) {
    // Spelled out, not merely the same folder: a link could be pointed elsewhere mid-run
    const live = join(homedir(), '.claude', 'angeleye');
    if (resolve(values.data) !== live) throw new Error(`Refused: --live is only for ${live}`);
    const refusal = values.write ? await holderRefusal() : null;
    if (refusal) throw new Error(refusal);
  }
  const report = values.undo ? await undo(options) : await repair(options);
  console.log(JSON.stringify(report, null, 2));
  console.log(
    `${values.write ? 'written' : 'report only, nothing written'}, ${((Date.now() - started) / 1000).toFixed(1)} s`
  );
} catch (err) {
  console.error((err as Error).message);
  process.exit(1);
}
