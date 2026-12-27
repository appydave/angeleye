import { describe, it, expect, vi, afterEach } from 'vitest';
import request from 'supertest';
import express, { type Request, type Response, type NextFunction } from 'express';
import { AppError, errorHandler } from './errorHandler.js';
import { logger } from '../config/logger.js';

function buildApp(thrower: (req: Request, res: Response, next: NextFunction) => void) {
  const app = express();
  app.get('/test', thrower);
  app.use(errorHandler);
  return app;
}

describe('AppError', () => {
  it('stores statusCode and message', () => {
    const err = new AppError(422, 'Unprocessable');
    expect(err.statusCode).toBe(422);
    expect(err.message).toBe('Unprocessable');
  });

  it('defaults isOperational to true', () => {
    const err = new AppError(400, 'Bad input');
    expect(err.isOperational).toBe(true);
  });

  it('allows isOperational to be set false', () => {
    const err = new AppError(500, 'Crash', false);
    expect(err.isOperational).toBe(false);
  });

  it('is an instance of Error', () => {
    const err = new AppError(404, 'Not found');
    expect(err).toBeInstanceOf(Error);
  });
});

describe('errorHandler middleware', () => {
  it('returns the AppError statusCode and message when isOperational is true', async () => {
    const app = buildApp((_req, _res, next) => {
      next(new AppError(404, 'Resource not found'));
    });

    const res = await request(app).get('/test');

    expect(res.status).toBe(404);
    expect(res.body.status).toBe('error');
    expect(res.body.error).toBe('Resource not found');
    expect(res.body.timestamp).toBeDefined();
  });

  it('returns 500 and generic message for non-operational AppError', async () => {
    const app = buildApp((_req, _res, next) => {
      next(new AppError(500, 'Internal detail', false));
    });

    const res = await request(app).get('/test');

    expect(res.status).toBe(500);
    expect(res.body.status).toBe('error');
    expect(res.body.error).toBe('Internal server error');
  });

  it('returns 500 and generic message for unknown (non-AppError) errors', async () => {
    const app = buildApp((_req, _res, next) => {
      next(new Error('Unexpected crash'));
    });

    const res = await request(app).get('/test');

    expect(res.status).toBe(500);
    expect(res.body.status).toBe('error');
    expect(res.body.error).toBe('Internal server error');
  });

  it('returns the correct status for a 403 AppError', async () => {
    const app = buildApp((_req, _res, next) => {
      next(new AppError(403, 'Forbidden'));
    });

    const res = await request(app).get('/test');

    expect(res.status).toBe(403);
    expect(res.body.error).toBe('Forbidden');
  });
});

describe('errorHandler with a body the reader refuses', () => {
  // Made up, and shaped like nothing real: it must not come back in an answer or reach the log
  const MARK = 'made-up-private-words';

  afterEach(() => vi.restoreAllMocks());

  const app = express();
  app.post('/test', express.json({ limit: '1kb' }), (_req, res) => res.json({ ok: true }));
  app.use(errorHandler);

  const post = () => request(app).post('/test').set('Content-Type', 'application/json');

  const good = `{"a":"${MARK}"}`;
  const JSON_TYPE = 'application/json';

  it.each([
    ['too large', 413, {}, `{"a":"${MARK.repeat(100)}"}`],
    ['broken JSON', 400, {}, `{"a": ${MARK}`],
    ['an unknown charset', 415, { 'Content-Type': `${JSON_TYPE}; charset=nope` }, good],
    ['an unknown encoding', 415, { 'Content-Encoding': 'nope' }, good],
    ['broken gzip', 400, { 'Content-Encoding': 'gzip' }, good],
  ])('answers %s with %i, quoting nothing', async (_name, status, headers, body) => {
    const logged = vi.spyOn(logger, 'error');
    const res = await post().set(headers).send(body);

    expect(res.status).toBe(status);
    expect(res.body.status).toBe('error');
    expect(res.text).not.toMatch(/made-up|nope|JSON\.parse|position|header check/i);
    expect(logged).toHaveBeenCalledTimes(1);
    expect(logged.mock.calls[0]?.[0]).toEqual({ type: expect.any(String), statusCode: status });
    expect(JSON.stringify(logged.mock.calls)).not.toContain(MARK);
  });

  it.each([
    ['a 4xx that is not from the body reader', Object.assign(new Error(MARK), { status: 404 })],
    [
      'a body reader error that is not a 4xx',
      Object.assign(new Error(MARK), { status: 500, type: 'stream.not.readable', expose: false }),
    ],
  ])('leaves %s as 500', async (_name, err) => {
    const res = await request(buildApp((_req, _res, next) => next(err))).get('/test');

    expect(res.status).toBe(500);
    expect(res.body.error).toBe('Internal server error');
  });
});
