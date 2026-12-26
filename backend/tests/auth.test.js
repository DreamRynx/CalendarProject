import assert from 'node:assert/strict';
import test from 'node:test';
import { createDatabase } from '../src/db/database.js';
import { AuthService } from '../src/domain/AuthService.js';
import { ConflictError, ForbiddenError, UnauthorizedError, ValidationError } from '../src/utils/errors.js';

function setupAuth() {
  const db = createDatabase(':memory:');
  const auth = new AuthService(db);
  return { db, auth };
}

test('AuthService: registers user with auto-login session and validates duplicates', () => {
  const { db, auth } = setupAuth();
  try {
    const res = auth.register({
      name: 'Иван',
      lastname: 'Петров',
      email: 'Ivan@Example.com',
      password: 'secret123',
    });

    assert.equal(res.user.email, 'ivan@example.com');
    assert.equal(res.user.role, 'user');
    assert.ok(res.token);
    assert.equal(auth.authenticateSession(res.token).id, res.user.id);

    assert.throws(
      () =>
        auth.register({
          name: 'Иван2',
          lastname: 'Петров',
          email: 'ivan@example.com',
          password: 'secret123',
        }),
      ConflictError
    );
  } finally {
    db.close();
  }
});

test('AuthService: validates email/password and rejects invalid login', () => {
  const { db, auth } = setupAuth();
  try {
    assert.throws(
      () => auth.register({ name: 'А', lastname: 'Б', email: 'bad-email', password: 'secret123' }),
      ValidationError
    );
    assert.throws(
      () => auth.register({ name: 'А', lastname: 'Б', email: 'a@b.ru', password: '123' }),
      ValidationError
    );

    auth.register({ name: 'Анна', lastname: 'Иванова', email: 'anna@test.ru', password: 'password1' });

    assert.throws(() => auth.login({ email: 'anna@test.ru', password: 'wrong' }), UnauthorizedError);

    const loginRes = auth.login({ email: 'anna@test.ru', password: 'password1' });
    assert.ok(auth.authenticateSession(loginRes.token));

    auth.logout(loginRes.token);
    assert.equal(auth.authenticateSession(loginRes.token), null);
  } finally {
    db.close();
  }
});

test('AuthService: admin blocking terminates user sessions and blocks self-blocking', () => {
  const { db, auth } = setupAuth();
  try {
    const admin = auth.register({
      name: 'Админ',
      lastname: 'Системы',
      email: 'admin@test.ru',
      password: 'password1',
      role: 'admin',
    });
    const user = auth.register({
      name: 'Пользователь',
      lastname: 'Обычный',
      email: 'user@test.ru',
      password: 'password1',
    });

    assert.throws(() => auth.setUserBlocked(admin.user.id, admin.user.id, true), ValidationError);

    assert.ok(auth.authenticateSession(user.token));
    auth.setUserBlocked(admin.user.id, user.user.id, true);

    assert.equal(auth.authenticateSession(user.token), null);
    assert.throws(() => auth.login({ email: 'user@test.ru', password: 'password1' }), ForbiddenError);
  } finally {
    db.close();
  }
});
