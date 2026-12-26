import { parseValidDate } from '../utils/dates.js';
import { ValidationError } from '../utils/errors.js';

export const REMINDER_STATUSES = ['pending', 'queued', 'retry_wait', 'sent', 'failed'];

/**
 * Pure finite state machine implementing Lab 3 State Diagram (Задание 3: Уведомление / Напоминание)
 * and Lab 4 Queue Rules (таблица 1).
 */
export class ReminderStateMachine {
  static computeRemindAt(eventStartAt, offsetMinutes) {
    const start = parseValidDate(eventStartAt, 'Начало события');
    const offset = Number(offsetMinutes);
    if (!Number.isFinite(offset) || offset < 1) {
      throw new ValidationError('Напоминание должно быть задано минимум за 1 минуту до начала события');
    }
    return new Date(start.getTime() - offset * 60000);
  }

  static validateReminderTime(remindAt, eventStartAt) {
    const remind = parseValidDate(remindAt, 'Время напоминания');
    const start = parseValidDate(eventStartAt, 'Начало события');
    if (remind.getTime() >= start.getTime()) {
      throw new ValidationError('Время напоминания должно быть раньше начала события');
    }
    return remind;
  }

  /**
   * Transition when a reminder's scheduled timestamp arrives.
   */
  static canEnqueue(status, remindAt, now = new Date()) {
    if (status !== 'pending') return false;
    return new Date(remindAt).getTime() <= now.getTime();
  }

  /**
   * Transition after a delivery attempt fails:
   * - attempts < maxAttempts -> 'retry_wait' ("Ожидание повтора")
   * - attempts >= maxAttempts -> 'failed' ("Невозможно (Ошибка доставки)")
   */
  static resolveDeliveryFailure({ attempts, maxAttempts, retryIntervalSec = 30, now = new Date() }) {
    const nextAttempts = Number(attempts) + 1;
    if (nextAttempts < Number(maxAttempts)) {
      return {
        reminderStatus: 'retry_wait',
        queueStatus: 'retry_wait',
        attempts: nextAttempts,
        nextAttemptAt: new Date(now.getTime() + retryIntervalSec * 1000).toISOString(),
        removeFromQueue: false,
      };
    }
    return {
      reminderStatus: 'failed',
      queueStatus: 'failed',
      attempts: nextAttempts,
      nextAttemptAt: now.toISOString(),
      removeFromQueue: true,
    };
  }

  /**
   * Transition when an event or reminder time is edited (Lab 3 state diagram):
   * if newRemindAt > now, reset counter/queue and return to 'pending' ("Ожидание").
   */
  static recalculateOnEdit(currentStatus, newRemindAt, now = new Date()) {
    const remindTime = new Date(newRemindAt).getTime();
    if (remindTime > now.getTime()) {
      return {
        status: 'pending',
        clearQueue: true,
      };
    }
    return {
      status: currentStatus,
      clearQueue: false,
    };
  }
}
