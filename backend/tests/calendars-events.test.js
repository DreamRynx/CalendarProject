import assert from 'node:assert/strict';
import test from 'node:test';
import { createDatabase } from '../src/db/database.js';
import { AuthService } from '../src/domain/AuthService.js';
import { CalendarAccessService } from '../src/domain/CalendarAccessService.js';
import { EventService } from '../src/domain/EventService.js';
import { RecurrenceEngine } from '../src/domain/RecurrenceEngine.js';
import { ForbiddenError, ValidationError } from '../src/utils/errors.js';

function setupEnv() {
  const db = createDatabase(':memory:');
  const auth = new AuthService(db);
  const calendars = new CalendarAccessService(db);
  const events = new EventService(db, calendars);
  const owner = auth.register({ name: 'Иван', lastname: 'А', email: 'owner@test.ru', password: 'password1' }).user;
  const reader = auth.register({ name: 'Анна', lastname: 'Б', email: 'reader@test.ru', password: 'password1' }).user;
  return { db, calendars, events, owner, reader };
}

test('CalendarAccessService: default private, share token, and read-only subscriptions', () => {
  const { db, calendars, owner, reader } = setupEnv();
  try {
    const privCal = calendars.createCalendar(owner.id, { name: 'Личный' });
    assert.equal(privCal.privacy_level, 'private');
    assert.equal(calendars.resolveAccess(privCal, reader).canRead, false);

    const linkCal = calendars.updateCalendar(owner.id, privCal.id, { privacyLevel: 'link' });
    assert.ok(linkCal.share_token);
    assert.equal(calendars.resolveAccess(linkCal, null, linkCal.share_token).canRead, true);
    assert.equal(calendars.resolveAccess(linkCal, null, 'wrong-token').canRead, false);

    const pubCal = calendars.createCalendar(owner.id, { name: 'Публичный', privacyLevel: 'public' });
    const subs = calendars.subscribe(reader.id, pubCal.id);
    assert.equal(subs.length, 1);

    const readerAccess = calendars.resolveAccess(calendars.getCalendarOrThrow(pubCal.id), reader);
    assert.equal(readerAccess.canRead, true);
    assert.equal(readerAccess.canEdit, false); // Business rule #2
    assert.equal(readerAccess.isSubscribed, true);
  } finally {
    db.close();
  }
});

test('RecurrenceEngine: validates intervals, expands daily/weekly/monthly, applies exceptions', () => {
  assert.throws(
    () => RecurrenceEngine.validateInterval('2026-12-17T12:00:00Z', '2026-12-17T11:00:00Z'),
    ValidationError
  );

  const event = {
    id: 1,
    calendar_id: 1,
    title: 'Синк',
    description: '',
    start_at: '2026-12-01T10:00:00.000Z',
    end_at: '2026-12-01T10:30:00.000Z',
  };
  const rule = {
    freq: 'daily',
    interval_value: 2,
    weekdays: '',
    series_end_date: '2026-12-07T23:59:59.999Z',
  };
  const exceptions = [
    { original_date: '2026-12-03', exception_type: 'deleted' },
    {
      original_date: '2026-12-05',
      exception_type: 'edited',
      override_title: 'Особый синк',
      override_description: 'Итоги',
      override_start_at: '2026-12-05T12:00:00.000Z',
      override_end_at: '2026-12-05T13:00:00.000Z',
    },
  ];

  const occs = RecurrenceEngine.expandOccurrences(
    event,
    rule,
    exceptions,
    '2026-12-01T00:00:00.000Z',
    '2026-12-10T00:00:00.000Z'
  );

  // Days: Dec 1, Dec 3 (deleted), Dec 5 (edited), Dec 7 => 3 occurrences
  assert.equal(occs.length, 3);
  assert.equal(occs[0].occurrence_date, '2026-12-01');
  assert.equal(occs[1].title, 'Особый синк');
  assert.equal(occs[1].start_at, '2026-12-05T12:00:00.000Z');
  assert.equal(occs[2].occurrence_date, '2026-12-07');
});

test('EventService: enforces write permission and handles single occurrence edits', () => {
  const { db, calendars, events, owner, reader } = setupEnv();
  try {
    const cal = calendars.createCalendar(owner.id, { name: 'Командный', privacyLevel: 'public' });

    assert.throws(
      () =>
        events.createEvent(reader.id, {
          calendarId: cal.id,
          title: 'Попытка без прав',
          startAt: '2026-12-17T10:00:00Z',
          endAt: '2026-12-17T11:00:00Z',
        }),
      ForbiddenError
    );

    const created = events.createEvent(owner.id, {
      calendarId: cal.id,
      title: 'Митинг',
      startAt: '2026-12-17T10:00:00Z',
      endAt: '2026-12-17T11:00:00Z',
      recurrenceRule: { freq: 'weekly', interval: 1, seriesEndDate: '2026-12-31' },
    });

    events.deleteEvent(owner.id, created.id, {
      deleteScope: 'occurrence',
      occurrenceDate: '2026-12-24',
    });

    const list = events.getEventsInRange(reader, {
      calendarIds: [cal.id],
      rangeStart: '2026-12-16T00:00:00Z',
      rangeEnd: '2027-01-01T00:00:00Z',
    });
    assert.deepEqual(
      list.map((e) => e.occurrence_date),
      ['2026-12-17', '2026-12-31']
    );
  } finally {
    db.close();
  }
});
