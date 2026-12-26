import assert from 'node:assert/strict';
import test from 'node:test';
import { createDatabase } from '../src/db/database.js';
import { AuthService } from '../src/domain/AuthService.js';
import { CalendarAccessService } from '../src/domain/CalendarAccessService.js';
import { GroupManager } from '../src/domain/GroupManager.js';
import { ConflictError, ForbiddenError, ValidationError } from '../src/utils/errors.js';

function setupGroups() {
  const db = createDatabase(':memory:');
  const auth = new AuthService(db);
  const groups = new GroupManager(db);
  const calendars = new CalendarAccessService(db);
  const u1 = auth.register({ name: 'Иван', lastname: 'А', email: 'u1@test.ru', password: 'password1' }).user;
  const u2 = auth.register({ name: 'Анна', lastname: 'Б', email: 'u2@test.ru', password: 'password1' }).user;
  const u3 = auth.register({ name: 'Олег', lastname: 'В', email: 'u3@test.ru', password: 'password1' }).user;
  return { db, groups, calendars, u1, u2, u3 };
}

test('GroupManager: enforces ownership, uniqueness, and member invariants', () => {
  const { db, groups, u1, u2, u3 } = setupGroups();
  try {
    const grp = groups.createGroup(u1.id, {
      name: 'Семья',
      description: 'Семейные планы',
      memberIds: [u2.id],
    });
    assert.equal(grp.members.length, 2);
    assert.equal(grp.is_owner, true);

    assert.throws(() => groups.createGroup(u1.id, { name: 'семья' }), ConflictError);
    assert.throws(() => groups.addMember(u1.id, grp.id, { email: u2.email }), ConflictError);
    assert.throws(() => groups.addMember(u2.id, grp.id, { email: u3.email }), ForbiddenError);
    assert.throws(() => groups.removeMember(u1.id, grp.id, u1.id), ValidationError);

    const updated = groups.addMember(u1.id, grp.id, { email: u3.email });
    assert.equal(updated.members.length, 3);

    const afterRemove = groups.removeMember(u1.id, grp.id, u3.id);
    assert.equal(afterRemove.members.length, 2);
  } finally {
    db.close();
  }
});

test('GroupManager: deleting group cascades revocation of calendar permissions (Lab 4 rule)', () => {
  const { db, groups, calendars, u1, u2 } = setupGroups();
  try {
    const grp = groups.createGroup(u1.id, { name: 'Коллеги', memberIds: [u2.id] });
    const cal = calendars.createCalendar(u1.id, { name: 'Рабочий', privacyLevel: 'private' });
    calendars.grantPermission(u1.id, cal.id, { groupId: grp.id, canRead: true, canEdit: true });

    const rawCal = calendars.getCalendarOrThrow(cal.id);
    assert.equal(calendars.resolveAccess(rawCal, u2).canEdit, true);

    groups.deleteGroup(u1.id, grp.id);
    assert.equal(calendars.resolveAccess(rawCal, u2).canRead, false);
    assert.equal(calendars.resolveAccess(rawCal, u2).canEdit, false);
  } finally {
    db.close();
  }
});
