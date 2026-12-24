import type { Request, Response, NextFunction } from 'express';
import { logger } from '../config/logger.js';
import { AppError } from '../helpers/AppError.js';

// Re-export so consumers can import AppError from either location.
export { AppError };

export function errorHandler(err: Error, _req: Request, res: Response, _next: NextFunction) {
  const statusCode = err instanceof AppError ? err.statusCode : 500;
  const isOperational = err instanceof AppError ? err.isOperational : false;

  // A body that could not be read comes with the error (`body`, and quoted in the message): it may
  // hold a secret that was never masked, so only the kind of failure is logged.
  const unread = 'body' in err && 'type' in err;
  if (unread) logger.error({ type: err.type, statusCode }, 'Could not read a request body');
  else logger.error({ err, statusCode, isOperational }, err.message);

  res.status(statusCode).json({
    status: 'error',
    error: isOperational ? err.message : 'Internal server error',
    timestamp: new Date().toISOString(),
  });
}
