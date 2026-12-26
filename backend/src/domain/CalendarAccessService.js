import crypto from 'node:crypto';
import { runInTransaction } from '../db/database.js';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../utils/errors.js';

export const VALID_PRIVACY_LEVELS = ['private', 'link', 'authenticated', 'public'];

/**
 * Domain service for Aggregate: Календарь (ownership, privacy levels, user/group permissions,
 * share tokens, and read-only public subscriptions).
 */
export class CalendarAccessService {
  constructor(db) {
    this.db = db;
  }

  requireUser(userId) {
    const user = this.db.prepare('SELECT id, name, lastname, email FROM users WHERE id = ?').get(Number(userId));
    if (!user) {
      throw new NotFoundError('Пользователь не найден');
    }
    return user;
  }

  getCalendarOrThrow(calendarId) {
    const calendar = this.db
      .prepare(
        `SELECT c.*, u.name AS owner_name, u.lastname AS owner_lastname, u.email AS owner_email
         FROM calendars c
         JOIN users u ON u.id = c.owner_id
         WHERE c.id = ?`
      )
      .get(Number(calendarId));
    if (!calendar) {
      throw new NotFoundError('Календарь не найден');
    }
    return calendar;
  }

  requireOwner(actorId, calendarId) {
    const calendar = this.getCalendarOrThrow(calendarId);
    if (calendar.owner_id !== Number(actorId)) {
      throw new ForbiddenError('Недостаточно прав: изменять календарь может только владелец');
    }
    return calendar;
  }

  /**
   * Computes effective permissions of an actor (authenticated user or anonymous guest)
   * on a calendar, respecting Business Rules #1, #2, #7, #8.
   */
  resolveAccess(calendar, actorUser = null, shareToken = null) {
    if (!calendar) {
      return { role: 'none', canRead: false, canEdit: false, canViewBusy: false, isSubscribed: false };
    }

    const userId = actorUser ? Number(actorUser.id) : null;
    if (userId && calendar.owner_id === userId) {
      return { role: 'owner', canRead: true, canEdit: true, canViewBusy: true, isSubscribed: false };
    }

    let canRead = false;
    let canEdit = false;
    let canViewBusy = false;
    let isSubscribed = false;

    if (userId) {
      // Aggregate direct user permissions and group-based permissions
      const perm = this.db
        .prepare(
          `SELECT
             COALESCE(MAX(cp.can_read), 0) AS can_read,
             COALESCE(MAX(cp.can_edit), 0) AS can_edit,
             COALESCE(MAX(cp.can_view_busy), 0) AS can_view_busy
           FROM calendar_permissions cp
           LEFT JOIN group_members gm ON gm.group_id = cp.group_id AND gm.user_id = ?
           WHERE cp.calendar_id = ?
             AND (cp.user_id = ? OR gm.user_id IS NOT NULL)`
        )
        .get(userId, calendar.id, userId);

      canEdit = Boolean(perm?.can_edit);
      canRead = Boolean(perm?.can_read) || canEdit;
      canViewBusy = Boolean(perm?.can_view_busy) || canRead;

      const sub = this.db
        .prepare('SELECT 1 FROM subscriptions WHERE user_id = ? AND calendar_id = ?')
        .get(userId, calendar.id);
      isSubscribed = Boolean(sub);
    }

    if (calendar.privacy_level === 'public') {
      canRead = true;
      canViewBusy = true;
    } else if (calendar.privacy_level === 'authenticated' && userId) {
      canRead = true;
      canViewBusy = true;
    } else if (calendar.privacy_level === 'link' && shareToken && calendar.share_token === shareToken) {
      canRead = true;
      canViewBusy = true;
    }

    // Business Rule #2: subscriptions provide read-only updates, never edit access
    if (isSubscribed && (calendar.privacy_level === 'public' || calendar.privacy_level === 'authenticated')) {
      canRead = true;
      canViewBusy = true;
    }

    let role = 'none';
    if (canEdit) role = 'editor';
    else if (canRead) role = 'reader';
    else if (canViewBusy) role = 'busy_only';

    return { role, canRead, canEdit, canViewBusy, isSubscribed };
  }

