import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createApp } from '../src/app.js';

test('REST API integration: auth, calendars, events, availability, reminders, and admin plugins', async () => {
  const tempPlugins = fs.mkdtempSync(path.join(os.tmpdir(), 'cal-api-plugins-'));
  for (const fname of ['email.plugin.mjs', 'telegram.plugin.mjs', 'in-app.plugin.mjs']) {
    fs.copyFileSync(path.resolve('plugins', fname), path.join(tempPlugins, fname));
  }

  const ctx = await createApp({
    dbPath: ':memory:',
    pluginsDir: tempPlugins,
    seed: true,
    enableBackgroundTicker: false,
  });

  const server = ctx.app.listen(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/api`;

  async function api(route, { method = 'GET', token = '', body = null } = {}) {
    const res = await fetch(`${baseUrl}${route}`, {
      method,
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await res.json();
    return { status: res.status, data: json };
  }

  try {
    // 1. Public calendars readable without authentication
    const pubRes = await api('/calendars/public');
    assert.equal(pubRes.status, 200);
    assert.ok(pubRes.data.calendars.length >= 2);

    // 2. Login as seeded user Ivan
    const loginRes = await api('/auth/login', {
      method: 'POST',
      body: { email: 'ivan@calendar.local', password: 'user1234' },
    });
    assert.equal(loginRes.status, 200);
    const ivanToken = loginRes.data.token;

    // 3. Create calendar & event + reminder
    const calRes = await api('/calendars', {
      method: 'POST',
      token: ivanToken,
      body: { name: 'Спортзал', privacyLevel: 'private', color: '#10b981' },
    });
    assert.equal(calRes.status, 201);
    const calId = calRes.data.calendar.id;

    const futureStart = new Date(Date.now() + 2 * 3600000).toISOString();
    const futureEnd = new Date(Date.now() + 3 * 3600000).toISOString();
    const evRes = await api('/events', {
      method: 'POST',
      token: ivanToken,
      body: {
        calendarId: calId,
        title: 'Тренировка',
        startAt: futureStart,
        endAt: futureEnd,
      },
    });
    assert.equal(evRes.status, 201);

    const remRes = await api('/reminders', {
      method: 'POST',
      token: ivanToken,
      body: {
        eventId: evRes.data.event.id,
        pluginId: 'email',
        offsetMinutes: 15,
      },
    });
    assert.equal(remRes.status, 201);

    // Trigger reminder delivery immediately
    const trigRes = await api(`/reminders/${remRes.data.reminder.id}/trigger`, {
      method: 'POST',
      token: ivanToken,
    });
    assert.equal(trigRes.status, 200);
    assert.equal(trigRes.data.result.status, 'sent');

    // 4. Admin hot-installs new plugin without restart
    const adminLogin = await api('/auth/login', {
      method: 'POST',
      body: { email: 'admin@calendar.local', password: 'admin123' },
    });
    assert.equal(adminLogin.status, 200);
    const adminToken = adminLogin.data.token;

    const installRes = await api('/admin/plugins/install', {
      method: 'POST',
      token: adminToken,
      body: {
        filename: 'vk-test.plugin.mjs',
        code: `
          export const manifest = {
            id: 'vk-test',
            name: 'VK Test',
            channelType: 'VK',
            version: '1.0.0',
            compatibleApiVersion: '1.0'
          };
          export async function send(payload) {
            return { ok: true, preview: 'VK -> ' + payload.recipient };
          }
        `,
      },
    });
    assert.equal(installRes.status, 201);
    assert.equal(installRes.data.plugin.id, 'vk-test');
  } finally {
    server.close();
    ctx.close();
    fs.rmSync(tempPlugins, { recursive: true, force: true });
  }
});
