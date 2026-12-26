import { addCalendarStep, parseValidDate, toIsoDateOnly } from '../utils/dates.js';
import { ValidationError } from '../utils/errors.js';

export const VALID_FREQS = ['daily', 'weekly', 'monthly', 'yearly'];
const MAX_OCCURRENCES = 500;

/**
 * Pure domain logic for Aggregate: Событие — temporal interval validation,
 * recurrence rule validation (ПравилоПовторения), and occurrence expansion
 * with series exceptions (ИзменениеСерии).
 */
export class RecurrenceEngine {
  static validateInterval(startAt, endAt) {
    const start = parseValidDate(startAt, 'Начало события');
    const end = parseValidDate(endAt, 'Окончание события');
    if (end.getTime() <= start.getTime()) {
      throw new ValidationError('Время окончания события должно быть позже времени начала');
    }
    return { start, end };
  }

  static validateRule(rule, startDate) {
    if (!rule) return null;
    const freq = rule.freq;
    if (!VALID_FREQS.includes(freq)) {
      throw new ValidationError('Недопустимый тип повторения события');
    }
    const interval = Number(rule.interval ?? rule.interval_value ?? 1);
    if (!Number.isInteger(interval) || interval < 1) {
      throw new ValidationError('Интервал повторения должен быть целым числом >= 1');
    }

    let seriesEndDate = null;
    if (rule.seriesEndDate || rule.series_end_date) {
      const parsedEnd = parseValidDate(rule.seriesEndDate || rule.series_end_date, 'Дата окончания серии');
      const startDay = new Date(`${toIsoDateOnly(startDate)}T00:00:00.000Z`);
      if (parsedEnd.getTime() < startDay.getTime()) {
        throw new ValidationError('Дата окончания серии не может быть раньше даты начала события');
      }
      // Inclusive end of day in UTC so occurrences on seriesEndDate are included
      seriesEndDate = `${toIsoDateOnly(parsedEnd)}T23:59:59.999Z`;
    }

    let weekdays = '';
    if (Array.isArray(rule.weekdays)) {
      weekdays = rule.weekdays.map((d) => Number(d)).filter((d) => d >= 0 && d <= 6).join(',');
    } else if (typeof rule.weekdays === 'string' && rule.weekdays.trim()) {
      weekdays = rule.weekdays
        .split(',')
        .map((d) => Number(d.trim()))
        .filter((d) => !Number.isNaN(d) && d >= 0 && d <= 6)
        .join(',');
    }

    return {
      freq,
      interval_value: interval,
      weekdays,
      series_end_date: seriesEndDate,
    };
  }

  /**
   * Expand a single event (with optional recurrence rule and series exceptions) into
   * concrete occurrences overlapping [rangeStart, rangeEnd].
   */
  static expandOccurrences(event, rule, exceptions = [], rangeStart, rangeEnd) {
    const windowStart = parseValidDate(rangeStart, 'Начало периода');
    const windowEnd = parseValidDate(rangeEnd, 'Конец периода');
    const baseStart = new Date(event.start_at);
    const baseEnd = new Date(event.end_at);
    const durationMs = baseEnd.getTime() - baseStart.getTime();

    const exceptionMap = new Map(exceptions.map((ex) => [ex.original_date, ex]));

    if (!rule) {
      if (baseEnd <= windowStart || baseStart >= windowEnd) return [];
      return [
        {
          ...event,
          occurrence_date: toIsoDateOnly(baseStart),
          is_recurring: false,
          recurrence_rule: null,
        },
      ];
    }

    const hardEnd = rule.series_end_date
      ? new Date(Math.min(new Date(rule.series_end_date).getTime(), windowEnd.getTime()))
      : windowEnd;

    const occurrences = [];
    const weekdayFilter = rule.weekdays
      ? new Set(rule.weekdays.split(',').filter(Boolean).map(Number))
      : null;

    if (rule.freq === 'weekly' && weekdayFilter && weekdayFilter.size > 0) {
      // Iterate week-by-week and emit matching weekdays within each interval week
      const baseWeekStart = new Date(baseStart.getTime());
      baseWeekStart.setUTCHours(0, 0, 0, 0);
      baseWeekStart.setUTCDate(baseWeekStart.getUTCDate() - baseWeekStart.getUTCDay());

      const timeOffsetMs =
        baseStart.getUTCHours() * 3600000 +
        baseStart.getUTCMinutes() * 60000 +
        baseStart.getUTCSeconds() * 1000 +
        baseStart.getUTCMilliseconds();

      let weekCursor = new Date(baseWeekStart.getTime());
      let safety = 0;

      while (weekCursor <= hardEnd && occurrences.length < MAX_OCCURRENCES && safety < 2000) {
        safety += 1;
        for (let dayOfWeek = 0; dayOfWeek <= 6; dayOfWeek += 1) {
          if (!weekdayFilter.has(dayOfWeek)) continue;
          const occStart = new Date(weekCursor.getTime() + dayOfWeek * 86400000 + timeOffsetMs);
          if (occStart < baseStart || occStart > hardEnd) continue;
          const occ = this.buildOccurrence(event, rule, exceptionMap, occStart, durationMs, windowStart, windowEnd);
          if (occ) occurrences.push(occ);
        }
        weekCursor.setUTCDate(weekCursor.getUTCDate() + 7 * rule.interval_value);
      }
      return occurrences;
    }

    let cursor = new Date(baseStart.getTime());
    let iterations = 0;

    while (cursor <= hardEnd && occurrences.length < MAX_OCCURRENCES && iterations < 2000) {
      iterations += 1;
      const occ = this.buildOccurrence(event, rule, exceptionMap, cursor, durationMs, windowStart, windowEnd);
      if (occ) occurrences.push(occ);
      cursor = addCalendarStep(cursor, rule.freq, rule.interval_value);
    }

    return occurrences;
  }

  static buildOccurrence(event, rule, exceptionMap, occStart, durationMs, windowStart, windowEnd) {
    const occDate = toIsoDateOnly(occStart);
    const exception = exceptionMap.get(occDate);
    if (exception?.exception_type === 'deleted') {
      return null;
    }

    const start =
      exception?.exception_type === 'edited' && exception.override_start_at
        ? new Date(exception.override_start_at)
        : occStart;
    const end =
      exception?.exception_type === 'edited' && exception.override_end_at
        ? new Date(exception.override_end_at)
        : new Date(start.getTime() + durationMs);

    if (end <= windowStart || start >= windowEnd) {
      return null;
    }

    return {
      ...event,
      title: exception?.override_title ?? event.title,
      description: exception?.override_description ?? event.description,
      start_at: start.toISOString(),
      end_at: end.toISOString(),
      occurrence_date: occDate,
      is_recurring: true,
      is_exception: Boolean(exception),
      recurrence_rule: rule,
    };
  }
}
