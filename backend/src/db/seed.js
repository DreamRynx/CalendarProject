/**
 * Seeds realistic initial domain data when the SQLite database is brand new,
 * covering all stakeholder scenarios from Lab 1 (individual, family, friends, colleagues, admin).
 */
export function seedDemoData(db, services) {
  const userCount = db.prepare('SELECT COUNT(*) AS cnt FROM users').get().cnt;
  if (userCount > 0) return false;

  const { auth, groups, calendars, events, scheduler } = services;

  const adminReg = auth.register({
    name: 'Дмитрий',
    lastname: 'Админов',
    email: 'admin@calendar.local',
    password: 'admin123',
    birthday: '1995-04-12',
    role: 'admin',
  });

  const ivanReg = auth.register({
    name: 'Иван',
    lastname: 'Петров',
    email: 'ivan@calendar.local',
    password: 'user1234',
    birthday: '2002-09-18',
  });

  const annaReg = auth.register({
    name: 'Анна',
    lastname: 'Смирнова',
    email: 'anna@calendar.local',
    password: 'user1234',
    birthday: '2003-02-25',
  });

  const alexReg = auth.register({
    name: 'Алексей',
    lastname: 'Соколов',
    email: 'alex@calendar.local',
    password: 'user1234',
    birthday: '2001-11-05',
  });

  // Clear initial registration sessions from seed to keep sessions table clean
  db.prepare('DELETE FROM sessions').run();

  const adminId = adminReg.user.id;
  const ivanId = ivanReg.user.id;
  const annaId = annaReg.user.id;
  const alexId = alexReg.user.id;

  // Groups
  const familyGroup = groups.createGroup(ivanId, {
    name: 'Семья',
    description: 'Общее семейное планирование быта, поездок и визитов',
    memberIds: [annaId],
  });

  const workGroup = groups.createGroup(ivanId, {
    name: 'Команда проекта',
    description: 'Согласование созвонов, защит и рабочих дедлайнов',
    memberIds: [annaId, alexId],
  });

  // Calendars for Ivan
  const ivanPersonal = calendars.createCalendar(ivanId, {
    name: 'Личные дела',
    description: 'Запись к врачу, личные задачи и отдых',
    color: '#6366f1',
    privacyLevel: 'private',
    includeInAvailability: true,
  });

  const ivanWork = calendars.createCalendar(ivanId, {
    name: 'Работа и учёба',
    description: 'Лекции, митапы и созвоны команды',
    color: '#2563eb',
    privacyLevel: 'private',
    includeInAvailability: true,
  });
  calendars.grantPermission(ivanId, ivanWork.id, {
    groupId: workGroup.id,
    canRead: true,
    canEdit: false,
    canViewBusy: true,
  });

  const ivanFamily = calendars.createCalendar(ivanId, {
    name: 'Семейный календарь',
    description: 'Покупки, семейные выходные и общие дела',
    color: '#10b981',
    privacyLevel: 'private',
    includeInAvailability: true,
  });
  calendars.grantPermission(ivanId, ivanFamily.id, {
    groupId: familyGroup.id,
    canRead: true,
    canEdit: true,
    canViewBusy: true,
  });

  const ivanPublic = calendars.createCalendar(ivanId, {
    name: 'Беговой клуб и встречи друзей',
    description: 'Открытые пробежки по набережной и настольные игры по выходным',
    color: '#f59e0b',
    privacyLevel: 'public',
    includeInAvailability: false,
  });

  // Calendars for Anna and Alex
  const annaPrivate = calendars.createCalendar(annaId, {
    name: 'Приватное расписание Анны',
    description: 'Занятость для локатора без раскрытия деталей',
    color: '#ec4899',
    privacyLevel: 'private',
    includeInAvailability: true,
  });

  const annaPublic = calendars.createCalendar(annaId, {
    name: 'IT-мероприятия КГУ',
    description: 'Открытые лекции, хакатоны и студенческие защиты',
    color: '#8b5cf6',
    privacyLevel: 'public',
    includeInAvailability: false,
  });

  const alexLink = calendars.createCalendar(alexId, {
    name: 'График дежурств Алексея',
    description: 'Доступен по уникальной ссылке',
    color: '#06b6d4',
    privacyLevel: 'link',
    includeInAvailability: true,
  });

  // Subscriptions
  calendars.subscribe(annaId, ivanPublic.id);
  calendars.subscribe(ivanId, annaPublic.id);

  // Helper to build ISO timestamps relative to today's UTC date
  const todayUtc = new Date();
  const baseDate = (dayOffset, hour, minute = 0) => {
    const d = new Date(
      Date.UTC(
        todayUtc.getUTCFullYear(),
        todayUtc.getUTCMonth(),
        todayUtc.getUTCDate() + dayOffset,
        hour,
        minute,
        0,
        0
      )
    );
    return d.toISOString();
  };

  // Events for Ivan
  const standup = events.createEvent(ivanId, {
    calendarId: ivanWork.id,
    title: 'Ежедневный синк команды',
    description: 'Краткий статус по задачам спринта',
    startAt: baseDate(-1, 10, 0),
    endAt: baseDate(-1, 10, 45),
    recurrenceRule: {
      freq: 'daily',
      interval: 1,
      seriesEndDate: baseDate(14, 23, 59).slice(0, 10),
    },
  });

  const doctor = events.createEvent(ivanId, {
    calendarId: ivanPersonal.id,
    title: 'Стоматолог (приватная запись)',
    description: 'Плановый осмотр в клинике',
    startAt: baseDate(0, 13, 0),
    endAt: baseDate(0, 14, 30),
  });

  const defense = events.createEvent(ivanId, {
    calendarId: ivanWork.id,
    title: 'Защита лабораторной работы №7',
    description: 'Демонстрация прототипа сервиса календарей и юнит-тестов',
    startAt: baseDate(1, 11, 0),
    endAt: baseDate(1, 12, 30),
  });

  events.createEvent(ivanId, {
    calendarId: ivanFamily.id,
    title: 'Закупка продуктов на неделю',
    description: 'Совместная поездка в гипермаркет',
    startAt: baseDate(0, 18, 0),
    endAt: baseDate(0, 19, 30),
  });

  events.createEvent(ivanId, {
    calendarId: ivanPublic.id,
    title: 'Вечерняя пробежка у Волги',
    description: 'Сбор у главного входа в парк, дистанция 5 км',
    startAt: baseDate(2, 17, 30),
    endAt: baseDate(2, 19, 0),
  });

  // Events for Anna & Alex (for Availability Locator demonstration!)
  events.createEvent(annaId, {
    calendarId: annaPrivate.id,
    title: 'Личная встреча с научным руководителем',
    description: 'Обсуждение диплома (скрыто в локаторе доступности)',
    startAt: baseDate(0, 15, 0),
    endAt: baseDate(0, 17, 0),
  });

  events.createEvent(annaId, {
    calendarId: annaPublic.id,
    title: 'Открытый семинар по архитектуре ПО',
    description: 'Аудитория Б-204',
    startAt: baseDate(3, 14, 0),
    endAt: baseDate(3, 16, 0),
  });

  events.createEvent(alexId, {
    calendarId: alexLink.id,
    title: 'Дежурство по техподдержке',
    description: 'Обработка тикетов первой линии',
    startAt: baseDate(0, 11, 0),
    endAt: baseDate(0, 13, 30),
  });

  // Reminders (only for active discovered plugins so custom plugin dirs work cleanly)
  const activePlugins = new Set(
    db
      .prepare("SELECT id FROM plugins WHERE status = 'active'")
      .all()
      .map((r) => r.id)
  );

  if (activePlugins.has('email')) {
    scheduler.createReminder(ivanId, {
      eventId: defense.id,
      pluginId: 'email',
      offsetMinutes: 30,
    });
  }
  if (activePlugins.has('telegram')) {
    scheduler.createReminder(ivanId, {
      eventId: defense.id,
      pluginId: 'telegram',
      offsetMinutes: 15,
    });
  }
  if (activePlugins.has('in-app')) {
    scheduler.createReminder(ivanId, {
      eventId: standup.id,
      pluginId: 'in-app',
      offsetMinutes: 10,
    });
  }

  // Sample historical delivery logs for Admin monitor view
  const nowIso = new Date().toISOString();
  db.prepare(
    `INSERT INTO notification_logs
     (queue_id, reminder_id, user_id, plugin_id, recipient, message_text, attempt_number, status, error_message, payload_preview, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    null,
    null,
    ivanId,
    'email',
    'ivan@calendar.local',
    `Напоминание: «${doctor.title}»`,
    1,
    'sent',
    null,
    'Email от Сервис Календарей <noreply@calendar.local> -> ivan@calendar.local',
    nowIso
  );

  db.prepare(
    `INSERT INTO notification_logs
     (queue_id, reminder_id, user_id, plugin_id, recipient, message_text, attempt_number, status, error_message, payload_preview, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    null,
    null,
    annaId,
    'telegram',
    'tg:@anna',
    'Напоминание: «Открытый семинар по архитектуре ПО»',
    1,
    'error',
    'Telegram API 502: Превышен таймаут соединения с сервером TG (изолировано без сбоя ядра)',
    null,
    nowIso
  );

  // Touch adminId so lint/usage is clean
  void adminId;
  return true;
}
