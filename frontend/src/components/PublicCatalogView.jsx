import { useEffect, useState } from 'react';
import { Check, Eye, Globe, Link2, Plus, Search, Trash2 } from 'lucide-react';
import { apiRequest } from '../api/client';
import { formatUtcDateTime } from '../utils/dateFormat';

export default function PublicCatalogView({ currentUser, onRequireAuth, onSubscriptionsChanged }) {
  const [search, setSearch] = useState('');
  const [publicCals, setPublicCals] = useState([]);
  const [previewCal, setPreviewCal] = useState(null);
  const [previewEvents, setPreviewEvents] = useState([]);
  const [tokenInput, setTokenInput] = useState('');
  const [error, setError] = useState('');

  async function loadPublic() {
    try {
      const data = await apiRequest(`/calendars/public?q=${encodeURIComponent(search)}`);
      setPublicCals(data.calendars || []);
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    loadPublic();
  }, [search, currentUser?.id]);

  async function handlePreviewCalendar(cal) {
    setError('');
    try {
      const now = new Date();
      const rangeStart = new Date(now.getTime() - 14 * 86400000).toISOString();
      const rangeEnd = new Date(now.getTime() + 45 * 86400000).toISOString();
      const data = await apiRequest(
        `/events?calendarIds=${cal.id}&rangeStart=${encodeURIComponent(rangeStart)}&rangeEnd=${encodeURIComponent(rangeEnd)}`
      );
      setPreviewCal(cal);
      setPreviewEvents(data.events || []);
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleOpenByToken(e) {
    e.preventDefault();
    const raw = tokenInput.trim();
    if (!raw) return;
    const token = raw.includes('/shared/') ? raw.split('/shared/').pop() : raw;
    setError('');
    try {
      const data = await apiRequest(`/calendars/shared/${encodeURIComponent(token)}`);
      setPreviewCal(data.calendar);
      setPreviewEvents(data.events || []);
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleToggleSubscribe(cal) {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    setError('');
    try {
      if (cal.access?.isSubscribed) {
        await apiRequest(`/calendars/${cal.id}/subscribe`, { method: 'DELETE' });
      } else {
        await apiRequest(`/calendars/${cal.id}/subscribe`, { method: 'POST' });
      }
      await loadPublic();
      onSubscriptionsChanged?.();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <Globe className="h-5 w-5 text-indigo-600" />
              Публичные календари и подписки
            </h2>
            <p className="text-xs text-slate-500">
              Просматривайте публичные расписания (доступно даже без входа) или подписывайтесь для автообновления.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="relative">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Поиск публичных календарей..."
              className="w-full rounded-xl border border-slate-300 pl-9 pr-3 py-2 text-xs focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <form onSubmit={handleOpenByToken} className="flex gap-2">
            <div className="relative flex-1">
              <Link2 className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder="Вставьте ссылку или токен доступа..."
                className="w-full rounded-xl border border-slate-300 pl-9 pr-3 py-2 text-xs focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Открыть
            </button>
          </form>
        </div>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
            {error}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {publicCals.map((cal) => {
          const isOwner = currentUser && cal.owner_id === currentUser.id;
          const isSubscribed = Boolean(cal.access?.isSubscribed);
          return (
            <div
              key={cal.id}
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs flex flex-col justify-between gap-4"
            >
              <div>
                <div className="flex items-center gap-2.5 mb-1">
                  <span
                    className="h-3.5 w-3.5 rounded-full shrink-0"
                    style={{ backgroundColor: cal.color }}
                  />
                  <h3 className="font-bold text-slate-900">{cal.name}</h3>
                </div>
                <p className="text-xs text-slate-500 mb-2">{cal.description || 'Без описания'}</p>
                <div className="text-[11px] text-slate-400">
                  Автор: <span className="font-medium text-slate-600">{cal.owner_name} {cal.owner_lastname}</span> · Событий: {cal.event_count}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => handlePreviewCalendar(cal)}
                  className="flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Eye className="h-3.5 w-3.5" /> Просмотреть события
                </button>

                {!isOwner && (
                  <button
                    type="button"
                    onClick={() => handleToggleSubscribe(cal)}
                    className={`flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
                      isSubscribed
                        ? 'border border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-red-50 hover:border-red-200 hover:text-red-700'
                        : 'bg-indigo-600 text-white hover:bg-indigo-700'
                    }`}
                  >
                    {isSubscribed ? (
                      <>
                        <Check className="h-3.5 w-3.5" /> Подписан (отписаться)
                      </>
                    ) : (
                      <>
                        <Plus className="h-3.5 w-3.5" /> Подписаться
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {previewCal && (
        <div className="rounded-2xl border border-indigo-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Предпросмотр: {previewCal.name} (только чтение)
              </h3>
              <p className="text-xs text-slate-500">
                Владелец: {previewCal.owner_name} {previewCal.owner_lastname}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPreviewCal(null)}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
          {previewEvents.length === 0 ? (
            <p className="text-xs text-slate-500">В этом календаре пока нет событий на ближайший период.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {previewEvents.map((ev, i) => (
                <div key={`${ev.id}-${i}`} className="py-2.5 flex items-center justify-between gap-4 text-xs">
                  <div>
                    <div className="font-semibold text-slate-900">{ev.title}</div>
                    {ev.description && <div className="text-slate-500">{ev.description}</div>}
                  </div>
                  <div className="text-right font-mono text-slate-600 shrink-0">
                    {formatUtcDateTime(ev.start_at)} UTC
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