  createCalendar(ownerId, { name, description = '', color = '#3b82f6', privacyLevel = 'private', includeInAvailability = true }) {
    this.requireUser(ownerId);
    const cleanName = String(name ?? '').trim();
    if (!cleanName) {
      throw new ValidationError('Укажите название календаря');
    }
    const privacy = privacyLevel || 'private';
    if (!VALID_PRIVACY_LEVELS.includes(privacy)) {
      throw new ValidationError('Некорректный уровень приватности');
    }

    const shareToken = privacy === 'link' ? crypto.randomBytes(12).toString('hex') : null;
    const nowIso = new Date().toISOString();

    const info = this.db
      .prepare(
        `INSERT INTO calendars (owner_id, name, description, color, privacy_level, share_token, include_in_availability, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        Number(ownerId),
        cleanName,
        String(description ?? '').trim(),
        String(color || '#3b82f6'),
        privacy,
        shareToken,
        includeInAvailability ? 1 : 0,
        nowIso,
        nowIso
      );

    return this.getCalendarDetails(Number(ownerId), info.lastInsertRowid);
  }

  updateCalendar(actorId, calendarId, { name, description, color, privacyLevel, includeInAvailability }) {
    const calendar = this.requireOwner(actorId, calendarId);
    const cleanName = name !== undefined ? String(name).trim() : calendar.name;
    if (!cleanName) {
      throw new ValidationError('Укажите название календаря');
    }
    const nextPrivacy = privacyLevel !== undefined ? privacyLevel : calendar.privacy_level;
    if (!VALID_PRIVACY_LEVELS.includes(nextPrivacy)) {
      throw new ValidationError('Некорректный уровень приватности');
    }

    let shareToken = calendar.share_token;
    if (nextPrivacy === 'link' && !shareToken) {
      shareToken = crypto.randomBytes(12).toString('hex');
    }

    const nextDesc = description !== undefined ? String(description).trim() : calendar.description;
    const nextColor = color !== undefined ? String(color) : calendar.color;
    const nextAvail =
      includeInAvailability !== undefined
        ? includeInAvailability
          ? 1
          : 0
        : calendar.include_in_availability;

    this.db
      .prepare(
        `UPDATE calendars
         SET name = ?, description = ?, color = ?, privacy_level = ?, share_token = ?,
             include_in_availability = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(cleanName, nextDesc, nextColor, nextPrivacy, shareToken, nextAvail, new Date().toISOString(), calendar.id);

    return this.getCalendarDetails(actorId, calendar.id);
  }

  /**
   * Deletes calendar and cascades events, reminders, queue items, permissions, and subscriptions.
   */
  deleteCalendar(actorId, calendarId) {
    const calendar = this.requireOwner(actorId, calendarId);
    runInTransaction(this.db, () => {
      // Explicit cleanup of notification queue entries tied to events of this calendar
      this.db
        .prepare(
          `DELETE FROM notification_queue
           WHERE reminder_id IN (
             SELECT r.id FROM reminders r
             JOIN events e ON e.id = r.event_id
             WHERE e.calendar_id = ?
           )`
        )
        .run(calendar.id);
      this.db.prepare('DELETE FROM calendars WHERE id = ?').run(calendar.id);
    });
    return { deletedId: calendar.id };
  }

  grantPermission(actorId, calendarId, { userEmail, userId, groupId, canRead = true, canEdit = false, canViewBusy = true }) {
    const calendar = this.requireOwner(actorId, calendarId);

    if (groupId) {
      const group = this.db.prepare('SELECT id FROM groups WHERE id = ?').get(Number(groupId));
      if (!group) {
        throw new NotFoundError('Группа не найдена');
      }
      this.db
        .prepare(
          `INSERT INTO calendar_permissions (calendar_id, group_id, user_id, can_read, can_edit, can_view_busy)
           VALUES (?, ?, NULL, ?, ?, ?)
           ON CONFLICT(calendar_id, group_id) WHERE group_id IS NOT NULL
           DO UPDATE SET can_read = excluded.can_read, can_edit = excluded.can_edit, can_view_busy = excluded.can_view_busy`
        )
        .run(calendar.id, group.id, canRead || canEdit ? 1 : 0, canEdit ? 1 : 0, canViewBusy || canRead || canEdit ? 1 : 0);
    } else {
      let target = null;
      if (userId) {
        target = this.db.prepare('SELECT id FROM users WHERE id = ?').get(Number(userId));
      } else if (userEmail) {
        target = this.db
          .prepare('SELECT id FROM users WHERE email = ?')
          .get(String(userEmail).trim().toLowerCase());
      }
      if (!target) {
        throw new NotFoundError('Пользователь не найден');
      }
      if (target.id === calendar.owner_id) {
        throw new ValidationError('Владелец уже обладает полными правами на календарь');
      }
      this.db
        .prepare(
          `INSERT INTO calendar_permissions (calendar_id, group_id, user_id, can_read, can_edit, can_view_busy)
           VALUES (?, NULL, ?, ?, ?, ?)
           ON CONFLICT(calendar_id, user_id) WHERE user_id IS NOT NULL
           DO UPDATE SET can_read = excluded.can_read, can_edit = excluded.can_edit, can_view_busy = excluded.can_view_busy`
        )
        .run(calendar.id, target.id, canRead || canEdit ? 1 : 0, canEdit ? 1 : 0, canViewBusy || canRead || canEdit ? 1 : 0);
    }

    return this.getCalendarDetails(actorId, calendar.id);
  }

  revokePermission(actorId, calendarId, permissionId) {
    const calendar = this.requireOwner(actorId, calendarId);
    const info = this.db
      .prepare('DELETE FROM calendar_permissions WHERE id = ? AND calendar_id = ?')
      .run(Number(permissionId), calendar.id);
    if (info.changes === 0) {
      throw new NotFoundError('Запись прав доступа не найдена');
    }
    return this.getCalendarDetails(actorId, calendar.id);
  }

  subscribe(userId, calendarId) {
    this.requireUser(userId);
    const calendar = this.getCalendarOrThrow(calendarId);
    if (calendar.owner_id === Number(userId)) {
      throw new ValidationError('Нельзя подписаться на собственный календарь');
    }
    if (!['public', 'authenticated'].includes(calendar.privacy_level)) {
      throw new ForbiddenError('Календарь не является публичным и недоступен для подписки');
    }
    const existing = this.db
      .prepare('SELECT id FROM subscriptions WHERE user_id = ? AND calendar_id = ?')
      .get(Number(userId), calendar.id);
    if (existing) {
      throw new ConflictError('Вы уже подписаны на этот календарь');
    }

    this.db
      .prepare('INSERT INTO subscriptions (user_id, calendar_id, created_at) VALUES (?, ?, ?)')
      .run(Number(userId), calendar.id, new Date().toISOString());

    return this.listSubscriptions(userId);
  }

  unsubscribe(userId, calendarId) {
    const info = this.db
      .prepare('DELETE FROM subscriptions WHERE user_id = ? AND calendar_id = ?')
      .run(Number(userId), Number(calendarId));
    if (info.changes === 0) {
      throw new NotFoundError('Активная подписка не найдена');
    }
    return this.listSubscriptions(userId);
  }

  listSubscriptions(userId) {
    return this.db
      .prepare(
        `SELECT c.*, u.name AS owner_name, u.lastname AS owner_lastname, u.email AS owner_email,
                s.created_at AS subscribed_at
         FROM subscriptions s
         JOIN calendars c ON c.id = s.calendar_id
         JOIN users u ON u.id = c.owner_id
         WHERE s.user_id = ?
           AND c.privacy_level IN ('public', 'authenticated')
         ORDER BY s.created_at DESC`
      )
      .all(Number(userId));
  }

  listPublicCalendars(actorUser = null, search = '') {
    const q = String(search).trim().toLowerCase();
    const allowedLevels = actorUser ? ['public', 'authenticated'] : ['public'];
    const placeholders = allowedLevels.map(() => '?').join(', ');
    const rows = this.db
      .prepare(
        `SELECT c.*, u.name AS owner_name, u.lastname AS owner_lastname, u.email AS owner_email,
                (SELECT COUNT(*) FROM events e WHERE e.calendar_id = c.id) AS event_count
         FROM calendars c
         JOIN users u ON u.id = c.owner_id
         WHERE c.privacy_level IN (${placeholders})
         ORDER BY c.created_at DESC`
      )
      .all(...allowedLevels)
      .filter(
        (cal) =>
          !q ||
          `${cal.name} ${cal.description} ${cal.owner_name} ${cal.owner_lastname}`.toLowerCase().includes(q)
      );

    return rows.map((cal) => ({
      ...cal,
      access: this.resolveAccess(cal, actorUser),
    }));
  }

  getCalendarByShareToken(token, actorUser = null) {
    const calendar = this.db
      .prepare(
        `SELECT c.*, u.name AS owner_name, u.lastname AS owner_lastname, u.email AS owner_email
         FROM calendars c
         JOIN users u ON u.id = c.owner_id
         WHERE c.share_token = ?`
      )
      .get(String(token));
    if (!calendar || !['link', 'public', 'authenticated'].includes(calendar.privacy_level)) {
      throw new NotFoundError('Календарь по ссылке не найден или доступ закрыт');
    }
    const access = this.resolveAccess(calendar, actorUser, token);
    if (!access.canRead) {
      throw new ForbiddenError('Недостаточно прав для просмотра календаря');
    }
    return { ...calendar, access };
  }

  getCalendarDetails(actorId, calendarId) {
    const calendar = this.getCalendarOrThrow(calendarId);
    const access = this.resolveAccess(calendar, { id: actorId });
    if (!access.canRead) {
      throw new ForbiddenError('Недостаточно прав для просмотра календаря');
    }

    let permissions = [];
    if (access.role === 'owner') {
      permissions = this.db
        .prepare(
          `SELECT cp.*, u.name AS user_name, u.lastname AS user_lastname, u.email AS user_email,
                  g.name AS group_name
           FROM calendar_permissions cp
           LEFT JOIN users u ON u.id = cp.user_id
           LEFT JOIN groups g ON g.id = cp.group_id
           WHERE cp.calendar_id = ?
           ORDER BY cp.id ASC`
        )
        .all(calendar.id)
        .map((p) => ({
          ...p,
          can_read: Boolean(p.can_read),
          can_edit: Boolean(p.can_edit),
          can_view_busy: Boolean(p.can_view_busy),
        }));
    }

    return {
      ...calendar,
      include_in_availability: Boolean(calendar.include_in_availability),
      access,
      permissions,
    };
  }

  listAccessibleCalendars(userId) {
    const uid = Number(userId);
    const rows = this.db
      .prepare(
        `SELECT DISTINCT c.*, u.name AS owner_name, u.lastname AS owner_lastname, u.email AS owner_email
         FROM calendars c
         JOIN users u ON u.id = c.owner_id
         LEFT JOIN calendar_permissions cp ON cp.calendar_id = c.id
         LEFT JOIN group_members gm ON gm.group_id = cp.group_id AND gm.user_id = ?
         LEFT JOIN subscriptions s ON s.calendar_id = c.id AND s.user_id = ?
         WHERE c.owner_id = ?
            OR cp.user_id = ?
            OR gm.user_id IS NOT NULL
            OR (s.user_id IS NOT NULL AND c.privacy_level IN ('public', 'authenticated'))
         ORDER BY (c.owner_id = ?) DESC, c.created_at ASC`
      )
      .all(uid, uid, uid, uid, uid);

    return rows.map((cal) => this.getCalendarDetails(uid, cal.id));
  }
}
