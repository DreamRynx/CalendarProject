import { runInTransaction } from '../db/database.js';
import { parseValidDate, toIsoDateOnly } from '../utils/dates.js';
import { ForbiddenError, NotFoundError, ValidationError } from '../utils/errors.js';
import { RecurrenceEngine } from './RecurrenceEngine.js';
import { ReminderStateMachine } from './ReminderStateMachine.js';

/**
 * Domain service for Aggregate: Событие (CRUD, series exceptions, range expansion,
 * and automatic Lab 4 rules for cascading reminder updates/deletes).
 */
export class EventService {
  constructor(db, calendarAccessService) {
    this.db = db;
    this.calendarAccess = calendarAccessService;
  }

  getEventRawOrThrow(eventId) {
    const event = this.db.prepare('SELECT * FROM events WHERE id = ?').get(Number(eventId));
    if (!event) {
      throw new NotFoundError('Событие не найдено');
    }
    return event;
  }

  requireEventEditAccess(actorId, eventId) {
    const event = this.getEventRawOrThrow(eventId);
    const calendar = this.calendarAccess.getCalendarOrThrow(event.calendar_id);
    const access = this.calendarAccess.resolveAccess(calendar, { id: actorId });
    if (!access.canEdit) {
      throw new ForbiddenError('Нет прав на изменение событий в этом календаре');
    }
    return { event, calendar, access };
  }

  getRecurrenceAndExceptions(eventId) {
    const rule = this.db.prepare('SELECT * FROM recurrence_rules WHERE event_id = ?').get(eventId) || null;
    const exceptions = this.db
      .prepare('SELECT * FROM series_exceptions WHERE event_id = ? ORDER BY original_date ASC')
      .all(eventId);
    return { rule, exceptions };
  }

  getEventDetails(actorUser, eventId, shareToken = null) {
    const event = this.getEventRawOrThrow(eventId);
    const calendar = this.calendarAccess.getCalendarOrThrow(event.calendar_id);
    const access = this.calendarAccess.resolveAccess(calendar, actorUser, shareToken);
    if (!access.canRead) {
      throw new ForbiddenError('Недостаточно прав для просмотра события');
    }

    const { rule, exceptions } = this.getRecurrenceAndExceptions(event.id);
    const reminders = actorUser
      ? this.db
          .prepare(
            `SELECT r.*, p.name AS plugin_name, p.channel_type
             FROM reminders r
             LEFT JOIN plugins p ON p.id = r.plugin_id
             WHERE r.event_id = ? AND r.user_id = ?
             ORDER BY r.offset_minutes ASC`
          )
          .all(event.id, Number(actorUser.id))
      : [];

    return {
      ...event,
      calendar_name: calendar.name,
      calendar_color: calendar.color,
      access,
      recurrence_rule: rule,
      series_exceptions: exceptions,
      reminders,
    };
  }

