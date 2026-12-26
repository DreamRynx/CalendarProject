import crypto from 'node:crypto';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from '../utils/errors.js';
import { hashPassword, verifyPassword } from '../utils/password.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Strip sensitive credential fields before returning user objects to API clients.
 */
export function sanitizeUser(row) {
  if (!row) return null;
  const { password_hash, ...safe } = row;
  return {
    ...safe,
    is_blocked: Boolean(row.is_blocked),
    availability_enabled: Boolean(row.availability_enabled),
  };
}

/**
 * Domain service for Aggregate: Пользователь (registration, sessions, profile, admin user control).
 */
export class AuthService {
  constructor(db) {
    this.db = db;
  }

  normalizeEmail(email) {
    return String(email ?? '').trim().toLowerCase();
  }

  validateUserFields({ name, lastname, email, password, requirePassword = true }) {
    if (!String(name ?? '').trim()) {
      throw new ValidationError('Укажите имя пользователя');
    }
    if (!String(lastname ?? '').trim()) {
      throw new ValidationError('Укажите фамилию пользователя');
    }
    const cleanEmail = this.normalizeEmail(email);
    if (!EMAIL_RE.test(cleanEmail)) {
      throw new ValidationError('Некорректный формат email');
    }
    if (requirePassword || (password !== undefined && password !== '')) {
      if (String(password ?? '').length < 6) {
        throw new ValidationError('Пароль должен содержать не менее 6 символов');
      }
    }
    return cleanEmail;
  }

  createSession(userId, ipAddress = '') {
    const sessionId = crypto.randomUUID();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
    this.db
      .prepare(
        `INSERT INTO sessions (id, user_id, created_at, expires_at, ip_address)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(sessionId, userId, now.toISOString(), expiresAt.toISOString(), String(ipAddress));

    return {
      sessionId,
      createdAt: now.toISOString(),
      expiresAt: expiresAt.toISOString(),
    };
  }

  /**
   * Registers a user and applies Lab 4 Rule #1 ("Всегда (авто-вход)") by opening a session immediately.
   */
  register({ name, lastname, email, password, birthday = null, role = 'user', ipAddress = '' }) {
    const cleanEmail = this.validateUserFields({ name, lastname, email, password, requirePassword: true });
    const existing = this.db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail);
    if (existing) {
      throw new ConflictError('Email уже зарегистрирован');
    }

    const validRole = role === 'admin' ? 'admin' : 'user';
    const nowIso = new Date().toISOString();
    const regDate = nowIso.slice(0, 10);
    const passwordHash = hashPassword(password);

    const result = this.db
      .prepare(
        `INSERT INTO users (name, lastname, email, password_hash, birthday, registration_date, role)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        String(name).trim(),
        String(lastname).trim(),
        cleanEmail,
        passwordHash,
        birthday || null,
        regDate,
        validRole
      );

    const userRow = this.db.prepare('SELECT * FROM users WHERE id = ?').get(result.lastInsertRowid);
    const session = this.createSession(userRow.id, ipAddress);

    return {
      user: sanitizeUser(userRow),
      token: session.sessionId,
      session,
    };
  }

  login({ email, password, ipAddress = '' }) {
    const cleanEmail = this.normalizeEmail(email);
    if (!cleanEmail || !password) {
      throw new ValidationError('Заполните email и пароль');
    }

    const userRow = this.db.prepare('SELECT * FROM users WHERE email = ?').get(cleanEmail);
    if (!userRow || !verifyPassword(password, userRow.password_hash)) {
      throw new UnauthorizedError('Неверный логин или пароль');
    }
    if (userRow.is_blocked) {
      throw new ForbiddenError('Учетная запись заблокирована администратором');
    }

    const session = this.createSession(userRow.id, ipAddress);
    return {
      user: sanitizeUser(userRow),
      token: session.sessionId,
      session,
    };
  }

  logout(sessionId) {
    if (!sessionId) return false;
    const info = this.db.prepare('DELETE FROM sessions WHERE id = ?').run(sessionId);
    return info.changes > 0;
  }

  authenticateSession(sessionId) {
    if (!sessionId) return null;
    const row = this.db
      .prepare(
        `SELECT s.id AS session_id, s.expires_at, u.*
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.id = ?`
      )
      .get(sessionId);

    if (!row) return null;
    if (new Date(row.expires_at).getTime() <= Date.now()) {
      this.db.prepare('DELETE FROM sessions WHERE id = ?').run(sessionId);
      return null;
    }
    if (row.is_blocked) {
      this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(row.id);
      return null;
    }
    return sanitizeUser(row);
  }

