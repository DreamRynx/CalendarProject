import { useEffect, useState } from 'react';
import { Copy, Globe, Link2, Lock, Plus, Trash2, Users, X } from 'lucide-react';
import { apiRequest } from '../api/client';

const COLORS = ['#6366f1', '#2563eb', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6', '#06b6d4', '#ef4444'];

const PRIVACY_OPTIONS = [
  { value: 'private', label: 'Приватный (только вы и выданные права)', icon: Lock },
  { value: 'link', label: 'Доступ по уникальной ссылке', icon: Link2 },
  { value: 'authenticated', label: 'Все авторизованные пользователи', icon: Users },
  { value: 'public', label: 'Публичный (виден всем, открыт для подписки)', icon: Globe },
];

export default function CalendarModal({ calendar = null, groups = [], onClose, onSaved, onDeleted }) {
  const isEditing = Boolean(calendar);
  const [form, setForm] = useState({
    name: calendar?.name || '',
    description: calendar?.description || '',
    color: calendar?.color || '#6366f1',
    privacyLevel: calendar?.privacy_level || 'private',
    includeInAvailability: calendar ? Boolean(calendar.include_in_availability) : true,
  });
  const [details, setDetails] = useState(calendar);
  const [shareTargetType, setShareTargetType] = useState('group');
  const [shareGroupId, setShareGroupId] = useState(groups[0]?.id || '');
  const [shareEmail, setShareEmail] = useState('');
  const [permRead, setPermRead] = useState(true);
  const [permEdit, setPermEdit] = useState(false);
  const [permBusy, setPermBusy] = useState(true);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (calendar?.id) {
      apiRequest(`/calendars/${calendar.id}`)
        .then((d) => setDetails(d.calendar))
        .catch(() => {});
    }
  }, [calendar?.id]);

  async function handleSave(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = isEditing
        ? await apiRequest(`/calendars/${calendar.id}`, { method: 'PATCH', body: form })
        : await apiRequest('/calendars', { method: 'POST', body: form });
      setDetails(data.calendar);
      onSaved(data.calendar);
      if (!isEditing) onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleDelete() {
    if (!window.confirm(`Удалить календарь «${calendar.name}» и все его события?`)) return;
    setError('');
    setLoading(true);
    try {
      await apiRequest(`/calendars/${calendar.id}`, { method: 'DELETE' });
      onDeleted(calendar.id);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleGrantAccess(e) {
    e.preventDefault();
    setError('');
    try {
      const body =
        shareTargetType === 'group'
          ? { groupId: Number(shareGroupId), canRead: permRead, canEdit: permEdit, canViewBusy: permBusy }
          : { userEmail: shareEmail, canRead: permRead, canEdit: permEdit, canViewBusy: permBusy };
      const data = await apiRequest(`/calendars/${calendar.id}/permissions`, { method: 'POST', body });
      setDetails(data.calendar);
      setShareEmail('');
      onSaved(data.calendar);
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleRevoke(permId) {
    setError('');
    try {
      const data = await apiRequest(`/calendars/${calendar.id}/permissions/${permId}`, { method: 'DELETE' });
      setDetails(data.calendar);
      onSaved(data.calendar);
    } catch (err) {
      setError(err.message);
    }
  }

  const shareUrl = details?.share_token
    ? `${window.location.origin}/#/shared/${details.share_token}`
    : '';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs overflow-y-auto">
      <div className="w-full max-w-xl rounded-2xl bg-white p-6 shadow-2xl border border-slate-200 my-8">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-bold text-slate-900">
            {isEditing ? `Настройки календаря «${calendar.name}»` : 'Новый календарь'}
          </h2>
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

        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Название *</label>
            <input
              type="text"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Например: Работа, Семья, Спорт"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Описание</label>
            <textarea
              rows={2}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Краткое описание назначения календаря"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-700">Цвет в сетке</label>
            <div className="flex flex-wrap gap-2">
              {COLORS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => setForm({ ...form, color: hex })}
                  className={`h-7 w-7 rounded-full border-2 transition ${
                    form.color === hex ? 'border-slate-900 scale-110' : 'border-transparent'
                  }`}
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-700">Уровень приватности</label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {PRIVACY_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const active = form.privacyLevel === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setForm({ ...form, privacyLevel: opt.value })}
                    className={`flex items-start gap-2.5 rounded-xl border p-2.5 text-left text-xs transition ${
                      active
                        ? 'border-indigo-500 bg-indigo-50/70 text-indigo-900'
                        : 'border-slate-200 hover:border-slate-300 text-slate-700'
                    }`}
                  >
                    <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${active ? 'text-indigo-600' : 'text-slate-400'}`} />
                    <span className="font-medium leading-snug">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {shareUrl && (form.privacyLevel === 'link' || details?.privacy_level === 'link') && (
            <div className="rounded-xl border border-cyan-200 bg-cyan-50 p-3">
              <div className="mb-1 text-xs font-semibold text-cyan-900">Уникальная ссылка для чтения:</div>
              <div className="flex items-center gap-2">
                <input
                  readOnly
                  value={shareUrl}
                  className="w-full rounded-lg border border-cyan-200 bg-white px-2.5 py-1.5 text-xs font-mono text-slate-700"
                />
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(shareUrl);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1800);
                  }}
                  className="flex items-center gap-1 rounded-lg bg-cyan-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-cyan-700"
                >
                  <Copy className="h-3.5 w-3.5" />
                  {copied ? 'Скопировано' : 'Копировать'}
                </button>
              </div>
            </div>
          )}

          <label className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={form.includeInAvailability}
              onChange={(e) => setForm({ ...form, includeInAvailability: e.target.checked })}
              className="h-4 w-4 rounded text-indigo-600"
            />
            Учитывать события этого календаря в «Локаторе доступности» (без показа деталей)
          </label>

          <div className="flex items-center justify-between pt-1">
            {isEditing ? (
              <button
                type="button"
                onClick={handleDelete}
                className="flex items-center gap-1.5 rounded-xl border border-red-200 px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-50"
              >
                <Trash2 className="h-4 w-4" /> Удалить календарь
              </button>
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
              <button
                type="submit"
                disabled={loading}
                className="rounded-xl bg-indigo-600 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {loading ? 'Сохранение...' : isEditing ? 'Сохранить' : 'Создать календарь'}
              </button>
            </div>
          </div>
        </form>

        {isEditing && details?.access?.role === 'owner' && (
          <div className="mt-6 border-t border-slate-200 pt-5">
            <h3 className="mb-2 text-sm font-bold text-slate-900">Совместный доступ к календарю</h3>

            {details.permissions?.length > 0 ? (
              <div className="mb-4 space-y-2">
                {details.permissions.map((perm) => (
                  <div
                    key={perm.id}
                    className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-slate-800">
                        {perm.group_id
                          ? `Группа: ${perm.group_name}`
                          : `${perm.user_name} ${perm.user_lastname} (${perm.user_email})`}
                      </div>
                      <div className="text-slate-500">
                        Права: {perm.can_edit ? 'Редактирование и чтение' : perm.can_read ? 'Только чтение' : 'Только занятость'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRevoke(perm.id)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                      title="Отозвать доступ"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mb-3 text-xs text-slate-500">Индивидуальные или групповые права ещё не выданы.</p>
            )}

            <form onSubmit={handleGrantAccess} className="rounded-xl border border-slate-200 p-3 space-y-3 bg-slate-50/50">
              <div className="flex gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setShareTargetType('group')}
                  className={`rounded-lg px-3 py-1.5 font-medium ${
                    shareTargetType === 'group' ? 'bg-indigo-600 text-white' : 'bg-white border border-slate-200 text-slate-700'
                  }`}
                >
                  Выдать группе
                </button>
                <button
                  type="button"
                  onClick={() => setShareTargetType('user')}
                  className={`rounded-lg px-3 py-1.5 font-medium ${
                    shareTargetType === 'user' ? 'bg-indigo-600 text-white' : 'bg-white border border-slate-200 text-slate-700'
                  }`}
                >
                  Выдать пользователю по email
                </button>
              </div>

              {shareTargetType === 'group' ? (
                <select
                  value={shareGroupId}
                  onChange={(e) => setShareGroupId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                >
                  <option value="">Выберите группу...</option>
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name} ({g.members?.length || 0} уч.)
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="email"
                  value={shareEmail}
                  onChange={(e) => setShareEmail(e.target.value)}
                  placeholder="anna@calendar.local"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                />
              )}

              <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700">
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={permRead} onChange={(e) => setPermRead(e.target.checked)} />
                  Чтение событий
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={permEdit}
                    onChange={(e) => {
                      setPermEdit(e.target.checked);
                      if (e.target.checked) setPermRead(true);
                    }}
                  />
                  Редактирование
                </label>
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={permBusy} onChange={(e) => setPermBusy(e.target.checked)} />
                  Просмотр занятости
                </label>
              </div>

              <button
                type="submit"
                disabled={shareTargetType === 'group' ? !shareGroupId : !shareEmail}
                className="flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" /> Выдать доступ
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
