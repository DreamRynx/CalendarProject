export const RU_WEEKDAYS_SHORT = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
export const RU_MONTHS = [
  'Январь',
  'Февраль',
  'Март',
  'Апрель',
  'Май',
  'Июнь',
  'Июль',
  'Август',
  'Сентябрь',
  'Октябрь',
  'Ноябрь',
  'Декабрь',
];

/**
 * Convert an ISO UTC string into 'YYYY-MM-DDTHH:mm' in UTC for consistent <input type="datetime-local"> editing.
 * Keeping UTC alignment across calendar grid and seed events avoids timezone shift confusion.
 */
export function toDateTimeInputUtc(isoString) {
  if (!isoString) return '';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 16);
}

export function fromDateTimeInputUtc(inputValue) {
  if (!inputValue) return '';
  if (inputValue.endsWith('Z')) return inputValue;
  return `${inputValue}:00.000Z`;
}

export function formatUtcTime(isoString) {
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(11, 16);
}

export function formatUtcDateTime(isoString) {
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return '';
  const day = String(d.getUTCDate()).padStart(2, '0');
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  const year = d.getUTCFullYear();
  const time = d.toISOString().slice(11, 16);
  return `${day}.${month}.${year} ${time}`;
}

export function startOfUtcDay(date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 0, 0, 0, 0));
}

export function addUtcDays(date, days) {
  const next = new Date(date.getTime());
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

export function getStartOfUtcWeek(date) {
  const d = startOfUtcDay(date);
  const day = d.getUTCDay(); // 0 Sun .. 6 Sat
  const diff = day === 0 ? -6 : 1 - day; // Monday start
  return addUtcDays(d, diff);
}

export function getMonthGridDays(year, month) {
  const firstDay = new Date(Date.UTC(year, month, 1));
  const start = getStartOfUtcWeek(firstDay);
  const days = [];
  for (let i = 0; i < 42; i += 1) {
    days.push(addUtcDays(start, i));
  }
  return days;
}

export function utcDateKey(date) {
  return date.toISOString().slice(0, 10);
}
