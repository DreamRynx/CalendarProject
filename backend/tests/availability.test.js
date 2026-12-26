import assert from 'node:assert/strict';
import test from 'node:test';
import { createDatabase } from '../src/db/database.js';
import { AuthService } from '../src/domain/AuthService.js';
import { AvailabilityLocator } from '../src/domain/AvailabilityLocator.js';
import { CalendarAccessService } from '../src/domain/CalendarAccessService.js';
import { EventService } from '../src/domain/EventService.js';
import { ForbiddenError } from '../src/utils/errors.js';

test('AvailabilityLocator: merges busy intervals, computes free slots, and hides private details', () => {
  const db = createDatabase(':memory:');
  try {
    const auth = new AuthService(db);
    const calendars = new CalendarAccessService(db);
    const events = new EventService(db, calendars);
    const locator = new AvailabilityLocator(db);

    const ivan = auth.register({ name: 'Иван', lastname: 'А', email: 'ivan@t.ru', password: 'password1' }).user;
    const anna = auth.register({ name: 'Анна', lastname: 'Б', email: 'anna@t.ru', password: 'password1' }).user;

    const ivanPriv = calendars.createCalendar(ivan.id, {
      name: 'Секретный',
      privacyLevel: 'private',
      includeInAvailability: true,
    });
    const ivanHiddenFromAvail = calendars.createCalendar(ivan.id, {
      name: 'Фон',
      privacyLevel: 'private',
      includeInAvailability: false,
    });
    const annaPriv = calendars.createCalendar(anna.id, {
      name: 'Личный Анны',
      privacyLevel: 'private',
      includeInAvailability: true,
    });

    // Overlapping intervals for Ivan: 10:00-11:30 and 11:00-12:00 => merged 10:00-12:00
    events.createEvent(ivan.id, {
      calendarId: ivanPriv.id,
      title: 'Секретный визит к врачу',
      description: 'Важные детали',
      startAt: '2026-12-20T10:00:00.000Z',
      endAt: '2026-12-20T11:30:00.000Z',
    });
    events.createEvent(ivan.id, {
      calendarId: ivanPriv.id,
      title: 'Второй звонок',
      startAt: '2026-12-20T11:00:00.000Z',
      endAt: '2026-12-20T12:00:00.000Z',
    });
    // Event in calendar excluded from availability should NOT block free slots
    events.createEvent(ivan.id, {
      calendarId: ivanHiddenFromAvail.id,
      title: 'Не учитывать',
      startAt: '2026-12-20T14:00:00.000Z',
      endAt: '2026-12-20T16:00:00.000Z',
    });

    // Anna busy 13:00-15:00
    events.createEvent(anna.id, {
      calendarId: annaPriv.id,
      title: 'Приватное событие Анны',
      startAt: '2026-12-20T13:00:00.000Z',
      endAt: '2026-12-20T15:00:00.000Z',
    });

    const ivanAvail = locator.getUserAvailability(
      anna,
      ivan.id,
      '2026-12-20T09:00:00.000Z',
      '2026-12-20T18:00:00.000Z'
    );

    assert.equal(ivanAvail.busySlots.length, 1);
    assert.deepEqual(ivanAvail.busySlots[0], {
      start: '2026-12-20T10:00:00.000Z',
      end: '2026-12-20T12:00:00.000Z',
    });
    // Ensure zero leakage of title/description
    assert.equal(JSON.stringify(ivanAvail.busySlots).includes('Секретный визит'), false);

    // Common free slots for Ivan & Anna on 09:00..18:00 => 09-10, 12-13, 15-18
    const common = locator.findCommonFreeSlots(
      ivan,
      [ivan.id, anna.id],
      '2026-12-20T09:00:00.000Z',
      '2026-12-20T18:00:00.000Z',
      30
    );
    assert.deepEqual(common.commonFreeSlots, [
      { start: '2026-12-20T09:00:00.000Z', end: '2026-12-20T10:00:00.000Z' },
      { start: '2026-12-20T12:00:00.000Z', end: '2026-12-20T13:00:00.000Z' },
      { start: '2026-12-20T15:00:00.000Z', end: '2026-12-20T18:00:00.000Z' },
    ]);

    // When target user disables availability, viewer gets ForbiddenError
    auth.updateProfile(anna.id, { availability_enabled: false });
    assert.throws(
      () =>
        locator.getUserAvailability(
          ivan,
          anna.id,
          '2026-12-20T09:00:00.000Z',
          '2026-12-20T18:00:00.000Z'
        ),
      ForbiddenError
    );
  } finally {
    db.close();
  }
});
