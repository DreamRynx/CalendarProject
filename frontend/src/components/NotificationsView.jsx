import { useEffect, useState } from 'react';
import { Bell, CheckCircle2, Send, Trash2, XCircle } from 'lucide-react';
import { apiRequest } from '../api/client';
import { formatUtcDateTime } from '../utils/dateFormat';

export default function NotificationsView() {
  const [reminders, setReminders] = useState([]);
  const [logs, setLogs] = useState([]);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  async function loadAll() {
    try {
      const [remData, logData] = await Promise.all([
        apiRequest('/reminders'),
        apiRequest('/reminders/logs'),
      ]);
      setReminders(remData.reminders || []);
      setLogs(logData.logs || []);
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function handleTrigger(id) {
    setError('');
    setNotice('');
    try {
      const data = await apiRequest(`/reminders/${id}/trigger`, { method: 'POST' });
      setNotice(
        data.result.status === 'sent'
          ? `Успешно доставлено: ${data.result.preview}`
          : `Зафиксирована ошибка плагина: ${data.result.error}`
      );
      loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDelete(id) {
    try {
      await apiRequest(`/reminders/${id}`, { method: 'DELETE' });
      loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="space-y-5">
      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-900">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700">
          {error}
        </div>
      )}

      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2 mb-1">
          <Bell className="h-5 w-5 text-indigo-600" />
          Мои напоминания
        </h2>
        <p className="text-xs text-slate-500 mb-4">
          Активные таймеры и многоканальные уведомления (Email, Telegram, Внутрисистемные алерты и подключаемые плагины).
        </p>

        {reminders.length === 0 ? (
          <p className="text-xs text-slate-500">У вас нет настроенных напоминаний.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {reminders.map((rem) => (
              <div key={rem.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs">
                <div>
                  <div className="font-bold text-slate-900">{rem.event_title}</div>
                  <div className="text-slate-500">
                    Канал: <b>{rem.plugin_name || rem.plugin_id}</b> · За {rem.offset_minutes} мин. до начала (
                    {formatUtcDateTime(rem.remind_at)} UTC)
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-semibold text-slate-700">
                    {rem.status}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleTrigger(rem.id)}
                    className="flex items-center gap-1 rounded-lg bg-indigo-50 border border-indigo-200 px-2.5 py-1 font-semibold text-indigo-700 hover:bg-indigo-100"
                  >
                    <Send className="h-3.5 w-3.5" /> Тест отправки
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(rem.id)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <h3 className="text-base font-bold text-slate-900 mb-3">Лента доставленных уведомлений</h3>
        {logs.length === 0 ? (
          <p className="text-xs text-slate-500">История доставки пока пуста.</p>
        ) : (
          <div className="space-y-2">
            {logs.map((log) => (
              <div
                key={log.id}
                className="flex items-start justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50 px-3.5 py-2.5 text-xs"
              >
                <div className="flex items-start gap-2.5">
                  {log.status === 'sent' ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                  ) : (
                    <XCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
                  )}
                  <div>
                    <div className="font-semibold text-slate-800">
                      [{log.plugin_name || log.plugin_id}] → {log.recipient}
                    </div>
                    <div className="text-slate-600">{log.payload_preview || log.error_message || log.message_text}</div>
                  </div>
                </div>
                <span className="text-[11px] font-mono text-slate-400 shrink-0">
                  {formatUtcDateTime(log.created_at)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
