import type { IncomingMessage, ServerResponse } from 'node:http';
import pinoHttp, { startTime } from 'pino-http';
import { logger } from '../config/logger.js';

// Everything goes in the message: pino-pretty prints any extra field on a line of its own.
function line(req: IncomingMessage, res: ServerResponse, ms: number): string {
  // originalUrl, because a mounted router shortens req.url.
  const url = (req as IncomingMessage & { originalUrl?: string }).originalUrl ?? req.url ?? '';
  return `${req.method} ${url.split('?')[0]} ${res.statusCode} ${ms}ms`;
}

/** One log line per request. 5xx error, 4xx warn, else info. */
export const requestLogger = pinoHttp({
  logger,
  // Without this, pino-http's own lines carry the whole request, headers and all.
  quietResLogger: true,
  customLogLevel: (_req, res) => {
    const status = res.statusCode;
    if (status >= 500) return 'error';
    if (status >= 400) return 'warn';
    return 'info';
  },
  customSuccessObject: () => ({}),
  customSuccessMessage: line,
  // pino-http makes up an Error for a bare 500. Only a real one is worth its stack.
  customErrorObject: (_req, res, error) =>
    error.message === `failed with status code ${res.statusCode}` ? {} : { err: error },
  customErrorMessage: (req, res, _error) => {
    const started = (res as ServerResponse & { [startTime]: number })[startTime];
    return line(req, res, Date.now() - started);
  },
});