  getUserById(userId) {
    const row = this.db.prepare('SELECT * FROM users WHERE id = ?').get(Number(userId));
    if (!row) {
      throw new NotFoundError('Пользователь не найден');
    }
    return sanitizeUser(row);
  }

  searchUsers(query = '', limit = 25) {
    const q = String(query).trim().toLowerCase();
    const rows = this.db
      .prepare('SELECT * FROM users WHERE is_blocked = 0 ORDER BY name, lastname')
      .all()
      .filter((u) => !q || `${u.name} ${u.lastname} ${u.email}`.toLowerCase().includes(q))
      .slice(0, limit);
    return rows.map(sanitizeUser);
  }

  updateProfile(userId, { name, lastname, email, password, birthday, availability_enabled, telegram_chat_id }) {
    const existing = this.db.prepare('SELECT * FROM users WHERE id = ?').get(Number(userId));
    if (!existing) {
      throw new NotFoundError('Пользователь не найден');
    }

    const nextName = name !== undefined ? name : existing.name;
    const nextLastname = lastname !== undefined ? lastname : existing.lastname;
    const nextEmail = email !== undefined ? email : existing.email;
    const cleanEmail = this.validateUserFields({
      name: nextName,
      lastname: nextLastname,
      email: nextEmail,
      password,
      requirePassword: false,
    });

    if (cleanEmail !== existing.email) {
      const conflict = this.db
        .prepare('SELECT id FROM users WHERE email = ? AND id != ?')
        .get(cleanEmail, existing.id);
      if (conflict) {
        throw new ConflictError('Email уже зарегистрирован');
      }
    }

    const nextHash = password ? hashPassword(password) : existing.password_hash;
    const nextBirthday = birthday !== undefined ? birthday || null : existing.birthday;
    const nextAvailability =
      availability_enabled !== undefined
        ? availability_enabled
          ? 1
          : 0
        : existing.availability_enabled;
    const nextTgChatId =
      telegram_chat_id !== undefined ? String(telegram_chat_id).trim() : existing.telegram_chat_id;

    this.db
      .prepare(
        `UPDATE users
         SET name = ?, lastname = ?, email = ?, password_hash = ?, birthday = ?,
             availability_enabled = ?, telegram_chat_id = ?
         WHERE id = ?`
      )
      .run(
        String(nextName).trim(),
        String(nextLastname).trim(),
        cleanEmail,
        nextHash,
        nextBirthday,
        nextAvailability,
        nextTgChatId,
        existing.id
      );

    return this.getUserById(existing.id);
  }

  adminListUsers(search = '') {
    const q = String(search).trim().toLowerCase();
    const rows = this.db
      .prepare('SELECT * FROM users ORDER BY id ASC')
      .all()
      .filter((u) => !q || `${u.name} ${u.lastname} ${u.email}`.toLowerCase().includes(q));
    return rows.map(sanitizeUser);
  }

  adminUpdateUser(adminId, targetUserId, data) {
    this.requireAdmin(adminId);
    const updated = this.updateProfile(targetUserId, data);
    if (data.role && ['user', 'admin'].includes(data.role)) {
      this.db.prepare('UPDATE users SET role = ? WHERE id = ?').run(data.role, Number(targetUserId));
      return this.getUserById(targetUserId);
    }
    return updated;
  }

  setUserBlocked(adminId, targetUserId, blocked) {
    this.requireAdmin(adminId);
    const targetId = Number(targetUserId);
    if (Number(adminId) === targetId && blocked) {
      throw new ValidationError('Невозможно заблокировать собственную учетную запись');
    }
    const existing = this.db.prepare('SELECT id FROM users WHERE id = ?').get(targetId);
    if (!existing) {
      throw new NotFoundError('Пользователь не найден');
    }
    this.db.prepare('UPDATE users SET is_blocked = ? WHERE id = ?').run(blocked ? 1 : 0, targetId);
    if (blocked) {
      // Lab 2 Table 28: immediately terminate active sessions when blocking a user
      this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetId);
    }
    return this.getUserById(targetId);
  }

  requireAdmin(userId) {
    const user = this.db.prepare('SELECT id, role, is_blocked FROM users WHERE id = ?').get(Number(userId));
    if (!user || user.is_blocked) {
      throw new UnauthorizedError('Пользователь не найден или заблокирован');
    }
    if (user.role !== 'admin') {
      throw new ForbiddenError('Требуются права администратора');
    }
    return user;
  }
}
