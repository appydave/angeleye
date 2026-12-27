import type { IncomingHttpHeaders } from 'node:http';

const plain = (address: string) =>
  address
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/^::ffff:/, '');
const isLoopback = (address: string) =>
  plain(address) === '::1' || /^127(\.\d{1,3}){3}$/.test(plain(address));
const isLoopbackName = (host: string) => {
  const name = host
    .trim()
    .toLowerCase()
    .replace(/:\d+$/, '')
    .replace(/^\[|\]$/g, '');
  return name === 'localhost' || isLoopback(name);
};

const one = (value: string | string[] | undefined) =>
  Array.isArray(value) ? value.join(',') : value;

/** Headers a proxy or a login proxy adds. Any one of them that this check does not understand is a doubt. */
const CLIENT_ADDRESS_HEADERS = [
  'x-real-ip',
  'x-client-ip',
  'x-cluster-client-ip',
  'cf-connecting-ip',
  'true-client-ip',
  'fastly-client-ip',
  'forwarded-for',
] as const;
const PROXY_MARKERS = [
  'via',
  'tailscale-user-login',
  'tailscale-user-name',
  'tailscale-app-capabilities',
] as const;

/**
 * Is this request from a page on THIS Mac? Anything that could be another Mac says no.
 *
 * The page goes through Vite's proxy, so the server's own socket always shows localhost. The proxy
 * adds the real address (`xfwd`), so the answer comes from the headers it forwards: there must be an
 * address, every address in it, and the host the browser asked for, must be this Mac's loopback. No
 * address, a header that cannot be read, or one this check does not know, counts as another Mac.
 */
export function isFromThisMac(
  headers: IncomingHttpHeaders,
  remoteAddress: string | undefined
): boolean {
  if (!remoteAddress || !isLoopback(remoteAddress)) return false;
  if (!headers.host || !isLoopbackName(headers.host)) return false;

  // The page's proxy always adds this. No address means nothing proves where the page is open
  // (a proxy that forwards nothing looks just like a script), so that counts as another Mac.
  const forwardedFor = one(headers['x-forwarded-for']);
  if (forwardedFor === undefined) return false;
  if (!forwardedFor.split(',').every((hop) => hop.trim() !== '' && isLoopback(hop))) return false;
  const forwarded = one(headers.forwarded);
  if (forwarded !== undefined) {
    const parts = [...forwarded.matchAll(/for=("[^"]*"|[^;,\s]*)/gi)].map((m) =>
      (m[1] ?? '').replace(/^"|"$/g, '')
    );
    if (parts.length === 0 || !parts.every((p) => isLoopback(p))) return false;
  }
  for (const name of CLIENT_ADDRESS_HEADERS) {
    const value = one(headers[name]);
    if (value !== undefined && !value.split(',').every((v) => isLoopback(v))) return false;
  }
  const forwardedHost = one(headers['x-forwarded-host']);
  if (forwardedHost !== undefined && !forwardedHost.split(',').every((h) => isLoopbackName(h)))
    return false;
  if (PROXY_MARKERS.some((name) => headers[name] !== undefined)) return false;
  return true;
}
