// Run in its own process by requestLogger.test.ts: real requests, real logger, real stdout.
import express from 'express';
import type { AddressInfo } from 'node:net';
import { requestLogger } from '../../middleware/requestLogger.js';
import { errorHandler } from '../../middleware/errorHandler.js';

const app = express();
app.use(requestLogger);
const sub = express.Router();
sub.get('/ok', (_req, res) => void res.json({ ok: true }));
sub.get('/refused', (_req, res) => void res.status(500).json({ ok: false }));
sub.get('/boom', () => {
  throw new Error('made-up failure');
});
app.use('/api/thing', sub);
app.use(errorHandler);

const server = app.listen(0, '127.0.0.1', async () => {
  const { port } = server.address() as AddressInfo;
  const res = await fetch(`http://127.0.0.1:${port}/api/thing/${process.argv[2]}?secret=hidden`, {
    headers: { 'x-made-up-header': 'made-up-value' },
  });
  await res.text();
  server.close();
});
