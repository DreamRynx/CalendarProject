import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  Globe,
  Link2,
  Lock,
  LogIn,
  LogOut,
  Plus,
  Settings,
  ShieldAlert,
  User as UserIcon,
  Users,
} from 'lucide-react';
import { apiRequest, getStoredToken, setStoredToken } from './api/client';
import AdminPanelView from './components/AdminPanelView';
import AuthModal from './components/AuthModal';
import AvailabilityView from './components/AvailabilityView';
import CalendarGrid from './components/CalendarGrid';
import CalendarModal from './components/CalendarModal';
import EventModal from './components/EventModal';
import GroupsView from './components/GroupsView';
import NotificationsView from './components/NotificationsView';
import ProfileModal from './components/ProfileModal';
import PublicCatalogView from './components/PublicCatalogView';
import {
  RU_MONTHS,
  addUtcDays,
  getStartOfUtcWeek,
  startOfUtcDay,
} from './utils/dateFormat';

export default function App() {
  const [user, setUser] = useState(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);

  const [activeTab, setActiveTab] = useState('calendar'); // calendar | availability | groups | public | notifications | admin
  const [viewMode, setViewMode] = useState('week'); // week | month | list
  const [cursorDate, setCursorDate] = useState(() => startOfUtcDay(new Date()));

  const [calendars, setCalendars] = useState([]);
  const [visibleCalIds, setVisibleCalIds] = useState(new Set());
  const knownCalIdsRef = useRef(new Set());
  const [groups, setGroups] = useState([]);
  const [events, setEvents] = useState([]);
  const [sharedTokenView, setSharedTokenView] = useState(null);

  const [calendarModalState, setCalendarModalState] = useState({ open: false, calendar: null });
  const [eventModalState, setEventModalState] = useState({
    open: false,
    event: null,
    defaultStart: '',
    defaultEnd: '',
  });

  // Check URL hash for direct shared link (#/shared/<token>)
  useEffect(() => {
    const checkHash = () => {
      const hash = window.location.hash || '';
      const match = hash.match(/^#\/shared\/([a-zA-Z0-9_-]+)/);
      if (match) {
        apiRequest(`/calendars/shared/${match[1]}`)
          .then((data) => {
            setSharedTokenView(data);
            setActiveTab('public');
          })
          .catch(() => {});
      }
    };
    checkHash();
    window.addEventListener('hashchange', checkHash);
    return () => window.removeEventListener('hashchange', checkHash);
  }, []);

  // Verify existing token on startup
  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setAuthChecked(true);
      return;
    }
    apiRequest('/auth/me')
      .then((d) => setUser(d.user))
      .catch(() => setStoredToken(''))
      .finally(() => setAuthChecked(true));
  }, []);

  const periodRange = useMemo(() => {
    if (viewMode === 'month') {
      const first = new Date(Date.UTC(cursorDate.getUTCFullYear(), cursorDate.getUTCMonth(), 1));
      const start = getStartOfUtcWeek(first);
      const end = addUtcDays(start, 42);
      return { start, end };
    }
    if (viewMode === 'list') {
      const start = startOfUtcDay(cursorDate);
      const end = addUtcDays(start, 30);
      return { start, end };
    }
    const start = getStartOfUtcWeek(cursorDate);
    const end = addUtcDays(start, 7);
    return { start, end };
  }, [cursorDate, viewMode]);

  const loadWorkspaceData = useCallback(async () => {
    if (!user) {
      // Guest mode: load public calendars & events
      try {
        const pub = await apiRequest('/calendars/public');
        const cals = pub.calendars || [];
        setCalendars(cals);
        setVisibleCalIds((prev) => (prev.size > 0 ? prev : new Set(cals.map((c) => c.id))));
        setGroups([]);
      } catch {
        setCalendars([]);
      }
      return;
    }

    try {
      const [calData, grpData] = await Promise.all([
        apiRequest('/calendars'),
        apiRequest('/groups'),
      ]);
      const cals = calData.calendars || [];
      setCalendars(cals);
      setGroups(grpData.groups || []);
      setVisibleCalIds((prev) => {
        if (knownCalIdsRef.current.size === 0) {
          knownCalIdsRef.current = new Set(cals.map((c) => c.id));
          return new Set(cals.map((c) => c.id));
        }
        const next = new Set();
        for (const c of cals) {
          if (prev.has(c.id) || !knownCalIdsRef.current.has(c.id)) {
            next.add(c.id);
          }
        }
        knownCalIdsRef.current = new Set(cals.map((c) => c.id));
        return next;
      });
    } catch {
      // Ignore transient errors
    }
  }, [user]);

  useEffect(() => {
    if (authChecked) {
      loadWorkspaceData();
    }
  }, [authChecked, loadWorkspaceData]);

  const loadEvents = useCallback(async () => {
    const selectedIds = calendars.filter((c) => visibleCalIds.has(c.id)).map((c) => c.id);
    if (selectedIds.length === 0) {
      setEvents([]);
      return;
    }
    try {
      const q = new URLSearchParams({
        calendarIds: selectedIds.join(','),
        rangeStart: periodRange.start.toISOString(),
        rangeEnd: periodRange.end.toISOString(),
      });
      const data = await apiRequest(`/events?${q.toString()}`);
      setEvents(data.events || []);
    } catch {
      setEvents([]);
    }
  }, [calendars, visibleCalIds, periodRange]);

  useEffect(() => {
    loadEvents();
  }, [loadEvents]);

  function handleAuthSuccess(data) {
    setStoredToken(data.token);
    setUser(data.user);
    knownCalIdsRef.current = new Set();
    setVisibleCalIds(new Set());
    setShowAuthModal(false);
    setActiveTab('calendar');
  }

  async function handleLogout() {
    try {
      await apiRequest('/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setStoredToken('');
    setUser(null);
    setCalendars([]);
    knownCalIdsRef.current = new Set();
    setVisibleCalIds(new Set());
    setGroups([]);
    setActiveTab('calendar');
  }

  function toggleCalendarVisibility(id) {
    const next = new Set(visibleCalIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setVisibleCalIds(next);
  }

  function openNewEventModal(dateObj = new Date(), hour = 10) {
    if (!user) {
      setShowAuthModal(true);
      return;
    }
    const start = new Date(
      Date.UTC(dateObj.getUTCFullYear(), dateObj.getUTCMonth(), dateObj.getUTCDate(), hour, 0, 0, 0)
    );
    const end = new Date(start.getTime() + 60 * 60 * 1000);
    setEventModalState({
      open: true,
      event: null,
      defaultStart: start.toISOString(),
      defaultEnd: end.toISOString(),
    });
  }

  function shiftCursor(dir) {
    if (viewMode === 'month') {
      setCursorDate(new Date(Date.UTC(cursorDate.getUTCFullYear(), cursorDate.getUTCMonth() + dir, 1)));
    } else if (viewMode === 'list') {
      setCursorDate(addUtcDays(cursorDate, dir * 14));
    } else {
      setCursorDate(addUtcDays(cursorDate, dir * 7));
    }
  }

  const ownedOrSharedCalendars = calendars.filter((c) => !c.access?.isSubscribed);
  const subscribedCalendars = calendars.filter((c) => c.access?.isSubscribed);

  const periodTitle = useMemo(() => {
    if (viewMode === 'month') {
      return `${RU_MONTHS[cursorDate.getUTCMonth()]} ${cursorDate.getUTCFullYear()}`;
    }
    const s = periodRange.start;
    const e = addUtcDays(periodRange.end, -1);
    return `${String(s.getUTCDate()).padStart(2, '0')} ${RU_MONTHS[s.getUTCMonth()].slice(0, 3)} — ${String(
      e.getUTCDate()
    ).padStart(2, '0')} ${RU_MONTHS[e.getUTCMonth()].slice(0, 3)} ${e.getUTCFullYear()}`;
  }, [cursorDate, periodRange, viewMode]);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3">
          <div className="flex items-center gap-6">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-xs">
                <CalendarIcon className="h-5 w-5" />
              </div>
              <div>
                <div className="text-base font-extrabold tracking-tight text-slate-900">CalSync</div>
                <div className="whitespace-nowrap text-[10px] font-medium text-slate-400">Сервис календарей</div>
              </div>
            </div>

            <nav className="hidden md:flex items-center gap-1">
              {[
                { id: 'calendar', label: 'Календарь', icon: CalendarIcon, auth: false },
                { id: 'availability', label: 'Локатор доступности', icon: Clock, auth: true },
                { id: 'groups', label: 'Группы', icon: Users, auth: true },
                { id: 'public', label: 'Публичные', icon: Globe, auth: false },
                { id: 'notifications', label: 'Напоминания', icon: Bell, auth: true },
                ...(user?.role === 'admin'
                  ? [{ id: 'admin', label: 'Администрирование', icon: ShieldAlert, auth: true }]
                  : []),
              ]
                .filter((item) => !item.auth || Boolean(user))
                .map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setActiveTab(item.id)}
                      className={`flex items-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 py-2 text-xs font-semibold transition ${
                        active
                          ? 'bg-indigo-50 text-indigo-700'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      {item.label}
                    </button>
                  );
                })}
            </nav>
          </div>

          <div className="flex items-center gap-2">
            {user ? (
              <>
                <button
                  type="button"
                  onClick={() => setShowProfileModal(true)}
                  className="flex items-center gap-2 whitespace-nowrap rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <UserIcon className="h-4 w-4 text-indigo-600" />
                  <span>
                    {user.name} {user.lastname}
                  </span>
                  {user.role === 'admin' && (
                    <span className="rounded-md bg-indigo-600 px-1.5 py-0.5 text-[10px] text-white">ADMIN</span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleLogout}
                  title="Выйти из системы"
                  className="rounded-xl border border-slate-200 p-2 text-slate-500 hover:bg-red-50 hover:text-red-600"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setShowAuthModal(true)}
                className="flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700"
              >
                <LogIn className="h-4 w-4" /> Войти / Регистрация
              </button>
            )}
          </div>
        </div>

        {/* Mobile Nav */}
        <div className="flex md:hidden gap-1 overflow-x-auto border-t border-slate-100 px-4 py-2">
          {[
            { id: 'calendar', label: 'Календарь', auth: false },
            { id: 'availability', label: 'Доступность', auth: true },
            { id: 'groups', label: 'Группы', auth: true },
            { id: 'public', label: 'Публичные', auth: false },
            { id: 'notifications', label: 'Напоминания', auth: true },
            ...(user?.role === 'admin' ? [{ id: 'admin', label: 'Админка', auth: true }] : []),
          ]
            .filter((item) => !item.auth || Boolean(user))
            .map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold ${
                  activeTab === item.id ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600'
                }`}
              >
                {item.label}
              </button>
            ))}
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6">
        {sharedTokenView && (
          <div className="mb-4 rounded-2xl border border-cyan-200 bg-cyan-50 px-4 py-3 text-xs text-cyan-950 flex items-center justify-between">
            <div>
              Открыт календарь по ссылке: <b>{sharedTokenView.calendar.name}</b> (режим чтения, событий:{' '}
              {sharedTokenView.events.length})
            </div>
            <button
              type="button"
              onClick={() => {
                setSharedTokenView(null);
                window.location.hash = '';
              }}
              className="font-semibold text-cyan-800 hover:underline"
            >
              Закрыть
            </button>
          </div>
        )}

        {activeTab === 'calendar' && (
          <div className="grid grid-cols-1 lg:grid-cols-[270px_1fr] gap-5 items-start">
            {/* Sidebar */}
            <aside className="space-y-4">
              {user ? (
                <button
                  type="button"
                  onClick={() => openNewEventModal(cursorDate, 10)}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl bg-indigo-600 px-4 py-3 text-sm font-bold text-white shadow-sm hover:bg-indigo-700 transition"
                >
                  <Plus className="h-4 w-4" /> Создать событие
                </button>
              ) : (
                <div className="rounded-2xl border border-indigo-200 bg-indigo-50 p-4 text-xs text-indigo-950 space-y-2">
                  <div className="font-bold">Гостевой режим просмотра</div>
                  <p className="text-indigo-800">
                    Вы просматриваете публичные календари. Войдите, чтобы создавать свои календари, события, группы и
                    напоминания.
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowAuthModal(true)}
                    className="w-full rounded-xl bg-indigo-600 py-2 font-semibold text-white hover:bg-indigo-700"
                  >
                    Войти в систему
                  </button>
                </div>
              )}

              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    {user ? 'Мои и доступные' : 'Публичные календари'}
                  </h3>
                  {user && (
                    <button
                      type="button"
                      onClick={() => setCalendarModalState({ open: true, calendar: null })}
                      className="rounded-lg p-1 text-indigo-600 hover:bg-indigo-50"
                      title="Создать календарь"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  )}
                </div>

                <div className="space-y-1.5">
                  {ownedOrSharedCalendars.map((cal) => {
                    const checked = visibleCalIds.has(cal.id);
                    const PrivacyIcon =
                      cal.privacy_level === 'public'
                        ? Globe
                        : cal.privacy_level === 'link'
                          ? Link2
                          : cal.privacy_level === 'authenticated'
                            ? Users
                            : Lock;
                    return (
                      <div
                        key={cal.id}
                        className="group flex items-center justify-between gap-2 rounded-xl px-2 py-1.5 hover:bg-slate-50"
                      >
                        <label className="flex items-center gap-2.5 min-w-0 cursor-pointer flex-1">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleCalendarVisibility(cal.id)}
                            className="h-4 w-4 rounded border-slate-300"
                            style={{ accentColor: cal.color }}
                          />
                          <span
                            className="h-2.5 w-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: cal.color }}
                          />
                          <span className="truncate text-xs font-medium text-slate-800">{cal.name}</span>
                        </label>
                        <div className="flex items-center gap-1 shrink-0">
                          <PrivacyIcon className="h-3 w-3 text-slate-400" title={`Уровень: ${cal.privacy_level}`} />
                          {cal.access?.role === 'owner' && (
                            <button
                              type="button"
                              onClick={() => setCalendarModalState({ open: true, calendar: cal })}
                              className="rounded-md p-1 text-slate-400 opacity-70 hover:bg-slate-200 hover:text-slate-700"
                              title="Настройки и доступ"
                            >
                              <Settings className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {user && subscribedCalendars.length > 0 && (
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-2.5">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">Подписки (чтение)</h3>
                  <div className="space-y-1.5">
                    {subscribedCalendars.map((cal) => (
                      <label
                        key={cal.id}
                        className="flex items-center gap-2.5 rounded-xl px-2 py-1.5 hover:bg-slate-50 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={visibleCalIds.has(cal.id)}
                          onChange={() => toggleCalendarVisibility(cal.id)}
                          className="h-4 w-4 rounded border-slate-300"
                          style={{ accentColor: cal.color }}
                        />
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: cal.color }}
                        />
                        <span className="truncate text-xs font-medium text-slate-700">{cal.name}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}
            </aside>

            {/* Main Schedule Grid */}
            <section className="space-y-4 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-xs">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCursorDate(startOfUtcDay(new Date()))}
                    className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Сегодня
                  </button>
                  <div className="flex items-center">
                    <button
                      type="button"
                      onClick={() => shiftCursor(-1)}
                      className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => shiftCursor(1)}
                      className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                  <h2 className="text-sm sm:text-base font-bold text-slate-900">{periodTitle}</h2>
                </div>

                <div className="flex gap-1 rounded-xl bg-slate-100 p-1">
                  {[
                    { id: 'week', label: 'Неделя' },
                    { id: 'month', label: 'Месяц' },
                    { id: 'list', label: 'Список' },
                  ].map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setViewMode(m.id)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                        viewMode === m.id ? 'bg-white text-indigo-600 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <CalendarGrid
                viewMode={viewMode}
                cursorDate={cursorDate}
                events={events}
                onSelectEvent={(ev) => setEventModalState({ open: true, event: ev, defaultStart: '', defaultEnd: '' })}
                onSelectSlot={(day, hour) => openNewEventModal(day, hour)}
              />
            </section>
          </div>
        )}

        {activeTab === 'availability' && user && (
          <AvailabilityView
            currentUser={user}
            onBookSlot={(slot) => {
              const endMs = Math.min(new Date(slot.end).getTime(), new Date(slot.start).getTime() + 3600000);
              setEventModalState({
                open: true,
                event: null,
                defaultStart: slot.start,
                defaultEnd: new Date(endMs).toISOString(),
              });
            }}
          />
        )}

        {activeTab === 'groups' && user && (
          <GroupsView groups={groups} onRefresh={loadWorkspaceData} />
        )}

        {activeTab === 'public' && (
          <PublicCatalogView
            currentUser={user}
            onRequireAuth={() => setShowAuthModal(true)}
            onSubscriptionsChanged={loadWorkspaceData}
          />
        )}

        {activeTab === 'notifications' && user && <NotificationsView />}

        {activeTab === 'admin' && user?.role === 'admin' && <AdminPanelView currentUser={user} />}
      </main>

      {/* Modals */}
      {showAuthModal && (
        <AuthModal
          onClose={() => setShowAuthModal(false)}
          onSuccess={handleAuthSuccess}
        />
      )}

      {showProfileModal && user && (
        <ProfileModal
          user={user}
          onClose={() => setShowProfileModal(false)}
          onSaved={(updatedUser) => setUser(updatedUser)}
        />
      )}

      {calendarModalState.open && (
        <CalendarModal
          calendar={calendarModalState.calendar}
          groups={groups}
          onClose={() => setCalendarModalState({ open: false, calendar: null })}
          onSaved={() => {
            loadWorkspaceData();
            loadEvents();
          }}
          onDeleted={() => {
            loadWorkspaceData();
            loadEvents();
          }}
        />
      )}

      {eventModalState.open && (
        <EventModal
          event={eventModalState.event}
          calendars={calendars}
          defaultStart={eventModalState.defaultStart}
          defaultEnd={eventModalState.defaultEnd}
          onClose={() => setEventModalState({ open: false, event: null, defaultStart: '', defaultEnd: '' })}
          onSaved={() => {
            loadEvents();
          }}
        />
      )}
    </div>
  );
}