  createEvent(actorId, { calendarId, title, description = '', startAt, endAt, recurrenceRule = null }) {
    const cleanTitle = String(title ?? '').trim();
    if (!cleanTitle) {
      throw new ValidationError('Укажите название события');
    }

    const calendar = this.calendarAccess.getCalendarOrThrow(calendarId);
    const access = this.calendarAccess.resolveAccess(calendar, { id: actorId });
    if (!access.canEdit) {
      throw new ForbiddenError('Нет прав на добавление событий в этот календарь');
    }

    const { start, end } = RecurrenceEngine.validateInterval(startAt, endAt);
    const validRule = recurrenceRule ? RecurrenceEngine.validateRule(recurrenceRule, start) : null;
    const nowIso = new Date().toISOString();

    const eventId = runInTransaction(this.db, () => {
      const info = this.db
        .prepare(
          `INSERT INTO events (calendar_id, title, description, start_at, end_at, created_by, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          calendar.id,
          cleanTitle,
          String(description ?? '').trim(),
          start.toISOString(),
          end.toISOString(),
          Number(actorId),
          nowIso,
          nowIso
        );

      const newId = Number(info.lastInsertRowid);
      if (validRule) {
        this.db
          .prepare(
            `INSERT INTO recurrence_rules (event_id, freq, interval_value, weekdays, series_end_date)
             VALUES (?, ?, ?, ?, ?)`
          )
          .run(newId, validRule.freq, validRule.interval_value, validRule.weekdays, validRule.series_end_date);
      }
      return newId;
    });

    return this.getEventDetails({ id: actorId }, eventId);
  }

  /**
   * Updates an event (entire series/event, or a single occurrence via SeriesException).
   * When start time changes, automatically recalculates attached reminders per Lab 4 Rule #4.
   */
  updateEvent(actorId, eventId, { title, description, startAt, endAt, recurrenceRule, occurrenceDate, editScope = 'series' }) {
    const { event } = this.requireEventEditAccess(actorId, eventId);

    const nextTitle = title !== undefined ? String(title).trim() : event.title;
    if (!nextTitle) {
      throw new ValidationError('Укажите название события');
    }
    const nextDesc = description !== undefined ? String(description).trim() : event.description;
    const nextStartRaw = startAt !== undefined ? startAt : event.start_at;
    const nextEndRaw = endAt !== undefined ? endAt : event.end_at;
    const { start, end } = RecurrenceEngine.validateInterval(nextStartRaw, nextEndRaw);

    if (editScope === 'occurrence' && occurrenceDate) {
      const occDate = toIsoDateOnly(parseValidDate(occurrenceDate, 'Оригинальная дата'));
      runInTransaction(this.db, () => {
        this.db
          .prepare(
            `INSERT INTO series_exceptions
             (event_id, original_date, exception_type, override_title, override_description, override_start_at, override_end_at)
             VALUES (?, ?, 'edited', ?, ?, ?, ?)
             ON CONFLICT(event_id, original_date) DO UPDATE SET
               exception_type = 'edited',
               override_title = excluded.override_title,
               override_description = excluded.override_description,
               override_start_at = excluded.override_start_at,
               override_end_at = excluded.override_end_at`
          )
          .run(event.id, occDate, nextTitle, nextDesc, start.toISOString(), end.toISOString());
      });
      return this.getEventDetails({ id: actorId }, event.id);
    }

    const validRule =
      recurrenceRule === undefined
        ? undefined
        : recurrenceRule === null
          ? null
          : RecurrenceEngine.validateRule(recurrenceRule, start);

    const now = new Date();
    const startChanged = start.toISOString() !== event.start_at;

    runInTransaction(this.db, () => {
      this.db
        .prepare(
          `UPDATE events
           SET title = ?, description = ?, start_at = ?, end_at = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(nextTitle, nextDesc, start.toISOString(), end.toISOString(), now.toISOString(), event.id);

      if (validRule === null) {
        this.db.prepare('DELETE FROM recurrence_rules WHERE event_id = ?').run(event.id);
        this.db.prepare('DELETE FROM series_exceptions WHERE event_id = ?').run(event.id);
      } else if (validRule !== undefined) {
        this.db
          .prepare(
            `INSERT INTO recurrence_rules (event_id, freq, interval_value, weekdays, series_end_date)
             VALUES (?, ?, ?, ?, ?)
             ON CONFLICT(event_id) DO UPDATE SET
               freq = excluded.freq,
               interval_value = excluded.interval_value,
               weekdays = excluded.weekdays,
               series_end_date = excluded.series_end_date`
          )
          .run(event.id, validRule.freq, validRule.interval_value, validRule.weekdays, validRule.series_end_date);
      }

      if (startChanged) {
        this.rescheduleEventReminders(event.id, start, now);
      }
    });

    return this.getEventDetails({ id: actorId }, event.id);
  }

  /**
   * Lab 4 rule: recalculate reminder firing times whenever event start changes.
   */
  rescheduleEventReminders(eventId, newEventStart, now = new Date()) {
    const reminders = this.db.prepare('SELECT * FROM reminders WHERE event_id = ?').all(eventId);
    for (const reminder of reminders) {
      const nextRemindAt = ReminderStateMachine.computeRemindAt(newEventStart, reminder.offset_minutes);
      const nextState = ReminderStateMachine.recalculateOnEdit(reminder.status, nextRemindAt, now);

      this.db
        .prepare('UPDATE reminders SET remind_at = ?, status = ?, updated_at = ? WHERE id = ?')
        .run(nextRemindAt.toISOString(), nextState.status, now.toISOString(), reminder.id);

      if (nextState.clearQueue) {
        this.db.prepare('DELETE FROM notification_queue WHERE reminder_id = ?').run(reminder.id);
      }
    }
  }

  deleteEvent(actorId, eventId, { occurrenceDate = null, deleteScope = 'series' } = {}) {
    const { event } = this.requireEventEditAccess(actorId, eventId);

    if (deleteScope === 'occurrence' && occurrenceDate) {
      const occDate = toIsoDateOnly(parseValidDate(occurrenceDate, 'Оригинальная дата'));
      this.db
        .prepare(
          `INSERT INTO series_exceptions (event_id, original_date, exception_type)
           VALUES (?, ?, 'deleted')
           ON CONFLICT(event_id, original_date) DO UPDATE SET exception_type = 'deleted'`
        )
        .run(event.id, occDate);
      return { deletedId: event.id, scope: 'occurrence', occurrenceDate: occDate };
    }

    runInTransaction(this.db, () => {
      // Lab 4 Rule: cascade removal of reminders & active notification queue items
      this.db
        .prepare(
          `DELETE FROM notification_queue
           WHERE reminder_id IN (SELECT id FROM reminders WHERE event_id = ?)`
        )
        .run(event.id);
      this.db.prepare('DELETE FROM reminders WHERE event_id = ?').run(event.id);
      this.db.prepare('DELETE FROM events WHERE id = ?').run(event.id);
    });

    return { deletedId: event.id, scope: 'series' };
  }

  getEventsInRange(actorUser, { calendarIds = null, rangeStart, rangeEnd, shareToken = null }) {
    const start = parseValidDate(rangeStart, 'Начало периода');
    const end = parseValidDate(rangeEnd, 'Конец периода');
    if (end <= start) {
      throw new ValidationError('Конец периода должен быть позже начала периода');
    }

    let candidateCalendars;
    if (shareToken) {
      const cal = this.calendarAccess.getCalendarByShareToken(shareToken, actorUser);
      candidateCalendars = [cal];
    } else if (Array.isArray(calendarIds) && calendarIds.length > 0) {
      const placeholders = calendarIds.map(() => '?').join(', ');
      candidateCalendars = this.db
        .prepare(
          `SELECT c.*, u.name AS owner_name, u.lastname AS owner_lastname
           FROM calendars c
           JOIN users u ON u.id = c.owner_id
           WHERE c.id IN (${placeholders})`
        )
        .all(...calendarIds.map(Number));
    } else if (actorUser) {
      candidateCalendars = this.calendarAccess.listAccessibleCalendars(actorUser.id);
    } else {
      candidateCalendars = this.calendarAccess.listPublicCalendars(null);
    }

    const visibleCalendars = [];
    for (const cal of candidateCalendars) {
      const access = cal.access || this.calendarAccess.resolveAccess(cal, actorUser, shareToken);
      if (access.canRead) {
        visibleCalendars.push({ ...cal, access });
      }
    }

    if (visibleCalendars.length === 0) return [];

    const calMap = new Map(visibleCalendars.map((c) => [c.id, c]));
    const placeholders = visibleCalendars.map(() => '?').join(', ');

    const rawEvents = this.db
      .prepare(
        `SELECT e.*
         FROM events e
         LEFT JOIN recurrence_rules rr ON rr.event_id = e.id
         WHERE e.calendar_id IN (${placeholders})
           AND (
             (rr.id IS NULL AND e.end_at > ? AND e.start_at < ?)
             OR (rr.id IS NOT NULL AND e.start_at < ? AND (rr.series_end_date IS NULL OR rr.series_end_date >= ?))
           )
         ORDER BY e.start_at ASC`
      )
      .all(...visibleCalendars.map((c) => c.id), start.toISOString(), end.toISOString(), end.toISOString(), start.toISOString());

    const occurrences = [];
    for (const event of rawEvents) {
      const { rule, exceptions } = this.getRecurrenceAndExceptions(event.id);
      const cal = calMap.get(event.calendar_id);
      const expanded = RecurrenceEngine.expandOccurrences(event, rule, exceptions, start, end);
      for (const occ of expanded) {
        occurrences.push({
          ...occ,
          calendar_name: cal.name,
          calendar_color: cal.color,
          calendar_privacy: cal.privacy_level,
          access_role: cal.access.role,
          can_edit: cal.access.canEdit,
        });
      }
    }

    occurrences.sort((a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime());
    return occurrences;
  }
}
