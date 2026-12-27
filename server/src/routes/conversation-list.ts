import { Router } from 'express';
import { defaultListPath } from '../conversation-list/config.js';
import { findConversations } from '../conversation-list/find.js';
import { isFromThisMac } from '../conversation-list/requester.js';
import { apiFailure, apiSuccess } from '../helpers/response.js';
import { logger } from '../config/logger.js';

const router = Router();
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const one = (v: unknown) => (typeof v === 'string' ? v : undefined);

/** Find an old conversation on any Mac. Read only: the list is opened read only. */
router.get('/api/conversation-list/find', (req, res) => {
  const from = one(req.query.from);
  const to = one(req.query.to);
  if ((from && !DAY.test(from)) || (to && !DAY.test(to)))
    return apiFailure(res, 'from and to must be YYYY-MM-DD', 400);
  const pageSize = Math.min(100, Math.max(1, Number(one(req.query.size)) || 25));
  const fromThisMac = isFromThisMac(req.headers, req.socket.remoteAddress);
  try {
    return apiSuccess(res, {
      ...findConversations(process.env.CONVERSATION_LIST_PATH ?? defaultListPath(), {
        q: (one(req.query.q) ?? '').slice(0, 200),
        macs: (one(req.query.macs) ?? '').split(',').filter(Boolean).slice(0, 10),
        from,
        to,
        showHidden: one(req.query.hidden) === '1',
        page: Math.max(1, Number(one(req.query.page)) || 1),
        pageSize,
        fromThisMac,
      }),
      typedNamesHeldBack: !fromThisMac,
      command: 'npm run conversation-list:refresh',
    });
  } catch (err) {
    logger.error({ err }, 'Find a conversation failed');
    return apiFailure(res, 'The conversation list could not be read', 500);
  }
});

export default router;
