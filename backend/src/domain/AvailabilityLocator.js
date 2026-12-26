import { parseValidDate } from '../utils/dates.js';
import { ForbiddenError, NotFoundError, ValidationError } from '../utils/errors.js';
import { sanitizeUser } from './AuthService.js';
import { RecurrenceEngine } from './RecurrenceEngine.js';

/**
 * Domain service for the Availability Locator ("Локатор доступности"):
 * computes busy and free time windows across a user's availability-enabled calendars
 * without exposing private event titles, descriptions, or calendar metadata (Business Rule #7).
 */
export class AvailabilityLocator {
  constructor(db) {
    this.db = db;
  }

  /**
   * Merge overlapping or touching [start, end] intervals (sorted by start).
   */
  static mergeIntervals(intervals) {
    if (!intervals.length) return [];
    const sorted = [...intervals]
      .map((item) => ({
        start: new Date(item.start).getTime(),
        end: new Date(item.end).getTime(),
      }))
      .filter((item) => item.end > item.start)
      .sort((a, b) => a.start - b.start);

    if (!sorted.length) return [];

    const merged = [sorted[0]];
    for (let i = 1; i < sorted.length; i += 1) {
      const curr = sorted[i];
      const prev = merged[merged.length - 1];
      if (curr.start <= prev.end) {
        prev.end = Math.max(prev.end, curr.end);
      } else {
        merged.push(curr);
      }
    }

    return merged.map((m) => ({
      start: new Date(m.start).toISOString(),
      end: new Date(m.end).toISOString(),
    }));
  }

  /**
   * Invert merged busy intervals within [rangeStart, rangeEnd] into free slots.
   */
  static computeFreeSlots(busyIntervals, rangeStart, rangeEnd, minDurationMinutes = 15) {
    const windowStart = parseValidDate(rangeStart, 'Начало периода').getTime();
    const windowEnd = parseValidDate(rangeEnd, 'Конец периода').getTime();
    const minMs = Math.max(1, Number(minDurationMinutes)) * 60000;

    const mergedBusy = this.mergeIntervals(
      busyIntervals.map((b) => ({
        start: Math.max(windowStart, new Date(b.start).getTime()),
        end: Math.min(windowEnd, new Date(b.end).getTime()),
      }))
    );

    const free = [];
    let cursor = windowStart;

    for (const busy of mergedBusy) {
      const bStart = new Date(busy.start).getTime();
      const bEnd = new Date(busy.end).getTime();
      if (bStart - cursor >= minMs) {
        free.push({
          start: new Date(cursor).toISOString(),
          end: new Date(bStart).toISOString(),
        });
      }
      cursor = Math.max(cursor, bEnd);
    }

    if (windowEnd - cursor >= minMs) {
      free.push({
        start: new Date(cursor).toISOString(),
        end: new Date(windowEnd).toISOString(),
      });
    }

    return free;
  }

  getUserAvailability(viewerUser, targetUserId, rangeStart, rangeEnd) {
    const start = parseValidDate(rangeStart, 'Начало периода');
    const end = parseValidDate(rangeEnd, 'Конец периода');
    if (end <= start) {
      throw new ValidationError('Конец периода должен быть позже начала периода');
    }

    const target = this.db.prepare('SELECT * FROM users WHERE id = ?').get(Number(targetUserId));
    if (!target || target.is_blocked) {
      throw new NotFoundError('Пользователь не найден');
    }

    const isSelf = viewerUser && Number(viewerUser.id) === target.id;
    if (!isSelf && !target.availability_enabled) {
      throw new ForbiddenError('Информация о занятости недоступна');
    }

    const calendars = this.db
      .prepare('SELECT id FROM calendars WHERE owner_id = ? AND include_in_availability = 1')
      .all(target.id);

    if (calendars.length === 0) {
      return {
        user: sanitizeUser(target),
        rangeStart: start.toISOString(),
        rangeEnd: end.toISOString(),
        busySlots: [],
        freeSlots: [{ start: start.toISOString(), end: end.toISOString() }],
      };
    }

    const placeholders = calendars.map(() => '?').join(', ');
    const events = this.db
      .prepare(
        `SELECT e.*
         FROM events e
         LEFT JOIN recurrence_rules rr ON rr.event_id = e.id
         WHERE e.calendar_id IN (${placeholders})
           AND (
             (rr.id IS NULL AND e.end_at > ? AND e.start_at < ?)
             OR (rr.id IS NOT NULL AND e.start_at < ? AND (rr.series_end_date IS NULL OR rr.series_end_date >= ?))
           )`
      )
      .all(...calendars.map((c) => c.id), start.toISOString(), end.toISOString(), end.toISOString(), start.toISOString());

    const rawBusy = [];
    for (const ev of events) {
      const rule = this.db.prepare('SELECT * FROM recurrence_rules WHERE event_id = ?').get(ev.id) || null;
      const exceptions = this.db.prepare('SELECT * FROM series_exceptions WHERE event_id = ?').all(ev.id);
      const expanded = RecurrenceEngine.expandOccurrences(ev, rule, exceptions, start, end);
      for (const occ of expanded) {
        // Strictly strip title/description/calendar details — only anonymous intervals!
        rawBusy.push({
          start: new Date(Math.max(start.getTime(), new Date(occ.start_at).getTime())).toISOString(),
          end: new Date(Math.min(end.getTime(), new Date(occ.end_at).getTime())).toISOString(),
        });
      }
    }

    const busySlots = AvailabilityLocator.mergeIntervals(rawBusy);
    const freeSlots = AvailabilityLocator.computeFreeSlots(busySlots, start, end, 15);

    return {
      user: sanitizeUser(target),
      rangeStart: start.toISOString(),
      rangeEnd: end.toISOString(),
      busySlots,
      freeSlots,
    };
  }

  /**
   * Computes shared free meeting windows across multiple users at once.
   */
  findCommonFreeSlots(viewerUser, targetUserIds, rangeStart, rangeEnd, minDurationMinutes = 30) {
    const ids = [...new Set(targetUserIds.map(Number).filter(Boolean))];
    if (ids.length === 0) {
      throw new ValidationError('Выберите хотя бы одного пользователя');
    }

    const perUser = ids.map((uid) => this.getUserAvailability(viewerUser, uid, rangeStart, rangeEnd));
    const allBusy = perUser.flatMap((entry) => entry.busySlots);
    const commonFreeSlots = AvailabilityLocator.computeFreeSlots(
      allBusy,
      rangeStart,
      rangeEnd,
      minDurationMinutes
    );

    return {
      rangeStart: parseValidDate(rangeStart).toISOString(),
      rangeEnd: parseValidDate(rangeEnd).toISOString(),
      minDurationMinutes: Number(minDurationMinutes),
      participants: perUser,
      commonFreeSlots,
    };
  }
}
