import { useEffect, useState } from 'react';
import { Bell, Plus, Repeat, Send, Trash2, X } from 'lucide-react';
import { apiRequest } from '../api/client';
import { formatUtcDateTime, fromDateTimeInputUtc, toDateTimeInputUtc } from '../utils/dateFormat';

const STATUS_BADGES = {
  pending: { label: 'Ожидание', cls: 'bg-amber-100 text-amber-800' },
  queued: { label: 'В очереди', cls: 'bg-blue-100 text-blue-800' },
  retry_wait: { label: 'Ожидание повтора', cls: 'bg-orange-100 text-orange-800' },
  sent: { label: 'Отправлено', cls: 'bg-emerald-100 text-emerald-800' },
  failed: { label: 'Ошибка доставки', cls: 'bg-red-100 text-red-800' },
};

export default function EventModal({
  event = null,
  calendars = [],
  defaultStart = '',
  defaultEnd = '',
  defaultCalendarId = null,
  onClose,
  onSaved,
}) {
  const isEditing = Boolean(event?.id);
  const editableCalendars = calendars.filter((c) => c.access?.canEdit);
  const canEdit = isEditing ? Boolean(event.can_edit ?? event.access?.canEdit) : editableCalendars.length > 0;

  const [form, setForm] = useState({
    calendarId: event?.calendar_id || defaultCalendarId || editableCalendars[0]?.id || '',
    title: event?.title || '',
    description: event?.description || '',
    startAt: toDateTimeInputUtc(event?.start_at || defaultStart),
    endAt: toDateTimeInputUtc(event?.end_at || defaultEnd),
    freq: event?.recurrence_rule?.freq || 'none',
    interval: event?.recurrence_rule?.interval_value || 1,
    seriesEndDate: event?.recurrence_rule?.series_end_date
      ? event.recurrence_rule.series_end_date.slice(0, 10)
      : '',
  });
  const [editScope, setEditScope] = useState('series');
  const [plugins, setPlugins] = useState([]);
  const [reminders, setReminders] = useState([]);
  const [draftReminders, setDraftReminders] = useState([]);
  const [newOffset, setNewOffset] = useState(15);
  const [newPluginId, setNewPluginId] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    apiRequest('/reminders/plugins')
      .then((d) => {
        setPlugins(d.plugins || []);
        if (d.plugins?.length > 0) setNewPluginId(d.plugins[0].id);
      })
      .catch(() => {});

    if (event?.id) {
      apiRequest(`/events/${event.id}`)
        .then((d) => setReminders(d.event.reminders || []))
        .catch(() => {});
    }
  }, [event?.id]);

  async function handleSave(e) {
    e.preventDefault();
    setError('');
    setNotice('');
    setLoading(true);

    try {
      const recurrenceRule =
        form.freq !== 'none'
          ? {
              freq: form.freq,
              interval: Number(form.interval) || 1,
              seriesEndDate: form.seriesEndDate || null,
            }
          : null;

      const payload = {
        calendarId: Number(form.calendarId),
        title: form.title,
        description: form.description,
        startAt: fromDateTimeInputUtc(form.startAt),
        endAt: fromDateTimeInputUtc(form.endAt),
        recurrenceRule,
      };

      if (isEditing) {
        if (event.is_recurring) {
          payload.editScope = editScope;
          payload.occurrenceDate = event.occurrence_date;
        }
        await apiRequest(`/events/${event.id}`, { method: 'PATCH', body: payload });
      } else {
        const res = await apiRequest('/events', { method: 'POST', body: payload });
        const createdId = res.event.id;
        for (const draft of draftReminders) {
          await apiRequest('/reminders', {
            method: 'POST',
            body: {
              eventId: createdId,
              pluginId: draft.pluginId,
              offsetMinutes: draft.offsetMinutes,
            },
          });
        }
      }
      onSaved();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleDelete(scope = 'series') {
    if (!window.confirm(scope === 'occurrence' ? 'Удалить только это повторение?' : 'Удалить событие и его напоминания?')) {
      return;
    }
    setError('');
    setLoading(true);
    try {
      const query =
        scope === 'occurrence' && event.occurrence_date
          ? `?deleteScope=occurrence&occurrenceDate=${encodeURIComponent(event.occurrence_date)}`
          : '';
      await apiRequest(`/events/${event.id}${query}`, { method: 'DELETE' });
      onSaved();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleAddReminder() {
    setError('');
    setNotice('');
    if (!newPluginId) {
      setError('Нет активного плагина уведомлений');
      return;
    }
    if (!isEditing) {
      const pluginObj = plugins.find((p) => p.id === newPluginId);
      setDraftReminders([
        ...draftReminders,
        {
          tempId: Date.now(),
          offsetMinutes: Number(newOffset) || 15,
          pluginId: newPluginId,
          pluginName: pluginObj?.name || newPluginId,
        },
      ]);
      return;
    }

    try {
      const res = await apiRequest('/reminders', {
        method: 'POST',
        body: {
          eventId: event.id,
          pluginId: newPluginId,
          offsetMinutes: Number(newOffset) || 15,
        },
      });
      setReminders([...reminders, res.reminder]);
      setNotice('Напоминание добавлено и передано планировщику');
      onSaved();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDeleteReminder(id) {
    try {
      await apiRequest(`/reminders/${id}`, { method: 'DELETE' });
      setReminders(reminders.filter((r) => r.id !== id));
      onSaved();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleTriggerNow(id) {
    setError('');
    setNotice('');
    try {
      const data = await apiRequest(`/reminders/${id}/trigger`, { method: 'POST' });
      setReminders(reminders.map((r) => (r.id === id ? data.reminder : r)));
      setNotice(
        data.result.status === 'sent'
          ? `Уведомление отправлено: ${data.result.preview}`
          : `Ошибка плагина: ${data.result.error}`
      );
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs overflow-y-auto">
      <div className="w-full max-w-xl rounded-2xl bg-white p-6 shadow-2xl border border-slate-200 my-8">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              {!canEdit ? 'Просмотр события (только чтение)' : isEditing ? 'Редактирование события' : 'Новое событие'}
            </h2>
            {event?.calendar_name && (
              <p className="text-xs text-slate-500">Календарь: {event.calendar_name}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {error && (
          <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
            {error}
          </div>
        )}
        {notice && (
          <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800">
            {notice}
          </div>
        )}

        <form onSubmit={handleSave} className="space-y-3.5">
          {!isEditing && (
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Календарь *</label>
              <select
                required
                value={form.calendarId}
                onChange={(e) => setForm({ ...form, calendarId: e.target.value })}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {editableCalendars.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Название события *</label>
            <input
              type="text"
              required
              disabled={!canEdit}
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="Например: Встреча с командой"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Начало (UTC) *</label>
              <input
                type="datetime-local"
                required
                disabled={!canEdit}
                value={form.startAt}
                onChange={(e) => setForm({ ...form, startAt: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Окончание (UTC) *</label>
              <input
                type="datetime-local"
                required
                disabled={!canEdit}
                value={form.endAt}
                onChange={(e) => setForm({ ...form, endAt: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Описание</label>
            <textarea
              rows={2}
              disabled={!canEdit}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Заметки, повестка или место проведения"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
            />
          </div>

          {canEdit && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <Repeat className="h-3.5 w-3.5 text-indigo-600" /> Повторение события
              </div>
              <div className="grid grid-cols-3 gap-2">
                <select
                  value={form.freq}
                  onChange={(e) => setForm({ ...form, freq: e.target.value })}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="none">Без повтора</option>
                  <option value="daily">Ежедневно</option>
                  <option value="weekly">Еженедельно</option>
                  <option value="monthly">Ежемесячно</option>
                  <option value="yearly">Ежегодно</option>
                </select>
                {form.freq !== 'none' && (
                  <>
                    <input
                      type="number"
                      min={1}
                      value={form.interval}
                      onChange={(e) => setForm({ ...form, interval: e.target.value })}
                      title="Интервал"
                      placeholder="Интервал"
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                    <input
                      type="date"
                      value={form.seriesEndDate}
                      onChange={(e) => setForm({ ...form, seriesEndDate: e.target.value })}
                      title="Дата окончания серии"
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </>
                )}
              </div>

              {isEditing && event.is_recurring && (
                <div className="flex items-center gap-4 pt-1 text-xs text-slate-700">
                  <span className="font-medium">Применить изменения к:</span>
                  <label className="flex items-center gap-1">
                    <input
                      type="radio"
                      name="editScope"
                      checked={editScope === 'series'}
                      onChange={() => setEditScope('series')}
                    />
                    Всей серии
                  </label>
                  <label className="flex items-center gap-1">
                    <input
                      type="radio"
                      name="editScope"
                      checked={editScope === 'occurrence'}
                      onChange={() => setEditScope('occurrence')}
                    />
                    Только {event.occurrence_date}
                  </label>
                </div>
              )}
            </div>
          )}

          {/* Reminders block */}
          <div className="rounded-xl border border-indigo-100 bg-indigo-50/40 p-3 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-950">
              <Bell className="h-3.5 w-3.5 text-indigo-600" />
              Напоминания о событии (через плагины)
            </div>

            {isEditing ? (
              <div className="space-y-1.5">
                {reminders.length === 0 ? (
                  <p className="text-xs text-slate-500">Напоминания пока не настроены.</p>
                ) : (
                  reminders.map((rem) => {
                    const badge = STATUS_BADGES[rem.status] || STATUS_BADGES.pending;
                    return (
                      <div
                        key={rem.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs"
                      >
                        <div>
                          <span className="font-semibold text-slate-800">
                            За {rem.offset_minutes} мин.
                          </span>{' '}
                          <span className="text-slate-500">({rem.plugin_name || rem.plugin_id})</span>
                          <div className="text-[11px] text-slate-400">
                            Срабатывание: {formatUtcDateTime(rem.remind_at)} UTC
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${badge.cls}`}>
                            {badge.label}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleTriggerNow(rem.id)}
                            title="Отправить сейчас (тест доставки)"
                            className="rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1 text-[11px] font-medium text-indigo-700 hover:bg-indigo-100 flex items-center gap-1"
                          >
                            <Send className="h-3 w-3" /> Тест
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteReminder(rem.id)}
                            className="rounded-lg p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            ) : (
              draftReminders.length > 0 && (
                <div className="space-y-1.5">
                  {draftReminders.map((d) => (
                    <div
                      key={d.tempId}
                      className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                    >
                      <span>
                        За <b>{d.offsetMinutes} мин.</b> через <b>{d.pluginName}</b>
                      </span>
                      <button
                        type="button"
                        onClick={() => setDraftReminders(draftReminders.filter((x) => x.tempId !== d.tempId))}
                        className="text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <div className="flex items-center gap-1 text-xs text-slate-700">
                <span>За</span>
                <input
                  type="number"
                  min={1}
                  value={newOffset}
                  onChange={(e) => setNewOffset(e.target.value)}
                  className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                />
                <span>мин.</span>
              </div>
              <select
                value={newPluginId}
                onChange={(e) => setNewPluginId(e.target.value)}
                className="flex-1 min-w-[160px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                {plugins.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.channel_type})
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleAddReminder}
                className="flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                <Plus className="h-3.5 w-3.5" /> Напоминание
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            {isEditing && canEdit ? (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => handleDelete('series')}
                  className="flex items-center gap-1 rounded-xl border border-red-200 px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-50"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Удалить событие
                </button>
                {event.is_recurring && (
                  <button
                    type="button"
                    onClick={() => handleDelete('occurrence')}
                    className="rounded-xl border border-orange-200 px-3 py-2 text-xs font-semibold text-orange-700 hover:bg-orange-50"
                  >
                    Удалить только {event.occurrence_date}
                  </button>
                )}
              </div>
            ) : (
              <span />
            )}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Закрыть
              </button>
              {canEdit && (
                <button
                  type="submit"
                  disabled={loading}
                  className="rounded-xl bg-indigo-600 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {loading ? 'Сохранение...' : isEditing ? 'Сохранить' : 'Создать событие'}
                </button>
              )}
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
