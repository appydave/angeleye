import { execFile } from 'node:child_process';
import type { Socket } from 'node:net';
import { homedir } from 'node:os';
import type { Plugin, PreviewServer, ViteDevServer } from 'vite';

const plain = (address: string) => address.toLowerCase().replace(/^::ffff:/, '');

export const isThisMac = (address: string | undefined): boolean =>
  !!address &&
  (plain(address) === '::1' || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(plain(address)));

interface Device {
  UserID?: number;
  TailscaleIPs?: string[] | null;
  Tags?: string[] | null;
}

/** Tailscale addresses of the devices signed in as the same person as this Mac. Other people share the network. */
export function ownDevices(status: {
  Self?: Device;
  Peer?: Record<string, Device> | null;
}): string[] {
  const user = status.Self?.UserID;
  if (!user) return [];
  return [status.Self, ...Object.values(status.Peer ?? {})]
    .filter((d): d is Device => d?.UserID === user && !d.Tags?.length)
    .flatMap((d) => d.TailscaleIPs ?? [])
    .map(plain);
}

export function mayAnswer(
  own: ReadonlySet<string>,
  reachedOn?: string,
  cameFrom?: string
): boolean {
  return [reachedOn, cameFrom].every((a) => isThisMac(a) || (!!a && own.has(plain(a))));
}

const TAILSCALE = [
  `${homedir()}/.local/bin/tailscale`,
  '/usr/local/bin/tailscale',
  '/Applications/Tailscale.app/Contents/MacOS/Tailscale',
];

function readOwnDevices(done: (own: string[]) => void, [command, ...rest] = TAILSCALE): void {
  if (!command) return;
  execFile(command, ['status', '--json'], { timeout: 5000, maxBuffer: 1e7 }, (error, out) => {
    try {
      if (error) throw error;
      done(ownDevices(JSON.parse(out)));
    } catch {
      readOwnDevices(done, rest);
    }
  });
}

/**
 * The page passes requests on to the conversation data, so it answers only this Mac and the owner's own
 * Tailscale devices, never an office, home or café network. Both ends are checked before anything is read.
 * Until Tailscale has answered, or when it is off, only this Mac gets in.
 */
export function ownNetworkOnly(): Plugin {
  const guard = (server: ViteDevServer | PreviewServer) => {
    let own: ReadonlySet<string> = new Set();
    const refresh = () => readOwnDevices((list) => (own = new Set(list)));
    refresh();
    const timer = setInterval(refresh, 60_000);
    timer.unref();
    server.httpServer?.on('close', () => clearInterval(timer));
    server.httpServer?.prependListener('connection', (socket: Socket) => {
      if (!mayAnswer(own, socket.localAddress, socket.remoteAddress)) socket.destroy();
    });
  };
  return { name: 'own-network-only', configureServer: guard, configurePreviewServer: guard };
}
