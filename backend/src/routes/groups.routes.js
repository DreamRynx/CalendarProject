import { Router } from 'express';
import { asyncHandler, requireAuth } from './middleware.js';

export function createGroupsRouter({ groups }) {
  const router = Router();

  router.use('/groups', requireAuth);

  router.get(
    '/groups',
    asyncHandler((req, res) => {
      const list = groups.listUserGroups(req.user.id);
      res.json({ groups: list });
    })
  );

  router.post(
    '/groups',
    asyncHandler((req, res) => {
      const group = groups.createGroup(req.user.id, req.body);
      res.status(201).json({ group });
    })
  );

  router.get(
    '/groups/:id',
    asyncHandler((req, res) => {
      const group = groups.getGroupDetails(req.user.id, req.params.id);
      res.json({ group });
    })
  );

  router.patch(
    '/groups/:id',
    asyncHandler((req, res) => {
      const group = groups.updateGroup(req.user.id, req.params.id, req.body);
      res.json({ group });
    })
  );

  router.delete(
    '/groups/:id',
    asyncHandler((req, res) => {
      const result = groups.deleteGroup(req.user.id, req.params.id);
      res.json(result);
    })
  );

  router.post(
    '/groups/:id/members',
    asyncHandler((req, res) => {
      const group = groups.addMember(req.user.id, req.params.id, req.body);
      res.json({ group });
    })
  );

  router.delete(
    '/groups/:id/members/:userId',
    asyncHandler((req, res) => {
      const group = groups.removeMember(req.user.id, req.params.id, req.params.userId);
      res.json({ group });
    })
  );

  return router;
}
