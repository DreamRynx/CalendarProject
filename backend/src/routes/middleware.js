import { AppError, ForbiddenError, UnauthorizedError } from '../utils/errors.js';

/**
 * Extracts Bearer token from Authorization header and attaches req.user if valid.
 */
export function createAuthMiddleware(authService) {
  return function attachAuth(req, _res, next) {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : null;
    req.sessionId = token || null;
    req.user = token ? authService.authenticateSession(token) : null;
    next();
  };
}

export function requireAuth(req, _res, next) {
  if (!req.user) {
    return next(new UnauthorizedError('Необходимо войти в систему'));
  }
  return next();
}

export function requireAdmin(req, _res, next) {
  if (!req.user) {
    return next(new UnauthorizedError('Необходимо войти в систему'));
  }
  if (req.user.role !== 'admin') {
    return next(new ForbiddenError('Доступ разрешен только администратору системы'));
  }
  return next();
}

export function asyncHandler(fn) {
  return function wrapped(req, res, next) {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export function errorHandler(err, _req, res, _next) {
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      error: err.message,
      code: err.code,
    });
  }
  console.error('[API Error]', err);
  return res.status(500).json({
    error: 'Внутренняя ошибка сервера',
    code: 'INTERNAL_ERROR',
  });
}
