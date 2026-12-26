import { Router } from 'express';
import { asyncHandler, requireAuth } from './middleware.js';

export function createRemindersRouter({ scheduler, plugins }) {
  const router = Router();

  router.get(
    '/reminders/plugins',
    requireAuth,
    asyncHandler((_req, res) => {
      res.json({ plugins: plugins.listPlugins({ activeOnly: true }) });
    })
  );

  router.get(
    '/reminders',
    requireAuth,
    asyncHandler((req, res) => {
      res.json({ reminders: scheduler.listUserReminders(req.user.id) });
    })
  );

  router.get(
    '/reminders/logs',
    requireAuth,
    asyncHandler((req, res) => {
      res.json({ logs: scheduler.listUserLogs(req.user.id, req.query.limit || 50) });
    })
  );

  router.post(
    '/reminders',
    requireAuth,
    asyncHandler((req, res) => {
      const reminder = scheduler.createReminder(req.user.id, req.body);
      res.status(201).json({ reminder });
    })
  );

  router.patch(
    '/reminders/:id',
    requireAuth,
    asyncHandler((req, res) => {
      const reminder = scheduler.updateReminder(req.user.id, req.params.id, req.body);
      res.json({ reminder });
    })
  );

  router.delete(
    '/reminders/:id',
    requireAuth,
    asyncHandler((req, res) => {
      const result = scheduler.deleteReminder(req.user.id, req.params.id);
      res.json(result);
    })
  );

  router.post(
    '/reminders/:id/trigger',
    requireAuth,
    asyncHandler(async (req, res) => {
      const result = await scheduler.triggerReminderNow(req.user.id, req.params.id);
      res.json({ result, reminder: scheduler.getReminderById(req.params.id) });
    })
  );

  return router;
}
