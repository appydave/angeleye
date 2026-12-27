import type { Request, Response, NextFunction } from 'express';
import { logger } from '../config/logger.js';
import { AppError } from '../helpers/AppError.js';

// Re-export so consumers can import AppError from either location.
export { AppError };

const REFUSALS: Record<number, string> = {
  413: 'Request body too large',
  415: 'Request body encoding not supported',
};

/**
 * The status the body reader gave a body it refused, or undefined. Its errors carry `expose` and a
 * `type`; a body that would not decompress has only zlib's `code`.
 */
function refusedBody(err: Error): number | undefined {
  const { status, expose, type, code } = err as Error & {
    status?: number;
    expose?: boolean;
    type?: unknown;
    code?: unknown;
  };
  const fromReader =
    typeof type === 'string' || (typeof code === 'string' && /^(Z_|ERR_)/.test(code));
  return expose === true && fromReader && status && status >= 400 && status < 500
    ? status
    : undefined;
}

export function errorHandler(err: Error, _req: Request, res: Response, _next: NextFunction) {
  const refused = refusedBody(err);
  const statusCode = err instanceof AppError ? err.statusCode : (refused ?? 500);
  const isOperational = err instanceof AppError ? err.isOperational : false;

  // A body that could not be read comes with the error (`body`, and quoted in the message): it may
  // hold a secret that was never masked, so only the kind of failure is logged.
  if (refused || ('body' in err && 'type' in err)) {
    const { type, code } = err as Error & { type?: unknown; code?: unknown };
    logger.error({ type: type ?? code, statusCode }, 'Could not read a request body');
  } else logger.error({ err, statusCode, isOperational }, err.message);

  res.status(statusCode).json({
    status: 'error',
    error: isOperational
      ? err.message
      : refused
        ? (REFUSALS[refused] ?? 'Request body could not be read')
        : 'Internal server error',
    timestamp: new Date().toISOString(),
  });
}
