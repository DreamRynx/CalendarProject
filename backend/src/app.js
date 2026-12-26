import cors from 'cors';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDatabase } from './db/database.js';
import { seedDemoData } from './db/seed.js';
import { AuthService } from './domain/AuthService.js';
import { AvailabilityLocator } from './domain/AvailabilityLocator.js';
import { CalendarAccessService } from './domain/CalendarAccessService.js';
import { EventService } from './domain/EventService.js';
import { GroupManager } from './domain/GroupManager.js';
import { NotificationScheduler } from './domain/NotificationScheduler.js';
import { PluginManager } from './domain/PluginManager.js';
import { createAdminRouter } from './routes/admin.routes.js';
import { createAuthRouter } from './routes/auth.routes.js';
import { createAvailabilityRouter } from './routes/availability.routes.js';
import { createCalendarsRouter } from './routes/calendars.routes.js';
import { createEventsRouter } from './routes/events.routes.js';
import { createGroupsRouter } from './routes/groups.routes.js';
import { createAuthMiddleware, errorHandler } from './routes/middleware.js';
import { createRemindersRouter } from './routes/reminders.routes.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DB_PATH = path.resolve(__dirname, '../../data/calendar.sqlite');
const DEFAULT_PLUGINS_DIR = path.resolve(__dirname, '../plugins');
const FRONTEND_DIST_DIR = path.resolve(__dirname, '../../frontend/dist');

/**
 * Application factory assembling the SQLite store, the 4 bounded domain components from Lab 4,
 * dynamic plugin loader, background notification scheduler, and REST API routers.
 */
export async function createApp({
  dbPath = DEFAULT_DB_PATH,
  pluginsDir = DEFAULT_PLUGINS_DIR,
  seed = true,
  enableBackgroundTicker = true,
  tickIntervalMs = 10000,
  schedulerOptions = { maxAttempts: 3, retryIntervalSec: 15 },
} = {}) {
  const db = createDatabase(dbPath);

  const auth = new AuthService(db);
  const groups = new GroupManager(db);
  const calendars = new CalendarAccessService(db);
  const events = new EventService(db, calendars);
  const availability = new AvailabilityLocator(db);
  const plugins = new PluginManager(db, pluginsDir);
  await plugins.discoverAndSync();

  const scheduler = new NotificationScheduler(db, calendars, plugins, schedulerOptions);

  if (seed) {
    seedDemoData(db, { auth, groups, calendars, events, scheduler });
  }

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));
  app.use(createAuthMiddleware(auth));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, time: new Date().toISOString() });
  });

  app.use('/api', createAuthRouter({ auth }));
  app.use('/api', createGroupsRouter({ groups }));
  app.use('/api', createCalendarsRouter({ calendars, events }));
  app.use('/api', createEventsRouter({ events }));
  app.use('/api', createAvailabilityRouter({ availability }));
  app.use('/api', createRemindersRouter({ scheduler, plugins }));
  app.use('/api', createAdminRouter({ auth, plugins, scheduler }));

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API маршрут не найден', code: 'NOT_FOUND' });
  });

  app.use(errorHandler);

  // Serve built SPA in production/single-server mode if frontend/dist exists
  if (fs.existsSync(FRONTEND_DIST_DIR)) {
    app.use(express.static(FRONTEND_DIST_DIR));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(FRONTEND_DIST_DIR, 'index.html'));
    });
  }

  let tickerHandle = null;
  if (enableBackgroundTicker) {
    tickerHandle = setInterval(() => {
      scheduler.processTick(new Date()).catch((err) => {
        console.error('[Scheduler Tick Error]', err);
      });
    }, tickIntervalMs);
    if (typeof tickerHandle.unref === 'function') {
      tickerHandle.unref();
    }
  }

  function close() {
    if (tickerHandle) clearInterval(tickerHandle);
    db.close();
  }

  return {
    app,
    db,
    services: { auth, groups, calendars, events, availability, plugins, scheduler },
    close,
  };
}
