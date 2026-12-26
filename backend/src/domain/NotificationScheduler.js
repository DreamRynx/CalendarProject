import { ForbiddenError, NotFoundError, ServiceUnavailableError, ValidationError } from '../utils/errors.js';
import { ReminderStateMachine } from './ReminderStateMachine.js';

/**
 * Domain service for Aggregate: Напоминание & Aggregate: Очередь уведомлений.
 * Handles creating/editing/deleting reminders, moving due reminders into the queue,
 * executing delivery via PluginManager, and running retry/cleanup rules from Lab 4.
 */
export class NotificationScheduler {
  constructor(db, calendarAccessService, pluginManager, { maxAttempts = 3, retryIntervalSec = 10 } = {}) {
    this.db = db;
    this.calendarAccess = calendarAccessService;
    this.pluginManager = pluginManager;
    this.maxAttempts = maxAttempts;
    this.retryIntervalSec = retryIntervalSec;
  }

  resolveRecipientAddress(user, plugin) {
    if (plugin.channel_type.toLowerCase() === 'telegram') {
      return user.telegram_chat_id || `tg:@${user.email.split('@')[0]}`;
    }
    return user.email;
  }

  createReminder(actorId, { eventId, pluginId, offsetMinutes = 15, remindAt = null }) {
    const event = this.db.prepare('SELECT * FROM events WHERE id = ?').get(Number(eventId));
    if (!event) {
      throw new NotFoundError('Событие не найдено');
    }

    const calendar = this.calendarAccess.getCalendarOrThrow(event.calendar_id);
    const access = this.calendarAccess.resolveAccess(calendar, { id: actorId });
    // Business Rule #5: notifications only for users who have access to the event
    if (!access.canRead) {
      throw new ForbiddenError('Нет доступа к этому событию для настройки напоминания');
    }

    const plugin = this.db.prepare('SELECT * FROM plugins WHERE id = ?').get(String(pluginId));
    if (!plugin || plugin.status !== 'active') {
      throw new ServiceUnavailableError('Выбранный канал уведомлений недоступен или отключен');
    }

    let computedRemindAt;
    let computedOffset = Number(offsetMinutes);

    if (remindAt) {
      computedRemindAt = ReminderStateMachine.validateReminderTime(remindAt, event.start_at);
      computedOffset = Math.max(
        1,
        Math.round((new Date(event.start_at).getTime() - computedRemindAt.getTime()) / 60000)
      );
    } else {
      computedRemindAt = ReminderStateMachine.computeRemindAt(event.start_at, computedOffset);
      ReminderStateMachine.validateReminderTime(computedRemindAt, event.start_at);
    }

    const now = new Date();
    const nowIso = now.toISOString();

    const info = this.db
      .prepare(
        `INSERT INTO reminders (event_id, user_id, plugin_id, offset_minutes, remind_at, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)`
      )
      .run(event.id, Number(actorId), plugin.id, computedOffset, computedRemindAt.toISOString(), nowIso, nowIso);

    const reminder = this.getReminderById(info.lastInsertRowid);
    if (ReminderStateMachine.canEnqueue(reminder.status, reminder.remind_at, now)) {
      this.enqueueReminder(reminder, now);
    }
    return this.getReminderById(info.lastInsertRowid);
  }

