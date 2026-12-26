import { Router } from 'express';
import { asyncHandler, requireAdmin } from './middleware.js';

export function createAdminRouter({ auth, plugins, scheduler }) {
  const router = Router();

  router.use('/admin', requireAdmin);

  router.get(
    '/admin/users',
    asyncHandler((req, res) => {
      res.json({ users: auth.adminListUsers(req.query.q || '') });
    })
  );

  router.patch(
    '/admin/users/:id',
    asyncHandler((req, res) => {
      const user = auth.adminUpdateUser(req.user.id, req.params.id, req.body);
      res.json({ user });
    })
  );

  router.post(
    '/admin/users/:id/block',
    asyncHandler((req, res) => {
      const user = auth.setUserBlocked(req.user.id, req.params.id, Boolean(req.body.blocked));
      res.json({ user });
    })
  );

  router.get(
    '/admin/plugins',
    asyncHandler((_req, res) => {
      res.json({ plugins: plugins.listPlugins({ activeOnly: false }) });
    })
  );

  router.post(
    '/admin/plugins/discover',
    asyncHandler(async (_req, res) => {
      const list = await plugins.discoverAndSync();
      res.json({ plugins: list });
    })
  );

  router.post(
    '/admin/plugins/install',
    asyncHandler(async (req, res) => {
      const plugin = await plugins.installPluginFromCode(req.body);
      res.status(201).json({ plugin });
    })
  );

  router.patch(
    '/admin/plugins/:id',
    asyncHandler(async (req, res) => {
      const plugin = await plugins.updatePlugin(req.params.id, req.body);
      res.json({ plugin });
    })
  );

  router.post(
    '/admin/plugins/:id/status',
    asyncHandler((req, res) => {
      const plugin = plugins.setPluginStatus(req.params.id, req.body.status);
      res.json({ plugin });
    })
  );

  router.delete(
    '/admin/plugins/:id',
    asyncHandler((req, res) => {
      const result = plugins.deletePlugin(req.params.id);
      res.json(result);
    })
  );

  router.get(
    '/admin/notifications/queue',
    asyncHandler((_req, res) => {
      res.json({ queue: scheduler.listQueue() });
    })
  );

  router.get(
    '/admin/notifications/logs',
    asyncHandler((req, res) => {
      res.json({ logs: scheduler.listLogs(req.query.limit || 100) });
    })
  );

  router.post(
    '/admin/notifications/tick',
    asyncHandler(async (_req, res) => {
      const result = await scheduler.processTick(new Date());
      res.json(result);
    })
  );

  return router;
}
