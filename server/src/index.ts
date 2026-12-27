import express from 'express';
import { createServer } from 'node:http';
import { execSync } from 'node:child_process';
import { join, dirname } from 'node:path'; // used for production static file serving below
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import helmet from 'helmet';
import compression from 'compression';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { listenersToClear } from './config/listeners.js';
import { isOwnPage, ownPagesOnly } from './middleware/ownPagesOnly.js';
import { requestLogger } from './middleware/requestLogger.js';
import { errorHandler } from './middleware/errorHandler.js';
import { apiLimiter } from './middleware/rateLimiter.js';
import healthRouter from './routes/health.js';
import infoRouter from './routes/info.js';
import sessionsRouter from './routes/sessions.js';
import workspacesRouter from './routes/workspaces.js';
import { createHooksRouter, drainHookQueue } from './routes/hooks.js';
import backfillRouter from './routes/backfill.js';
import syncRouter from './routes/sync.js';
import statsRouter from './routes/stats.js';
import jobsRouter from './routes/jobs.js';
import affinityRouter from './routes/affinity.js';
import preferencesRouter from './routes/preferences.js';
import mockViewsRouter from './routes/mock-views.js';
import inspectorRouter from './routes/inspector.js';
import { gitSyncRouter } from './routes/git-sync.js';
import workflowsRouter from './routes/workflows.js';
import projectsRouter from './routes/projects.js';
import diagnosticsRouter from './routes/diagnostics.js';
import eventsRouter from './routes/events.js';
import liveSessionsRouter from './routes/live-sessions.js';
import watchersRouter from './routes/watchers.js';
import conversationListRouter from './routes/conversation-list.js';
import { seedSettings } from './services/watchers/config.js';
import { startNightly } from './services/watchers/nightly.js';
import { initAngelEyeDirs } from './services/registry.service.js';
import { backfillTranscripts } from './services/backfill.service.js';
import type { ServerToClientEvents, ClientToServerEvents } from '@appystack/shared';
import { SOCKET_EVENTS } from '@appystack/shared';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const app = express();
const httpServer = createServer(app);

const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
  cors: { origin: env.CLIENT_URL, methods: ['GET', 'POST'] },
  allowRequest: (req, done) => done(null, isOwnPage(req.headers)),
});

// Middleware
app.use(ownPagesOnly);
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        ...helmet.contentSecurityPolicy.getDefaultDirectives(),
        'script-src': ["'self'", "'unsafe-inline'", 'https://cdn.jsdelivr.net'],
      },
    },
  })
);
app.use(compression());
// Hook events carry whole tool results. Every other route keeps the 100 KB default;
// the second parser leaves a body the first one has already read.
app.use('/hooks', express.json({ limit: '20mb' }));
// Thousands of session ids don't fit in the default 100 kb
app.use('/api/registry/backfill-scripted', express.json({ limit: '2mb' }));
app.use(express.json());
app.use(requestLogger);

// Rate limiting — /api/* only; hooks are internal machine events and must not be throttled
app.use('/api', apiLimiter);

// Routes
app.use(healthRouter);
app.use(infoRouter);
app.use(sessionsRouter);
app.use(workspacesRouter);
app.use(createHooksRouter(io));
app.use('/api/backfill', backfillRouter);
app.use('/api', backfillRouter);
app.use('/api/sync', syncRouter);
app.use('/api/stats', statsRouter);
app.use('/api/jobs', jobsRouter);
app.use('/api/affinity-groups', affinityRouter);
app.use(preferencesRouter);
app.use(workflowsRouter);
app.use(projectsRouter);
app.use(mockViewsRouter);
app.use(inspectorRouter);
app.use('/api/git-sync', gitSyncRouter);
app.use('/api/diagnostics', diagnosticsRouter);
app.use(eventsRouter);
app.use(liveSessionsRouter);
app.use(watchersRouter);
app.use(conversationListRouter);

// Serve mockup/dashboard HTML files from monorepo root (no CSP — dev design files)
const monorepoRoot = join(__dirname, '../..');
app.use(
  '/mockups',
  (_req, res, next) => {
    res.removeHeader('Content-Security-Policy');
    next();
  },
  express.static(monorepoRoot, { dotfiles: 'allow' })
);

