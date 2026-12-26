import { Router } from 'express';
import { asyncHandler, requireAuth } from './middleware.js';

export function createEventsRouter({ events }) {
  const router = Router();

  router.get(
    '/events',
    asyncHandler((req, res) => {
      const calendarIds = req.query.calendarIds
        ? String(req.query.calendarIds)
            .split(',')
            .map((v) => Number(v.trim()))
            .filter(Boolean)
        : null;

      const list = events.getEventsInRange(req.user, {
        calendarIds,
        rangeStart: req.query.rangeStart,
        rangeEnd: req.query.rangeEnd,
        shareToken: req.query.shareToken || null,
      });
      res.json({ events: list });
    })
  );

  router.post(
    '/events',
    requireAuth,
    asyncHandler((req, res) => {
      const event = events.createEvent(req.user.id, req.body);
      res.status(201).json({ event });
    })
  );

  router.get(
    '/events/:id',
    asyncHandler((req, res) => {
      const event = events.getEventDetails(req.user, req.params.id, req.query.shareToken || null);
      res.json({ event });
    })
  );

  router.patch(
    '/events/:id',
    requireAuth,
    asyncHandler((req, res) => {
      const event = events.updateEvent(req.user.id, req.params.id, req.body);
      res.json({ event });
    })
  );

  router.delete(
    '/events/:id',
    requireAuth,
    asyncHandler((req, res) => {
      const result = events.deleteEvent(req.user.id, req.params.id, {
        occurrenceDate: req.query.occurrenceDate || req.body?.occurrenceDate || null,
        deleteScope: req.query.deleteScope || req.body?.deleteScope || 'series',
      });
      res.json(result);
    })
  );

  return router;
}
