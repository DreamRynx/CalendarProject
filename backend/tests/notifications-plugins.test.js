import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createDatabase } from '../src/db/database.js';
import { AuthService } from '../src/domain/AuthService.js';
import { CalendarAccessService } from '../src/domain/CalendarAccessService.js';
import { EventService } from '../src/domain/EventService.js';
import { NotificationScheduler } from '../src/domain/NotificationScheduler.js';
import { PluginManager } from '../src/domain/PluginManager.js';
import { ReminderStateMachine } from '../src/domain/ReminderStateMachine.js';
import { ForbiddenError, ServiceUnavailableError, ValidationError } from '../src/utils/errors.js';

async function setupNotifications() {
  const db = createDatabase(':memory:');
  const tempPluginsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cal-plugins-'));

  const okPluginCode = `
    export const manifest = {
      id: 'mock-ok',
      name: 'Mock OK',
      channelType: 'Email',
      version: '1.0.0',
      compatibleApiVersion: '1.0',
      defaultConfig: { fail: false }
    };
    export async function send(payload, config) {
      if (config.fail) throw new Error('Simulated plugin crash');
      return { ok: true, preview: 'Sent to ' + payload.recipient };
    }
  `;
  fs.writeFileSync(path.join(tempPluginsDir, 'mock-ok.plugin.mjs'), okPluginCode, 'utf8');

  const auth = new AuthService(db);
  const calendars = new CalendarAccessService(db);
  const events = new EventService(db, calendars);
  const plugins = new PluginManager(db, tempPluginsDir);
  await plugins.discoverAndSync();

  const scheduler = new NotificationScheduler(db, calendars, plugins, {
    maxAttempts: 2,
    retryIntervalSec: 5,
  });

  const owner = auth.register({ name: 'Иван', lastname: 'А', email: 'ivan@t.ru', password: 'password1' }).user;
  const stranger = auth.register({ name: 'Гость', lastname: 'Б', email: 'stranger@t.ru', password: 'password1' }).user;

  return { db, tempPluginsDir, auth, calendars, events, plugins, scheduler, owner, stranger };
}

test('ReminderStateMachine: validates offset and transition logic', () => {
  assert.throws(() => ReminderStateMachine.computeRemindAt('2026-12-20T10:00:00Z', 0), ValidationError);
  assert.throws(
    () => ReminderStateMachine.validateReminderTime('2026-12-20T10:05:00Z', '2026-12-20T10:00:00Z'),
    ValidationError
  );

  const retry = ReminderStateMachine.resolveDeliveryFailure({
    attempts: 0,
    maxAttempts: 2,
    retryIntervalSec: 10,
    now: new Date('2026-12-20T09:00:00.000Z'),
  });
  assert.equal(retry.reminderStatus, 'retry_wait');
  assert.equal(retry.removeFromQueue, false);

  const permanentFail = ReminderStateMachine.resolveDeliveryFailure({
    attempts: 1,
    maxAttempts: 2,
    retryIntervalSec: 10,
    now: new Date('2026-12-20T09:00:10.000Z'),
  });
  assert.equal(permanentFail.reminderStatus, 'failed');
  assert.equal(permanentFail.removeFromQueue, true);
});

