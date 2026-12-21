import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { apiSuccess, apiFailure } from '../helpers/response.js';
import { loadConfig } from '../services/watchers/config.js';
import {
  localDay,
  markFinding,
  readFindings,
  readPromises,
  readRuns,
  saveMissed,
  updatePromise,
} from '../services/watchers/store.js';
import { closePromises } from '../services/watchers/promises-close.js';
import { viewFindings } from '../services/watchers/dedupe.js';
import { countNew, overview, runSummary } from '../services/watchers/views.js';

const router = Router();

const handle =
  (fn: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) =>
    fn(req, res).catch(next);

const str = (v: unknown) => (typeof v === 'string' ? v : undefined);

router.get(
  '/api/watchers',
  handle(async (_req, res) => apiSuccess(res, await overview()))
);

router.post(
  '/api/watchers/reload',
  handle(async (_req, res) => {
    const { errors } = await loadConfig(true);
    apiSuccess(res, { errors });
  })
);

router.get(
  '/api/watchers/findings',
  handle(async (req, res) => {
    const watcher = str(req.query.watcher);
    const since = str(req.query.since);
    const unmarked = req.query.unmarked === 'true';
    const limit = Math.min(Number(req.query.limit) || 100, 500);
    const { findings: shownRows, stats } = await viewFindings(await readFindings());
    const all = shownRows.filter(
      (f) =>
        (!watcher || f.watcher === watcher) &&
        (!since || Date.parse(f.ts) >= Date.parse(since)) &&
        (!unmarked || !f.mark)
    );
    apiSuccess(res, {
      total: all.length,
      raw_total: stats.raw,
      duplicates_folded: stats.duplicates,
      quoted_notes_hidden: stats.quoted_notes,
      findings: all.slice(0, limit),
    });
  })
);

router.get(
  '/api/watchers/findings/count',
  handle(async (_req, res) =>
    apiSuccess(res, countNew((await viewFindings(await readFindings())).findings))
  )
);

const markSchema = z.union([
  z.object({
    id: z.string(),
    mark: z.enum(['right', 'wrong', 'dont_care']).nullable(),
    note: z.string().max(500).optional(),
    marked_in: z.string().max(300).optional(),
  }),
  z.object({
    kind: z.literal('missed'),
    watcher: z.string(),
    session_id: z.string(),
    event_id: z.string(),
    note: z.string().max(500),
  }),
]);

router.post(
  '/api/watchers/marks',
  handle(async (req, res) => {
    const parsed = markSchema.safeParse(req.body);
    if (!parsed.success) return apiFailure(res, 'invalid mark', 400);
    const m = parsed.data;
    if ('kind' in m) {
      await saveMissed({
        watcher: m.watcher,
        session_id: m.session_id,
        event_id: m.event_id,
        note: m.note,
      });
    } else if (!(await markFinding(m.id, m.mark, m.note ?? null, m.marked_in ?? null))) {
      return apiFailure(res, 'no such finding', 404);
    }
    apiSuccess(res, { saved: true });
  })
);

router.get(
  '/api/watchers/runs',
  handle(async (req, res) => {
    const date = str(req.query.date) ?? localDay();
    apiSuccess(res, { date, runs: await readRuns(date) });
  })
);

router.get(
  '/api/watchers/summary',
  handle(async (req, res) => {
    const date = str(req.query.date) ?? localDay();
    apiSuccess(res, { date, watchers: runSummary(await readRuns(date)) });
  })
);

router.get(
  '/api/watchers/promises',
  handle(async (req, res) => {
    const state = str(req.query.state);
    const promises = (await readPromises()).filter((p) => !state || p.state === state);
    apiSuccess(res, { total: promises.length, promises });
  })
);

router.post(
  '/api/watchers/promises/close',
  handle(async (_req, res) => apiSuccess(res, await closePromises()))
);

const promiseSchema = z.object({
  state: z.enum(['open', 'kept', 'broken', 'dropped']),
  note: z.string().max(500).optional(),
});

router.patch(
  '/api/watchers/promises/:id',
  handle(async (req, res) => {
    const parsed = promiseSchema.safeParse(req.body);
    if (!parsed.success) return apiFailure(res, 'state must be open|kept|broken|dropped', 400);
    const next = await updatePromise(String(req.params.id), parsed.data.state, parsed.data.note);
    if (!next) return apiFailure(res, 'no such promise', 404);
    apiSuccess(res, next);
  })
);

export default router;
