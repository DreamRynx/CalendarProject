import { useState } from 'react';
import { Crown, Plus, Trash2, UserMinus, UserPlus, Users } from 'lucide-react';
import { apiRequest } from '../api/client';

export default function GroupsView({ groups, onRefresh }) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [memberEmailByGroup, setMemberEmailByGroup] = useState({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleCreateGroup(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await apiRequest('/groups', {
        method: 'POST',
        body: { name, description },
      });
      setName('');
      setDescription('');
      onRefresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleAddMember(e, groupId) {
    e.preventDefault();
    const email = (memberEmailByGroup[groupId] || '').trim();
    if (!email) return;
    setError('');
    try {
      await apiRequest(`/groups/${groupId}/members`, {
        method: 'POST',
        body: { email },
      });
      setMemberEmailByGroup({ ...memberEmailByGroup, [groupId]: '' });
      onRefresh();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleRemoveMember(groupId, userId) {
    if (!window.confirm('Исключить участника из группы?')) return;
    setError('');
    try {
      await apiRequest(`/groups/${groupId}/members/${userId}`, { method: 'DELETE' });
      onRefresh();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDeleteGroup(group) {
    if (!window.confirm(`Удалить группу «${group.name}»? Все права календарей для этой группы будут отозваны.`)) {
      return;
    }
    setError('');
    try {
      await apiRequest(`/groups/${group.id}`, { method: 'DELETE' });
      onRefresh();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2 mb-1">
          <Users className="h-5 w-5 text-indigo-600" />
          Группы пользователей
        </h2>
        <p className="text-xs text-slate-500 mb-4">
          Объединяйте семью, друзей или коллег в группы для быстрого совместного доступа к календарям.
        </p>

        {error && (
          <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
            {error}
          </div>
        )}

        <form onSubmit={handleCreateGroup} className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Название группы (напр., Семья)"
            className="rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
          />
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Описание (необязательно)"
            className="rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading}
            className="flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            <Plus className="h-4 w-4" /> Создать группу
          </button>
        </form>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {groups.length === 0 ? (
          <div className="col-span-full rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
            Вы пока не состоите ни в одной группе.
          </div>
        ) : (
          groups.map((group) => (
            <div key={group.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-start justify-between gap-3 mb-2">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">{group.name}</h3>
                    {group.description && <p className="text-xs text-slate-500">{group.description}</p>}
                  </div>
                  {group.is_owner && (
                    <button
                      type="button"
                      onClick={() => handleDeleteGroup(group)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                      title="Удалить группу"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>

                <div className="mt-3 space-y-1.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                    Участники ({group.members?.length || 0})
                  </div>
                  {group.members?.map((m) => (
                    <div
                      key={m.id}
                      className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {m.is_owner && <Crown className="h-3.5 w-3.5 text-amber-500 shrink-0" title="Владелец группы" />}
                        <span className="font-semibold text-slate-800 truncate">
                          {m.name} {m.lastname}
                        </span>
                        <span className="text-slate-400 truncate">({m.email})</span>
                      </div>
                      {group.is_owner && !m.is_owner && (
                        <button
                          type="button"
                          onClick={() => handleRemoveMember(group.id, m.id)}
                          className="rounded-lg p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                          title="Исключить участника"
                        >
                          <UserMinus className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {group.is_owner && (
                <form onSubmit={(e) => handleAddMember(e, group.id)} className="flex gap-2 pt-2 border-t border-slate-100">
                  <input
                    type="email"
                    value={memberEmailByGroup[group.id] || ''}
                    onChange={(e) =>
                      setMemberEmailByGroup({ ...memberEmailByGroup, [group.id]: e.target.value })
                    }
                    placeholder="Email участника (напр., alex@calendar.local)"
                    className="flex-1 rounded-xl border border-slate-300 px-3 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    <UserPlus className="h-3.5 w-3.5" /> Добавить
                  </button>
                </form>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
