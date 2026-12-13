import { Router } from 'express';
import { apiSuccess, apiFailure } from '../helpers/response.js';
import { getJobs } from '../services/job-cost.service.js';
import { logger } from '../config/logger.js';

const router = Router();

router.get('/', async (req, res) => {
  const date =
    typeof req.query.date === 'string' && req.query.date
      ? req.query.date
      : new Date().toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) {
    return apiFailure(res, 'date must be YYYY-MM-DD', 400);
  }
  const session =
    typeof req.query.session === 'string' && req.query.session ? req.query.session : undefined;
  const limitRaw = typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined;
  const limit =
    limitRaw && Number.isFinite(limitRaw) && limitRaw > 0 ? Math.floor(limitRaw) : undefined;
  try {
    return apiSuccess(res, await getJobs(date, { session, limit }));
  } catch (err) {
    logger.error({ err }, 'Jobs failed');
    return apiFailure(res, 'Jobs failed', 500);
  }
});

export default router;