  updateReminder(actorId, reminderId, { offsetMinutes, pluginId }) {
    const reminder = this.db.prepare('SELECT * FROM reminders WHERE id = ?').get(Number(reminderId));
    if (!reminder) {
      throw new NotFoundError('Напоминание не найдено');
    }
    if (reminder.user_id !== Number(actorId)) {
      throw new ForbiddenError('Вы можете изменять только собственные напоминания');
    }

    const event = this.db.prepare('SELECT * FROM events WHERE id = ?').get(reminder.event_id);
    const nextPluginId = pluginId ? String(pluginId) : reminder.plugin_id;
    const plugin = this.db.prepare('SELECT * FROM plugins WHERE id = ?').get(nextPluginId);
    if (!plugin || plugin.status !== 'active') {
      throw new ServiceUnavailableError('Выбранный канал уведомлений недоступен или отключен');
    }

    const nextOffset = offsetMinutes !== undefined ? Number(offsetMinutes) : reminder.offset_minutes;
    const nextRemindAt = ReminderStateMachine.computeRemindAt(event.start_at, nextOffset);
    const now = new Date();
    const transition = ReminderStateMachine.recalculateOnEdit(reminder.status, nextRemindAt, now);

    this.db
      .prepare(
        `UPDATE reminders
         SET plugin_id = ?, offset_minutes = ?, remind_at = ?, status = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(nextPluginId, nextOffset, nextRemindAt.toISOString(), transition.status, now.toISOString(), reminder.id);

    if (transition.clearQueue) {
      this.db.prepare('DELETE FROM notification_queue WHERE reminder_id = ?').run(reminder.id);
    }

    return this.getReminderById(reminder.id);
  }

  deleteReminder(actorId, reminderId) {
    const reminder = this.db.prepare('SELECT * FROM reminders WHERE id = ?').get(Number(reminderId));
    if (!reminder) {
      throw new NotFoundError('Напоминание не найдено');
    }
    if (reminder.user_id !== Number(actorId)) {
      throw new ForbiddenError('Вы можете удалять только собственные напоминания');
    }
    this.db.prepare('DELETE FROM notification_queue WHERE reminder_id = ?').run(reminder.id);
    this.db.prepare('DELETE FROM reminders WHERE id = ?').run(reminder.id);
    return { deletedId: reminder.id };
  }

  getReminderById(reminderId) {
    const row = this.db
      .prepare(
        `SELECT r.*, e.title AS event_title, e.start_at AS event_start_at,
                c.name AS calendar_name, p.name AS plugin_name, p.channel_type
         FROM reminders r
         JOIN events e ON e.id = r.event_id
         JOIN calendars c ON c.id = e.calendar_id
         LEFT JOIN plugins p ON p.id = r.plugin_id
         WHERE r.id = ?`
      )
      .get(Number(reminderId));
    if (!row) {
      throw new NotFoundError('Напоминание не найдено');
    }
    return row;
  }

  listUserReminders(userId) {
    return this.db
      .prepare(
        `SELECT r.*, e.title AS event_title, e.start_at AS event_start_at,
                c.name AS calendar_name, c.color AS calendar_color,
                p.name AS plugin_name, p.channel_type, p.status AS plugin_status
         FROM reminders r
         JOIN events e ON e.id = r.event_id
         JOIN calendars c ON c.id = e.calendar_id
         LEFT JOIN plugins p ON p.id = r.plugin_id
         WHERE r.user_id = ?
         ORDER BY r.remind_at ASC`
      )
      .all(Number(userId));
  }

  enqueueReminder(reminder, now = new Date()) {
    const existing = this.db
      .prepare('SELECT id FROM notification_queue WHERE reminder_id = ?')
      .get(reminder.id);
    if (existing) return existing.id;

    const user = this.db.prepare('SELECT * FROM users WHERE id = ?').get(reminder.user_id);
    const event = this.db.prepare('SELECT * FROM events WHERE id = ?').get(reminder.event_id);
    const plugin = this.db.prepare('SELECT * FROM plugins WHERE id = ?').get(reminder.plugin_id);
    if (!user || !event) return null;

    const recipient = plugin ? this.resolveRecipientAddress(user, plugin) : user.email;
    const startFormatted = new Date(event.start_at).toLocaleString('ru-RU', { timeZone: 'UTC' });
    const messageText = `Напоминание: «${event.title}» начнётся ${startFormatted} (UTC)`;
    const nowIso = now.toISOString();

    const info = this.db
      .prepare(
        `INSERT INTO notification_queue
         (reminder_id, user_id, plugin_id, recipient, message_text, attempts, max_attempts, retry_interval_sec, next_attempt_at, status, queued_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, 'waiting', ?, ?)`
      )
      .run(
        reminder.id,
        user.id,
        reminder.plugin_id,
        recipient,
        messageText,
        this.maxAttempts,
        this.retryIntervalSec,
        nowIso,
        nowIso,
        nowIso
      );

    this.db
      .prepare("UPDATE reminders SET status = 'queued', updated_at = ? WHERE id = ?")
      .run(nowIso, reminder.id);

    return Number(info.lastInsertRowid);
  }

  /**
   * Moves all due pending reminders into the delivery queue and dispatches queued jobs.
   */
  async processTick(now = new Date()) {
    const nowIso = now.toISOString();
    const dueReminders = this.db
      .prepare("SELECT * FROM reminders WHERE status = 'pending' AND remind_at <= ?")
      .all(nowIso);

    for (const rem of dueReminders) {
      this.enqueueReminder(rem, now);
    }

    const jobs = this.db
      .prepare(
        `SELECT nq.*, e.title AS event_title, e.start_at AS event_start_at,
                u.name AS user_name, u.lastname AS user_lastname
         FROM notification_queue nq
         JOIN reminders r ON r.id = nq.reminder_id
         JOIN events e ON e.id = r.event_id
         JOIN users u ON u.id = nq.user_id
         WHERE nq.status IN ('waiting', 'retry_wait') AND nq.next_attempt_at <= ?
         ORDER BY nq.next_attempt_at ASC`
      )
      .all(nowIso);

    const processed = [];
    for (const job of jobs) {
      const result = await this.deliverJob(job, now);
      processed.push(result);
    }
    return { enqueued: dueReminders.length, processed };
  }

  /**
   * Immediately queues and attempts delivery for a specific reminder (used for manual test/demo trigger).
   */
  async triggerReminderNow(actorId, reminderId, now = new Date()) {
    const reminder = this.db.prepare('SELECT * FROM reminders WHERE id = ?').get(Number(reminderId));
    if (!reminder) {
      throw new NotFoundError('Напоминание не найдено');
    }
    if (reminder.user_id !== Number(actorId)) {
      throw new ForbiddenError('Нет доступа к напоминанию');
    }
    this.db.prepare('DELETE FROM notification_queue WHERE reminder_id = ?').run(reminder.id);
    this.db
      .prepare("UPDATE reminders SET status = 'pending', updated_at = ? WHERE id = ?")
      .run(now.toISOString(), reminder.id);

    this.enqueueReminder(reminder, now);
    const job = this.db
      .prepare(
        `SELECT nq.*, e.title AS event_title, e.start_at AS event_start_at,
                u.name AS user_name, u.lastname AS user_lastname
         FROM notification_queue nq
         JOIN reminders r ON r.id = nq.reminder_id
         JOIN events e ON e.id = r.event_id
         JOIN users u ON u.id = nq.user_id
         WHERE nq.reminder_id = ?`
      )
      .get(reminder.id);

    return this.deliverJob(job, now);
  }

  async deliverJob(job, now = new Date()) {
    const attemptNumber = job.attempts + 1;
    const delivery = await this.pluginManager.dispatch(job.plugin_id, {
      queueId: job.id,
      reminderId: job.reminder_id,
      userId: job.user_id,
      userName: `${job.user_name} ${job.user_lastname}`,
      recipient: job.recipient,
      eventTitle: job.event_title,
      eventStartAt: job.event_start_at,
      messageText: job.message_text,
      attemptNumber,
    });

    const nowIso = now.toISOString();

    if (delivery.ok) {
      this.db
        .prepare(
          `INSERT INTO notification_logs
           (queue_id, reminder_id, user_id, plugin_id, recipient, message_text, attempt_number, status, error_message, payload_preview, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'sent', NULL, ?, ?)`
        )
        .run(
          job.id,
          job.reminder_id,
          job.user_id,
          job.plugin_id,
          job.recipient,
          job.message_text,
          attemptNumber,
          delivery.preview,
          nowIso
        );

      this.db
        .prepare("UPDATE reminders SET status = 'sent', updated_at = ? WHERE id = ?")
        .run(nowIso, job.reminder_id);
      // Lab 4 Rule: "Всегда (после отправки) -> Удалить из очереди"
      this.db.prepare('DELETE FROM notification_queue WHERE id = ?').run(job.id);
      return { queueId: job.id, reminderId: job.reminder_id, status: 'sent', preview: delivery.preview };
    }

    const failure = ReminderStateMachine.resolveDeliveryFailure({
      attempts: job.attempts,
      maxAttempts: job.max_attempts,
      retryIntervalSec: job.retry_interval_sec,
      now,
    });

    this.db
      .prepare(
        `INSERT INTO notification_logs
         (queue_id, reminder_id, user_id, plugin_id, recipient, message_text, attempt_number, status, error_message, payload_preview, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`
      )
      .run(
        job.id,
        job.reminder_id,
        job.user_id,
        job.plugin_id,
        job.recipient,
        job.message_text,
        attemptNumber,
        failure.removeFromQueue ? 'failed_permanent' : 'error',
        delivery.error,
        nowIso
      );

    this.db
      .prepare('UPDATE reminders SET status = ?, updated_at = ? WHERE id = ?')
      .run(failure.reminderStatus, nowIso, job.reminder_id);

    if (failure.removeFromQueue) {
      // Lab 4 Rule: "Если попыток >= макс -> Удалить из очереди"
      this.db.prepare('DELETE FROM notification_queue WHERE id = ?').run(job.id);
    } else {
      this.db
        .prepare(
          `UPDATE notification_queue
           SET attempts = ?, status = ?, next_attempt_at = ?, last_error = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(failure.attempts, failure.queueStatus, failure.nextAttemptAt, delivery.error, nowIso, job.id);
    }

    return {
      queueId: job.id,
      reminderId: job.reminder_id,
      status: failure.reminderStatus,
      error: delivery.error,
    };
  }

  listQueue() {
    return this.db
      .prepare(
        `SELECT nq.*, u.email AS user_email, p.name AS plugin_name
         FROM notification_queue nq
         JOIN users u ON u.id = nq.user_id
         LEFT JOIN plugins p ON p.id = nq.plugin_id
         ORDER BY nq.queued_at DESC`
      )
      .all();
  }

  listLogs(limit = 100) {
    return this.db
      .prepare(
        `SELECT nl.*, u.name AS user_name, u.lastname AS user_lastname, p.name AS plugin_name
         FROM notification_logs nl
         LEFT JOIN users u ON u.id = nl.user_id
         LEFT JOIN plugins p ON p.id = nl.plugin_id
         ORDER BY nl.created_at DESC, nl.id DESC
         LIMIT ?`
      )
      .all(Number(limit));
  }

  listUserLogs(userId, limit = 50) {
    return this.db
      .prepare(
        `SELECT nl.*, p.name AS plugin_name, p.channel_type
         FROM notification_logs nl
         LEFT JOIN plugins p ON p.id = nl.plugin_id
         WHERE nl.user_id = ?
         ORDER BY nl.created_at DESC, nl.id DESC
         LIMIT ?`
      )
      .all(Number(userId), Number(limit));
  }
}
