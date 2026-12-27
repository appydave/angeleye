import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { MacConfig, Root } from './config.js';

export interface KnownFile {
  place: string;
  rel: string;
  size: number;
  mtimeMs: number;
}

export interface ReaderRecord {
  t: 'root' | 'f' | 'err' | 'done' | 'fatal';
  [key: string]: unknown;
}

export interface ReadRequest {
  roots: Root[];
  known: KnownFile[];
  full: boolean;
  concurrency: number;
}

/** Reads one Mac and hands back what the reader said. Throws when the Mac could not be read through to its end. */
export type ReadMac = (
  mac: string,
  request: ReadRequest,
  onRecord: (r: ReaderRecord) => void
) => Promise<void>;

const READER_FILE = fileURLToPath(new URL('./reader.cjs', import.meta.url));
const TIME_LIMIT_MS = 15 * 60 * 1000;

/** The reader as one argument: nothing is copied to the other Mac, and there is nothing there to remove. */
export function readerCommand(source = readFileSync(READER_FILE, 'utf8')): string {
  const b64 = Buffer.from(source, 'utf8').toString('base64');
  return `process.env.CONVERSATION_LIST_READER='1';eval(Buffer.from('${b64}','base64').toString())`;
}

export interface SpawnOptions {
  limitMs?: number;
  /** Environment for a reader run on this machine (tests point HOME at a made-up Mac). */
  env?: (mac: string) => NodeJS.ProcessEnv | undefined;
  /** Which Macs are read by running the reader here instead of over ssh. */
  isLocal?: (mac: string) => boolean;
}

/** The command that reads one Mac. The reader goes in as an argument, so nothing is put on the other Mac. */
export function commandFor(
  mac: string,
  conf: MacConfig,
  local: boolean,
  program = readerCommand()
): { command: string; args: string[] } {
  const node = conf.node ?? 'node';
  if (local) return { command: 'nice', args: ['-n', '15', node, '-e', program] };
  return {
    command: 'ssh',
    args: [
      '-o',
      'BatchMode=yes',
      '-o',
      'ConnectTimeout=10',
      '-o',
      'ServerAliveInterval=15',
      '-o',
      'ServerAliveCountMax=3',
      conf.ssh ?? mac,
      `nice -n 15 ${node} -e "${program}"`,
    ],
  };
}

/** Runs the reader here, or over ssh on another Mac, and speaks to it in JSON lines. */
export function makeSpawnReader(
  thisMac: string,
  macs: Record<string, MacConfig>,
  options: SpawnOptions = {}
): ReadMac {
  const limitMs = options.limitMs ?? TIME_LIMIT_MS;
  return (mac, request, onRecord) =>
    new Promise<void>((resolve, reject) => {
      const conf = macs[mac];
      if (!conf) return reject(new Error(`unknown Mac ${mac}`));
      const local = options.isLocal ? options.isLocal(mac) : mac === thisMac;
      const { command, args } = commandFor(mac, conf, local);
      const child = spawn(command, args, {
        stdio: ['pipe', 'pipe', 'pipe'],
        env: local ? { ...process.env, ...options.env?.(mac) } : process.env,
      });
      let finished = false;
      let sawDone = false;
      let stderr = '';
      let rest = '';
      const end = (error?: Error) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        child.stdin.destroy();
        child.kill('SIGTERM');
        if (error) reject(error);
        else resolve();
      };
      const timer = setTimeout(
        () => end(new Error(`no answer in ${Math.round(limitMs / 1000)} s`)),
        limitMs
      );
      child.stderr.on('data', (d: Buffer) => (stderr = (stderr + d.toString()).slice(-400)));
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (d: string) => {
        rest += d;
        let i: number;
        while ((i = rest.indexOf('\n')) >= 0) {
          const line = rest.slice(0, i);
          rest = rest.slice(i + 1);
          if (!line) continue;
          let record: ReaderRecord;
          try {
            record = JSON.parse(line) as ReaderRecord;
          } catch {
            continue;
          }
          if (record.t === 'fatal') return end(new Error(`reader failed: ${String(record.err)}`));
          onRecord(record);
          if (record.t === 'done') {
            sawDone = true;
            end();
          }
        }
      });
      child.on('error', (err) => end(err));
      child.on('close', (code) => {
        if (!sawDone)
          end(new Error(stderr.trim().split('\n').pop() || `reader stopped (exit ${code})`));
      });
      child.stdin.on('error', () => undefined);
      // The reader stops by itself when this pipe closes, so it is kept open until the reader says done
      child.stdin.write(
        `${JSON.stringify({ cmd: 'scan', roots: request.roots.map(({ id, kind, path, layout }) => ({ id, kind, path, layout })), concurrency: request.concurrency, full: request.full })}\n`
      );
      const known = request.full ? [] : request.known;
      for (let i = 0; i < known.length; i += 2000) {
        child.stdin.write(
          known
            .slice(i, i + 2000)
            .map((k) => JSON.stringify({ k: `${k.place}|${k.rel}`, s: k.size, m: k.mtimeMs }))
            .join('\n') + '\n'
        );
      }
      child.stdin.write('{"cmd":"go"}\n');
    });
}