// Production static file serving — serve the built client app
if (env.isProduction) {
  const clientDist = join(__dirname, '../../client/dist');
  app.use(express.static(clientDist));

  // SPA fallback — serve index.html for all non-API routes
  app.get('*splat', (_req, res) => {
    res.sendFile(join(clientDist, 'index.html'));
  });
}

// 404 catch-all — must be after all routes (only reached in non-production for unknown API routes)
app.use((_req, res) => {
  res.status(404).json({
    status: 'error',
    error: 'Not found',
    timestamp: new Date().toISOString(),
  });
});

// Global error handler — must be last middleware (4 params)
app.use(errorHandler);

// Socket.io
io.on('connection', (socket) => {
  // Auth pattern — uncomment and adapt for your app:
  // const token = socket.handshake.auth.token as string | undefined;
  // if (!token) { socket.disconnect(); return; }
  // try {
  //   const payload = verifyToken(token); // replace with your JWT verify function
  //   socket.data.userId = payload.sub;
  // } catch {
  //   socket.disconnect();
  //   return;
  // }
  logger.info({ socketId: socket.id }, 'Client connected');

  socket.on(SOCKET_EVENTS.CLIENT_PING, async () => {
    try {
      socket.emit(SOCKET_EVENTS.SERVER_PONG, {
        message: 'pong',
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      logger.error({ err }, 'Error handling client:ping');
    }
  });

  socket.on('disconnect', () => {
    logger.info({ socketId: socket.id }, 'Client disconnected');
  });
});

function cleanupPort(port: number | string): void {
  try {
    // Listeners only: without -sTCP:LISTEN, lsof also names every program connected to the port,
    // so a restart would kill -9 a browser that has AngelEye open.
    const result = execSync(`lsof -nP -iTCP:${port} -sTCP:LISTEN -F ptn 2>/dev/null || true`, {
      encoding: 'utf-8',
    });
    const pids = listenersToClear(result, env.HOST, port);
    if (pids.length > 0) {
      logger.info(`Cleaning up port ${port}: killing PIDs ${pids.join(', ')}`);
      for (const pid of pids) {
        try {
          execSync(`kill -9 ${pid} 2>/dev/null || true`);
        } catch {
          /* already gone */
        }
      }
      execSync('sleep 0.5');
    }
  } catch {
    /* lsof unavailable, continue */
  }
}

// Start server — skip in test environment to prevent EADDRINUSE when multiple
// test files import this module. Tests use supertest with app directly.
// VITEST is checked too: env.ts loads .env with override:true, which replaces vitest's
// NODE_ENV=test, and cleanupPort() below would then kill the LIVE server.
if (!env.isTest && !process.env.VITEST) {
  cleanupPort(env.PORT);
  (async () => {
    try {
      await initAngelEyeDirs();
      logger.info('AngelEye dirs initialised');
      await seedSettings();
      startNightly();
    } catch (err: unknown) {
      logger.error({ err }, 'Failed to initialise AngelEye dirs');
    }
    // Auto-heal: catch up on sessions missed while server was down
    backfillTranscripts()
      .then((result) => {
        // Logged even when nothing was imported: it says it is safe to run a repair
        logger.info(
          { imported: result.imported, skipped: result.skipped },
          'Startup backfill complete'
        );
      })
      .catch((err: unknown) => {
        logger.warn({ err }, 'Startup backfill failed (non-fatal)');
      });
    httpServer.listen(env.PORT, env.HOST, () => {
      logger.info(`Server running on http://localhost:${env.PORT} (bound to ${env.HOST})`);
      logger.info(`Client URL: ${env.CLIENT_URL}`);
    });
  })();
}

// Graceful shutdown
const shutdown = () => {
  logger.info('Shutting down gracefully...');
  io.close();
  httpServer.close(() => {
    // Hook handlers answer 202 and finish their I/O off the response path, so at
    // this point there may be acknowledged events not yet written. Flush them
    // before exiting, or an orderly restart silently loses the tail of every
    // in-flight session.
    drainHookQueue()
      .catch((err: unknown) => logger.warn({ err }, 'Hook queue drain failed on shutdown'))
      .finally(() => {
        logger.info('Server closed');
        process.exit(0);
      });
  });
};

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

export { app, httpServer };
