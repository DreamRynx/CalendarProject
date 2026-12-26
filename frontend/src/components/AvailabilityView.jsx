import { useEffect, useState } from 'react';
import { CalendarPlus, Clock, EyeOff, Search, Shield, Users } from 'lucide-react';
import { apiRequest } from '../api/client';
import { formatUtcTime } from '../utils/dateFormat';

export default function AvailabilityView({ currentUser, onBookSlot }) {
  const [query, setQuery] = useState('');
  const [candidates, setCandidates] = useState([]);
  const [selectedIds, setSelectedIds] = useState([currentUser.id]);
  const [dateStr, setDateStr] = useState(() => new Date().toISOString().slice(0, 10));
  const [minDuration, setMinDuration] = useState(30);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    apiRequest(`/users/search?q=${encodeURIComponent(query)}`)
      .then((d) => setCandidates(d.users || []))
      .catch(() => {});
  }, [query]);

  async function checkAvailability(idsToUse = selectedIds) {
    if (!idsToUse.length) return;
    setError('');
    setLoading(true);
    try {
      const rangeStart = `${dateStr}T08:00:00.000Z`;
      const rangeEnd = `${dateStr}T21:00:00.000Z`;
      const data = await apiRequest('/availability/common', {
        method: 'POST',
        body: {
          userIds: idsToUse,
          rangeStart,
          rangeEnd,
          minDurationMinutes: Number(minDuration),
        },
      });
      setResult(data);
    } catch (err) {
      setError(err.message);
      setResult(null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    checkAvailability(selectedIds);
  }, [dateStr, minDuration]);

  function toggleUser(uid) {
    const next = selectedIds.includes(uid)
      ? selectedIds.filter((x) => x !== uid)
      : [...selectedIds, uid];
    setSelectedIds(next);
    if (next.length > 0) {
      checkAvailability(next);
    } else {
      setResult(null);
    }
  }

  const startMs = new Date(`${dateStr}T08:00:00.000Z`).getTime();
  const totalMs = 13 * 3600000; // 08:00..21:00

  function pctRange(slot) {
    const s = Math.max(startMs, new Date(slot.start).getTime());
    const e = Math.min(startMs + totalMs, new Date(slot.end).getTime());
    const left = ((s - startMs) / totalMs) * 100;
    const width = Math.max(1.5, ((e - s) / totalMs) * 100);
    return { left: `${left}%`, width: `${width}%` };
  }

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-4 mb-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <Clock className="h-5 w-5 text-indigo-600" />
              Локатор доступности
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Просматривайте свободные и занятые интервалы коллег и близких без раскрытия деталей приватных событий.
            </p>
          </div>
          <div className="flex items-center gap-1.5 rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-1.5 text-xs font-medium text-emerald-800">
            <Shield className="h-4 w-4 text-emerald-600" />
            Приватность защищена (показываются только слоты)
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="md:col-span-2 space-y-2">
            <label className="block text-xs font-semibold text-slate-700">
              Участники для сравнения расписания
            </label>
            <div className="relative">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Поиск пользователя по имени или email..."
                className="w-full rounded-xl border border-slate-300 pl-9 pr-3 py-2 text-xs focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              {candidates.map((u) => {
                const selected = selectedIds.includes(u.id);
                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => toggleUser(u.id)}
                    className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                      selected
                        ? 'border-indigo-600 bg-indigo-600 text-white shadow-xs'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-indigo-300'
                    }`}
                  >
                    <Users className="h-3.5 w-3.5" />
                    <span>
                      {u.name} {u.lastname}
                      {u.id === currentUser.id ? ' (Вы)' : ''}
                    </span>
                    {!u.availability_enabled && u.id !== currentUser.id && (
                      <EyeOff className="h-3 w-3 opacity-75" title="Показ занятости отключен" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Дата анализа (08:00–21:00 UTC)</label>
              <input
                type="date"
                value={dateStr}
                onChange={(e) => setDateStr(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Мин. длительность слота</label>
              <select
                value={minDuration}
                onChange={(e) => setMinDuration(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
              >
                <option value={15}>15 минут</option>
                <option value={30}>30 минут</option>
                <option value={60}>1 час</option>
                <option value={90}>1.5 часа</option>
              </select>
            </div>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          {error}
        </div>
      )}

      {loading && (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Вычисление свободных и занятых интервалов...
        </div>
      )}

      {result && !loading && (
        <div className="space-y-4">
          {/* Timeline visualization */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span className="font-bold text-sm text-slate-900">Шкала занятости на {dateStr}</span>
              <div className="flex items-center gap-4">
                <span className="flex items-center gap-1.5">
                  <span className="h-3 w-3 rounded-xs bg-emerald-100 border border-emerald-400" /> Свободно
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-3 w-3 rounded-xs bg-rose-500" /> Занято (детали скрыты)
                </span>
              </div>
            </div>

            <div className="pl-40 flex justify-between text-[11px] font-mono text-slate-400">
              <span>08:00</span>
              <span>11:00</span>
              <span>14:00</span>
              <span>17:00</span>
              <span>21:00</span>
            </div>

            <div className="space-y-3">
              {result.participants.map((p) => (
                <div key={p.user.id} className="flex items-center gap-3">
                  <div className="w-36 shrink-0 truncate text-xs font-semibold text-slate-800">
                    {p.user.name} {p.user.lastname}
                  </div>
                  <div className="relative h-8 flex-1 rounded-xl bg-emerald-50 border border-emerald-200 overflow-hidden">
                    {p.busySlots.map((slot, idx) => (
                      <div
                        key={idx}
                        style={pctRange(slot)}
                        title={`Занято: ${formatUtcTime(slot.start)} – ${formatUtcTime(slot.end)} UTC`}
                        className="absolute inset-y-0 bg-rose-500/85 border-x border-rose-600 flex items-center justify-center text-[10px] font-medium text-white truncate px-1"
                      >
                        {formatUtcTime(slot.start)}–{formatUtcTime(slot.end)}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Common open slots */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <h3 className="text-sm font-bold text-slate-900 mb-3">
              Общие свободные окна для встречи (от {result.minDurationMinutes} мин.)
            </h3>
            {result.commonFreeSlots.length === 0 ? (
              <p className="text-xs text-slate-500">
                На выбранную дату нет общих свободных интервалов достаточной длительности.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {result.commonFreeSlots.map((slot, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50/50 px-3.5 py-2.5"
                  >
                    <div>
                      <div className="text-sm font-bold text-emerald-950">
                        {formatUtcTime(slot.start)} – {formatUtcTime(slot.end)}
                      </div>
                      <div className="text-[11px] text-emerald-700">UTC, свободно у всех</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onBookSlot(slot)}
                      className="flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      <CalendarPlus className="h-3.5 w-3.5" /> Назначить
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
