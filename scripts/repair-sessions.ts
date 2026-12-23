#!/usr/bin/env tsx
/**
 * Put back events that stored sessions have lost. Prints totals only, never text, titles, project
 * names or session ids. Refuses the live data folder: work on a copy.
 *
 * Run: npx tsx scripts/repair-sessions.ts --data <dir> [--write] [--undo] [--projects <dir>]
 * Without --write it only reports. --undo takes the put-back rows out again.
 */
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { repair, undo } from '../server/src/services/repair.service.js';

const { values } = parseArgs({
  options: {
    data: { type: 'string' },
    projects: { type: 'string', default: join(homedir(), '.claude', 'projects') },
    write: { type: 'boolean', default: false },
    undo: { type: 'boolean', default: false },
  },
});

if (!values.data) {
  console.error('--data <dir> is required');
  process.exit(1);
}

const started = Date.now();
const options = { dataDir: values.data, projectsDir: values.projects!, write: values.write! };
try {
  const report = values.undo ? await undo(options) : await repair(options);
  console.log(JSON.stringify(report, null, 2));
  console.log(
    `${values.write ? 'written' : 'report only, nothing written'}, ${((Date.now() - started) / 1000).toFixed(1)} s`
  );
} catch (err) {
  console.error((err as Error).message);
  process.exit(1);
}