test('NotificationScheduler & PluginManager: dynamic install, access checks, retries, and fault isolation', async () => {
  const ctx = await setupNotifications();
  const { db, tempPluginsDir, calendars, events, plugins, scheduler, owner, stranger } = ctx;
  try {
    // Use future timestamps relative to now so reminders start in 'pending' regardless of test date
    const baseMs = Date.now() + 24 * 60 * 60 * 1000;
    const isoAt = (offsetMinutes) => new Date(baseMs + offsetMinutes * 60 * 1000).toISOString();

    const cal = calendars.createCalendar(owner.id, { name: 'Личный', privacyLevel: 'private' });
    const ev = events.createEvent(owner.id, {
      calendarId: cal.id,
      title: 'Важный созвон',
      startAt: isoAt(0),
      endAt: isoAt(60),
    });

    // Business rule #5: no reminder if user lacks access to event
    assert.throws(
      () => scheduler.createReminder(stranger.id, { eventId: ev.id, pluginId: 'mock-ok', offsetMinutes: 15 }),
      ForbiddenError
    );

    // Hot-install a new plugin dynamically without restart
    const installed = await plugins.installPluginFromCode({
      filename: 'hot-tg.plugin.mjs',
      code: `
        export const manifest = {
          id: 'hot-tg',
          name: 'Hot Telegram',
          channelType: 'Telegram',
          version: '1.0.0',
          compatibleApiVersion: '1.0',
          defaultConfig: { token: 'keep-me' }
        };
        export async function send(payload) {
          return { ok: true, preview: 'TG: ' + payload.messageText };
        }
      `,
    });
    assert.equal(installed.id, 'hot-tg');
    assert.equal(installed.status, 'active');

    // Updating plugin preserves existing user config (Lab 2 Table 31)
    const updatedPlugin = await plugins.updatePlugin('hot-tg', {
      code: `
        export const manifest = {
          id: 'hot-tg',
          name: 'Hot Telegram',
          channelType: 'Telegram',
          version: '1.1.0',
          compatibleApiVersion: '1.0',
          defaultConfig: { token: 'default' }
        };
        export async function send(payload) {
          return { ok: true, preview: 'TG v1.1: ' + payload.messageText };
        }
      `,
    });
    assert.equal(updatedPlugin.version, '1.1.0');
    assert.equal(updatedPlugin.config.token, 'keep-me');

    // Rejects incompatible manifest on install
    await assert.rejects(
      () =>
        plugins.installPluginFromCode({
          filename: 'bad.plugin.mjs',
          code: `export const manifest = { id: 'bad', name: 'Bad', channelType: 'X', version: '1.0', compatibleApiVersion: '9.9' }; export async function send() {}`,
        }),
      ValidationError
    );

    // Create reminder for mock-ok and deliver at due time
    const rem1 = scheduler.createReminder(owner.id, {
      eventId: ev.id,
      pluginId: 'hot-tg',
      offsetMinutes: 30,
    });
    assert.equal(rem1.status, 'pending');

    // Rescheduling event updates reminder fire time automatically (Lab 4 rule)
    events.updateEvent(owner.id, ev.id, { startAt: isoAt(120), endAt: isoAt(180) });
    const remAfterEdit = scheduler.getReminderById(rem1.id);
    assert.equal(remAfterEdit.remind_at, isoAt(90));

    // Process due tick
    await scheduler.processTick(new Date(baseMs + 91 * 60 * 1000));
    assert.equal(scheduler.getReminderById(rem1.id).status, 'sent');
    assert.equal(scheduler.listQueue().length, 0);

    // Test fault isolation + retry limit on failing plugin (Business rule #6)
    await plugins.updatePlugin('mock-ok', { config: { fail: true } });
    const remFail = scheduler.createReminder(owner.id, {
      eventId: ev.id,
      pluginId: 'mock-ok',
      offsetMinutes: 10,
    });

    // Attempt 1 -> retry_wait
    await scheduler.processTick(new Date(baseMs + 111 * 60 * 1000));
    assert.equal(scheduler.getReminderById(remFail.id).status, 'retry_wait');
    assert.equal(scheduler.listQueue().length, 1);

    // Attempt 2 (>= maxAttempts=2) -> failed & purged from active queue
    await scheduler.processTick(new Date(baseMs + 111 * 60 * 1000 + 10 * 1000));
    assert.equal(scheduler.getReminderById(remFail.id).status, 'failed');
    assert.equal(scheduler.listQueue().length, 0);

    // Disabled plugin rejects new reminder creation with ServiceUnavailableError (503)
    plugins.setPluginStatus('hot-tg', 'disabled');
    assert.throws(
      () => scheduler.createReminder(owner.id, { eventId: ev.id, pluginId: 'hot-tg', offsetMinutes: 5 }),
      ServiceUnavailableError
    );
  } finally {
    db.close();
    fs.rmSync(tempPluginsDir, { recursive: true, force: true });
  }
});
