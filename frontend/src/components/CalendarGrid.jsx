import { Lock, Repeat } from 'lucide-react';
import {
  RU_WEEKDAYS_SHORT,
  addUtcDays,
  formatUtcDateTime,
  formatUtcTime,
  getMonthGridDays,
  getStartOfUtcWeek,
  utcDateKey,
} from '../utils/dateFormat';

const HOURS = Array.from({ length: 16 }, (_, i) => i + 7); // 07:00 .. 22:00

export default function CalendarGrid({
  viewMode,
  cursorDate,
  events,
  onSelectEvent,
  onSelectSlot,
}) {
  const todayKey = utcDateKey(new Date());

  if (viewMode === 'list') {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-xs">
        {events.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            В выбранном периоде нет запланированных событий.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {events.map((ev, idx) => (
              <button
                key={`${ev.id}-${ev.occurrence_date}-${idx}`}
                type="button"
                onClick={() => onSelectEvent(ev)}
                className="flex w-full items-center justify-between gap-4 px-5 py-3.5 text-left transition hover:bg-slate-50"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className="h-3 w-3 rounded-full shrink-0"
                    style={{ backgroundColor: ev.calendar_color || '#6366f1' }}
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 font-semibold text-sm text-slate-900 truncate">
                      <span>{ev.title}</span>
                      {ev.is_recurring && <Repeat className="h-3.5 w-3.5 text-indigo-500 shrink-0" />}
                      {!ev.can_edit && <Lock className="h-3.5 w-3.5 text-slate-400 shrink-0" />}
                    </div>
                    <div className="text-xs text-slate-500 truncate">
                      {ev.calendar_name} {ev.description ? `— ${ev.description}` : ''}
                    </div>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-xs font-semibold text-slate-800">
                    {formatUtcDateTime(ev.start_at)}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    до {formatUtcTime(ev.end_at)} UTC
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (viewMode === 'month') {
    const days = getMonthGridDays(cursorDate.getUTCFullYear(), cursorDate.getUTCMonth());
    const currentMonth = cursorDate.getUTCMonth();

    const byDay = new Map();
    for (const ev of events) {
      const key = ev.start_at.slice(0, 10);
      if (!byDay.has(key)) byDay.set(key, []);
      byDay.get(key).push(ev);
    }

    return (
      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-xs">
        <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50">
          {RU_WEEKDAYS_SHORT.map((day) => (
            <div key={day} className="py-2.5 text-center text-xs font-semibold text-slate-500">
              {day}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7 divide-x divide-y divide-slate-100">
          {days.map((day) => {
            const key = utcDateKey(day);
            const dayEvents = byDay.get(key) || [];
            const inMonth = day.getUTCMonth() === currentMonth;
            const isToday = key === todayKey;

            return (
              <div
                key={key}
                onClick={() => onSelectSlot(day, 10)}
                className={`min-h-[112px] p-1.5 transition cursor-pointer hover:bg-indigo-50/30 ${
                  inMonth ? 'bg-white' : 'bg-slate-50/70'
                }`}
              >
                <div className="mb-1 flex items-center justify-between px-1">
                  <span
                    className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold ${
                      isToday
                        ? 'bg-indigo-600 text-white'
                        : inMonth
                          ? 'text-slate-800'
                          : 'text-slate-400'
                    }`}
                  >
                    {day.getUTCDate()}
                  </span>
                </div>
                <div className="space-y-1">
                  {dayEvents.slice(0, 3).map((ev, idx) => (
                    <button
                      key={`${ev.id}-${idx}`}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectEvent(ev);
                      }}
                      className="flex w-full items-center gap-1 rounded-md px-1.5 py-0.5 text-left text-[11px] font-medium text-white truncate shadow-2xs hover:opacity-90"
                      style={{ backgroundColor: ev.calendar_color || '#6366f1' }}
                    >
                      <span className="opacity-85 shrink-0">{formatUtcTime(ev.start_at)}</span>
                      <span className="truncate">{ev.title}</span>
                    </button>
                  ))}
                  {dayEvents.length > 3 && (
                    <div className="px-1 text-[10px] font-medium text-slate-500">
                      + ещё {dayEvents.length - 3}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // Week view (hourly timeline)
  const weekStart = getStartOfUtcWeek(cursorDate);
  const weekDays = Array.from({ length: 7 }, (_, i) => addUtcDays(weekStart, i));

  return (
    <div className="rounded-2xl border border-slate-200 bg-white overflow-x-auto shadow-xs">
      <div className="min-w-[780px]">
        <div className="grid grid-cols-[64px_repeat(7,1fr)] border-b border-slate-200 bg-slate-50">
          <div className="py-3 text-center text-[11px] font-medium text-slate-400">UTC</div>
          {weekDays.map((day, idx) => {
            const key = utcDateKey(day);
            const isToday = key === todayKey;
            return (
              <div key={key} className="border-l border-slate-200 py-2.5 text-center">
                <div className="text-[11px] font-semibold text-slate-500">{RU_WEEKDAYS_SHORT[idx]}</div>
                <div
                  className={`mx-auto mt-0.5 inline-flex h-7 w-7 items-center justify-center rounded-full text-sm font-bold ${
                    isToday ? 'bg-indigo-600 text-white' : 'text-slate-800'
                  }`}
                >
                  {day.getUTCDate()}
                </div>
              </div>
            );
          })}
        </div>

        <div className="relative grid grid-cols-[64px_repeat(7,1fr)]">
          {/* Hour labels column */}
          <div className="divide-y divide-slate-100">
            {HOURS.map((h) => (
              <div key={h} className="h-14 pr-2 pt-1 text-right text-[11px] font-medium text-slate-400">
                {String(h).padStart(2, '0')}:00
              </div>
            ))}
          </div>

          {/* 7 day columns */}
          {weekDays.map((day) => {
            const key = utcDateKey(day);
            const dayEvents = events.filter((ev) => ev.start_at.slice(0, 10) === key);

            return (
              <div key={key} className="relative border-l border-slate-200">
                {HOURS.map((h) => (
                  <div
                    key={h}
                    onClick={() => onSelectSlot(day, h)}
                    className="h-14 border-b border-slate-100 cursor-pointer hover:bg-indigo-50/30"
                  />
                ))}

                {dayEvents.map((ev, idx) => {
                  const s = new Date(ev.start_at);
                  const e = new Date(ev.end_at);
                  const startHours = s.getUTCHours() + s.getUTCMinutes() / 60;
                  const endHours = e.getUTCHours() + e.getUTCMinutes() / 60;
                  const clampedStart = Math.max(7, Math.min(22.5, startHours));
                  const durationHours = Math.max(0.6, Math.min(23 - clampedStart, endHours - clampedStart || 1));
                  const topPx = (clampedStart - 7) * 56;
                  const heightPx = durationHours * 56;

                  return (
                    <button
                      key={`${ev.id}-${idx}`}
                      type="button"
                      onClick={(clickEvt) => {
                        clickEvt.stopPropagation();
                        onSelectEvent(ev);
                      }}
                      style={{
                        top: `${topPx + 2}px`,
                        height: `${Math.max(28, heightPx - 4)}px`,
                        backgroundColor: ev.calendar_color || '#6366f1',
                      }}
                      className="absolute inset-x-1 overflow-hidden rounded-lg px-2 py-1 text-left text-white shadow-sm transition hover:brightness-95"
                    >
                      <div className="flex items-center justify-between gap-1 text-[10px] font-semibold opacity-90">
                        <span>
                          {formatUtcTime(ev.start_at)}–{formatUtcTime(ev.end_at)}
                        </span>
                        {ev.is_recurring && <Repeat className="h-3 w-3 shrink-0" />}
                      </div>
                      <div className="truncate text-xs font-bold leading-tight">{ev.title}</div>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
