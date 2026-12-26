import { ValidationError } from './errors.js';

/**
 * Parse a date/datetime value into a valid Date instance or throw ValidationError.
 */
export function parseValidDate(value, fieldLabel = 'Дата') {
  if (!value) {
    throw new ValidationError(`Поле «${fieldLabel}» обязательно для заполнения`);
  }
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new ValidationError(`Некорректный формат поля «${fieldLabel}»`);
  }
  return date;
}

/**
 * Format a Date as YYYY-MM-DD in UTC for series exception matching.
 */
export function toIsoDateOnly(date) {
  return date.toISOString().slice(0, 10);
}

/**
 * Add days/months/years safely in UTC so recurring occurrences stay deterministic across timezones.
 */
export function addCalendarStep(date, freq, interval) {
  const next = new Date(date.getTime());
  if (freq === 'daily') {
    next.setUTCDate(next.getUTCDate() + interval);
  } else if (freq === 'weekly') {
    next.setUTCDate(next.getUTCDate() + interval * 7);
  } else if (freq === 'monthly') {
    const day = next.getUTCDate();
    next.setUTCMonth(next.getUTCMonth() + interval);
    // Clamp overflow (e.g., Jan 31 -> Feb 28) instead of spilling into next month
    if (next.getUTCDate() !== day) {
      next.setUTCDate(0);
    }
  } else if (freq === 'yearly') {
    const month = next.getUTCMonth();
    next.setUTCFullYear(next.getUTCFullYear() + interval);
    if (next.getUTCMonth() !== month) {
      next.setUTCDate(0);
    }
  }
  return next;
}
