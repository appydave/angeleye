import type { IncomingMessage } from 'node:http';
import { hostname, networkInterfaces } from 'node:os';
import type { RequestHandler } from 'express';
import { env } from '../config/env.js';

const hostOf = (url: string): URL | undefined => {
  try {
    return new URL(url);
  } catch {
    return undefined;
  }
};

const bare = (name: string) => name.toLowerCase().replace(/^\[|\]$/g, '');

function isThisMac(name: string): boolean {
  const wanted = bare(name);
  if (['localhost', '127.0.0.1', '::1'].includes(wanted)) return true;
  if (wanted === hostname().split('.')[0]?.toLowerCase()) return true;
  return Object.values(networkInterfaces()).some((list) =>
    list?.some((one) => one.address.toLowerCase() === wanted)
  );
}

/**
 * The browser on this Mac reaches AngelEye for any website it has open, so "from this Mac" is not enough.
 * Host stops a website that points its own name at this Mac; Origin stops one that calls it directly.
 * Hooks, scripts and the MCP server send no Origin and pass.
 */
export function isOwnPage(headers: Pick<IncomingMessage['headers'], 'host' | 'origin'>): boolean {
  const host = hostOf(`http://${headers.host ?? ''}`);
  if (!host || !isThisMac(host.hostname)) return false;
  if (headers.origin === undefined) return true;
  const origin = hostOf(headers.origin);
  const ports = [String(env.PORT), hostOf(env.CLIENT_URL)?.port];
  return !!origin && isThisMac(origin.hostname) && ports.includes(origin.port);
}

export const ownPagesOnly: RequestHandler = (req, res, next) => {
  if (isOwnPage(req.headers)) return next();
  res.status(403).json({ status: 'error', error: 'Only AngelEye’s own pages may ask' });
};
