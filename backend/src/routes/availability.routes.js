import { Router } from 'express';
import { asyncHandler, requireAuth } from './middleware.js';

export function createAvailabilityRouter({ availability }) {
  const router = Router();

  router.use('/availability', requireAuth);

  router.get(
    '/availability/:userId',
    asyncHandler((req, res) => {
      const result = availability.getUserAvailability(
        req.user,
        req.params.userId,
        req.query.rangeStart,
        req.query.rangeEnd
      );
      res.json(result);
    })
  );

  router.post(
    '/availability/common',
    asyncHandler((req, res) => {
      const result = availability.findCommonFreeSlots(
        req.user,
        req.body.userIds || [],
        req.body.rangeStart,
        req.body.rangeEnd,
        req.body.minDurationMinutes || 30
      );
      res.json(result);
    })
  );

  return router;
}
