import { Router } from 'express';
import { asyncHandler, requireAuth } from './middleware.js';

export function createAuthRouter({ auth }) {
  const router = Router();

  router.post(
    '/auth/register',
    asyncHandler((req, res) => {
      const result = auth.register({
        ...req.body,
        role: 'user', // public registration always assigns standard user role
        ipAddress: req.ip || '',
      });
      res.status(201).json(result);
    })
  );

  router.post(
    '/auth/login',
    asyncHandler((req, res) => {
      const result = auth.login({
        ...req.body,
        ipAddress: req.ip || '',
      });
      res.json(result);
    })
  );

  router.post(
    '/auth/logout',
    requireAuth,
    asyncHandler((req, res) => {
      auth.logout(req.sessionId);
      res.json({ ok: true });
    })
  );

  router.get(
    '/auth/me',
    requireAuth,
    asyncHandler((req, res) => {
      res.json({ user: req.user });
    })
  );

  router.patch(
    '/auth/profile',
    requireAuth,
    asyncHandler((req, res) => {
      const user = auth.updateProfile(req.user.id, req.body);
      res.json({ user });
    })
  );

  router.get(
    '/users/search',
    requireAuth,
    asyncHandler((req, res) => {
      const users = auth.searchUsers(req.query.q || '');
      res.json({ users });
    })
  );

  return router;
}
