/**
 * Refreshes the conversation list: `npm run conversation-list:refresh -- [--full] [--config FILE] [--list FILE]`.
 * By hand, on the Mac that keeps the list. It only reads conversations.
 */
import { loadConfig, defaultConfigPath, defaultListPath } from '../conversation-list/config.js';
import { refresh, type RefreshReport } from '../conversation-list/refresh.js';
import { makeSpawnReader } from '../conversation-list/transport.js';

function flag(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

export function printReport(report: RefreshReport, seconds: number): void {
  const out = (line = '') => process.stdout.write(`${line}\n`);
  for (const mac of report.macs) {
    out(`${mac.mac}: ${mac.ok ? 'read' : `NOT FULLY READ (${mac.why})`}`);
    for (const [place, c] of Object.entries(mac.places)) {
      out(
        `  ${place.padEnd(22)} files ${c.files}  read ${c.parsed}  unchanged ${c.unchanged}  other ${c.other}  gone ${c.gone}  conversations ${c.conversations}`
      );
    }
    out(
      `  files that could not be read: ${mac.unreadable.length}; lines that could not be parsed: ${mac.badLines}; long message lines with no time: ${mac.longLinesNoTime}`
    );
  }
  out(
    `conversations listed: ${report.conversations}; without a usable line (not listed): ${report.withoutUsableLine}; agent files with no owner: ${report.orphanFiles}`
  );
  for (const e of report.errors) out(`ERROR: ${e}`);
  out(`${seconds.toFixed(1)} s`);
}

async function main() {
  const config = loadConfig(flag('--config') ?? defaultConfigPath());
  const listPath = flag('--list') ?? config.listPath ?? defaultListPath();
  const started = Date.now();
  const report = await refresh({
    config,
    listPath,
    full: process.argv.includes('--full'),
    readMac: makeSpawnReader(config.thisMac, config.macs),
  });
  printReport(report, (Date.now() - started) / 1000);
  process.exit(report.errors.length ? 2 : 0);
}

main().catch((err: unknown) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
