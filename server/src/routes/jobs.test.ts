import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { _setDataDir, initAngelEyeDirs } from '../services/registry.service.js';
import jobsRouter from './jobs.js';

let testDir: string;
let app: express.Express;

beforeEach(async () => {
  testDir = await mkdtemp(join(tmpdir(), 'angeleye-jobs-route-'));
  _setDataDir(testDir);
  await initAngelEyeDirs();
  app = express();
  app.use('/api/jobs', jobsRouter);
});
afterEach(async () => {
  await rm(testDir, { recursive: true, force: true });
});

describe('GET /api/jobs', () => {
  it('returns the envelope for a date', async () => {
    const res = await request(app).get('/api/jobs?date=2026-12-01');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.data).toMatchObject({
      date: '2026-12-01',
      count: 0,
      totalUsd: 0,
      totalAud: 0,
      jobs: [],
    });
  });
  it('rejects a malformed date', async () => {
    const res = await request(app).get('/api/jobs?date=nope');
    expect(res.status).toBe(400);
    expect(res.body.status).toBe('error');
  });
});
