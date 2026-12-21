/**
 * npm run watchers:dry-run -- <YYYY-MM-DD> [--gates-only] [--store] [--only=id,id]
 * npm run watchers:weekly
 */
import { seedSettings, loadConfig } from '../services/watchers/config.js';
import { dryRun } from '../services/watchers/dry-run.js';
import { closePromises } from '../services/watchers/promises-close.js';
import { weekly } from '../services/watchers/weekly.js';

const [command, ...args] = process.argv.slice(2);

await seedSettings();
await loadConfig();

if (command === 'dry-run') {
  const day = args.find((a) => /^\d{4}-\d\d-\d\d$/.test(a));
  if (!day) throw new Error('usage: watchers:dry-run -- YYYY-MM-DD [--gates-only] [--store]');
  const result = await dryRun(day, {
    model: !args.includes('--gates-only'),
    store: args.includes('--store'),
    only: args
      .find((a) => a.startsWith('--only='))
      ?.slice(7)
      .split(','),
  });
  console.log(`sessions ${result.sessions}, findings ${result.findings.length}`);
  console.log(`report: ${result.reportPath}`);
} else if (command === 'weekly') {
  const { report, reviewPath, reportPath } = await weekly();
  console.table(report.watchers.map(({ tokens: _tokens, ...w }) => w));
  console.log(`report: ${reportPath}\nreview: ${reviewPath}`);
} else if (command === 'close-promises') {
  console.log(await closePromises());
} else {
  throw new Error('usage: watchers.ts dry-run|weekly|close-promises');
}
process.exit(0);
