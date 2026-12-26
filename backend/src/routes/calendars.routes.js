import { Router } from 'express';
import { asyncHandler, requireAuth } from './middleware.js';

export function createCalendarsRouter({ calendars, events }) {
  const router = Router();

  router.get(
    '/calendars/public',
    asyncHandler((req, res) => {
      const list = calendars.listPublicCalendars(req.user, req.query.q || '');
      res.json({ calendars: list });
    })
  );

  router.get(
    '/calendars/shared/:token',
    asyncHandler((req, res) => {
      const calendar = calendars.getCalendarByShareToken(req.params.token, req.user);
      const now = new Date();
      const rangeStart =
        req.query.rangeStart || new Date(now.getTime() - 30 * 86400000).toISOString();
      const rangeEnd =
        req.query.rangeEnd || new Date(now.getTime() + 60 * 86400000).toISOString();
      const list = events.getEventsInRange(req.user, {
        rangeStart,
        rangeEnd,
        shareToken: req.params.token,
      });
      res.json({ calendar, events: list });
    })
  );

  router.get(
    '/calendars/subscriptions',
    requireAuth,
    asyncHandler((req, res) => {
      const subscriptions = calendars.listSubscriptions(req.user.id);
      res.json({ subscriptions });
    })
  );

  router.get(
    '/calendars',
    requireAuth,
    asyncHandler((req, res) => {
      const list = calendars.listAccessibleCalendars(req.user.id);
      res.json({ calendars: list });
    })
  );

  router.post(
    '/calendars',
    requireAuth,
    asyncHandler((req, res) => {
      const calendar = calendars.createCalendar(req.user.id, req.body);
      res.status(201).json({ calendar });
    })
  );

  router.get(
    '/calendars/:id',
    requireAuth,
    asyncHandler((req, res) => {
      const calendar = calendars.getCalendarDetails(req.user.id, req.params.id);
      res.json({ calendar });
    })
  );

  router.patch(
    '/calendars/:id',
    requireAuth,
    asyncHandler((req, res) => {
      const calendar = calendars.updateCalendar(req.user.id, req.params.id, req.body);
      res.json({ calendar });
    })
  );

  router.delete(
    '/calendars/:id',
    requireAuth,
    asyncHandler((req, res) => {
      const result = calendars.deleteCalendar(req.user.id, req.params.id);
      res.json(result);
    })
  );

  router.post(
    '/calendars/:id/permissions',
    requireAuth,
    asyncHandler((req, res) => {
      const calendar = calendars.grantPermission(req.user.id, req.params.id, req.body);
      res.json({ calendar });
    })
  );

  router.delete(
    '/calendars/:id/permissions/:permId',
    requireAuth,
    asyncHandler((req, res) => {
      const calendar = calendars.revokePermission(req.user.id, req.params.id, req.params.permId);
      res.json({ calendar });
    })
  );

  router.post(
    '/calendars/:id/subscribe',
    requireAuth,
    asyncHandler((req, res) => {
      const subscriptions = calendars.subscribe(req.user.id, req.params.id);
      res.status(201).json({ subscriptions });
    })
  );

  router.delete(
    '/calendars/:id/subscribe',
    requireAuth,
    asyncHandler((req, res) => {
      const subscriptions = calendars.unsubscribe(req.user.id, req.params.id);
      res.json({ subscriptions });
    })
  );

  return router;
}
