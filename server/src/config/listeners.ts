/**
 * Which listeners on the port are in the way of a server binding `host`, from
 * `lsof -nP -iTCP:<port> -sTCP:LISTEN -F ptn`. A listener on some other address is left alone: the
 * hook holder (scripts/hold-hooks.ts) is on [::1] while the server, on 127.0.0.1, restarts.
 */
export function listenersToClear(lsof: string, host: string, port: number | string): string[] {
  const names = new Set([`*:${port}`]);
  if (host === 'localhost') names.add(`127.0.0.1:${port}`).add(`[::1]:${port}`);
  else names.add(`${host.includes(':') ? `[${host}]` : host}:${port}`);

  const pids = new Set<string>();
  let pid = '';
  let type = '';
  for (const line of lsof.split('\n')) {
    const value = line.slice(1);
    if (line.startsWith('p')) pid = value;
    else if (line.startsWith('t')) type = value;
    else if (
      line.startsWith('n') &&
      (names.has(value) || (host === '0.0.0.0' && type === 'IPv4'))
    ) {
      pids.add(pid);
    }
  }
  return [...pids];
}
