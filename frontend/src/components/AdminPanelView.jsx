import { useEffect, useState } from 'react';
import {
  Activity,
  Ban,
  CheckCircle2,
  Play,
  Plug,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Users,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import { formatUtcDateTime } from '../utils/dateFormat';

const SAMPLE_PLUGIN_CODE = `export const manifest = {
  id: 'vk-messenger',
  name: 'VK Мессенджер',
  channelType: 'VK',
  version: '1.0.0',
  compatibleApiVersion: '1.0',
  description: 'Динамически подключенный плагин рассылки напоминаний в VK без перекомпиляции ядра.',
  defaultConfig: {
    communityName: 'CalSync Bot',
    simulateFailure: false,
  },
};

export async function send(payload, config = {}) {
  if (config.simulateFailure) {
    throw new Error('VK API Error: Тестовый сбой канала');
  }
  return {
    ok: true,
    preview: \`[\${config.communityName || 'VK'}] -> \${payload.recipient}: \${payload.messageText}\`,
  };
}
`;

export default function AdminPanelView({ currentUser }) {
  const [tab, setTab] = useState('plugins');
  const [users, setUsers] = useState([]);
  const [plugins, setPlugins] = useState([]);
  const [queue, setQueue] = useState([]);
  const [logs, setLogs] = useState([]);
  const [userSearch, setUserSearch] = useState('');
  const [showInstall, setShowInstall] = useState(false);
  const [pluginCode, setPluginCode] = useState(SAMPLE_PLUGIN_CODE);
  const [pluginFilename, setPluginFilename] = useState('vk-messenger.plugin.mjs');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  async function loadAll() {
    try {
      const [uData, pData, qData, lData] = await Promise.all([
        apiRequest(`/admin/users?q=${encodeURIComponent(userSearch)}`),
        apiRequest('/admin/plugins'),
        apiRequest('/admin/notifications/queue'),
        apiRequest('/admin/notifications/logs'),
      ]);
      setUsers(uData.users || []);
      setPlugins(pData.plugins || []);
      setQueue(qData.queue || []);
      setLogs(lData.logs || []);
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    loadAll();
  }, [userSearch]);

  async function handleToggleBlock(target) {
    setError('');
    setNotice('');
    try {
      await apiRequest(`/admin/users/${target.id}/block`, {
        method: 'POST',
        body: { blocked: !target.is_blocked },
      });
      setNotice(`Статус пользователя ${target.email} обновлен`);
      loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleTogglePluginStatus(plugin) {
    setError('');
    setNotice('');
    const nextStatus = plugin.status === 'active' ? 'disabled' : 'active';
    try {
      await apiRequest(`/admin/plugins/${plugin.id}/status`, {
        method: 'POST',
        body: { status: nextStatus },
      });
      setNotice(`Плагин «${plugin.name}» переведён в статус ${nextStatus}`);
      loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleToggleSimulateFailure(plugin) {
    setError('');
    setNotice('');
    const nextSim = !plugin.config?.simulateFailure;
    try {
      await apiRequest(`/admin/plugins/${plugin.id}`, {
        method: 'PATCH',
        body: { config: { simulateFailure: nextSim } },
      });
      setNotice(
        nextSim
          ? `Для плагина «${plugin.name}» включена имитация сбоя (проверка изоляции ошибок)`
          : `Имитация сбоя для «${plugin.name}» отключена`
      );
      loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDiscoverPlugins() {
    setError('');
    setNotice('');
    try {
      await apiRequest('/admin/plugins/discover', { method: 'POST' });
      setNotice('Директория плагинов просканирована и синхронизирована без перезапуска сервера');
      loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleInstallPlugin(e) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const data = await apiRequest('/admin/plugins/install', {
        method: 'POST',
        body: { filename: pluginFilename, code: pluginCode },
      });
      setNotice(`Плагин «${data.plugin.name}» v${data.plugin.version} динамически загружен и активирован!`);
      setShowInstall(false);
      loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDeletePlugin(plugin) {
    if (!window.confirm(`Удалить плагин «${plugin.name}» из системы?`)) return;
    setError('');
    try {
      await apiRequest(`/admin/plugins/${plugin.id}`, { method: 'DELETE' });
      setNotice(`Плагин «${plugin.name}» удалён`);
      loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleRunTick() {
    setError('');
    setNotice('');
    try {
      const data = await apiRequest('/admin/notifications/tick', { method: 'POST' });
      setNotice(`Цикл планировщика выполнен: поставлено в очередь ${data.enqueued}, обработано ${data.processed?.length || 0}`);
      loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <ShieldAlert className="h-5 w-5 text-indigo-600" />
              Панель администратора
            </h2>
            <p className="text-xs text-slate-500">
              Динамическое управление плагинами без перезапуска, администрирование пользователей и мониторинг доставки.
            </p>
          </div>
          <div className="flex gap-1 rounded-xl bg-slate-100 p-1">
            {[
              { id: 'plugins', label: 'Плагины', icon: Plug },
              { id: 'logs', label: 'Очередь и журнал', icon: Activity },
              { id: 'users', label: 'Пользователи', icon: Users },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    tab === item.id ? 'bg-white text-indigo-600 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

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

      {tab === 'plugins' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900">Установленные плагины ({plugins.length})</h3>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleDiscoverPlugins}
                className="flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Сканировать папку plugins/
              </button>
              <button
                type="button"
                onClick={() => setShowInstall(!showInstall)}
                className="flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                <Plus className="h-3.5 w-3.5" /> Подключить новый плагин
              </button>
            </div>
          </div>

          {showInstall && (
            <form
              onSubmit={handleInstallPlugin}
              className="rounded-2xl border border-indigo-200 bg-white p-5 shadow-xs space-y-3"
            >
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-bold text-slate-900">
                  Горячая установка JS-плагина уведомлений (без перекомпиляции и перезапуска)
                </h4>
                <button
                  type="button"
                  onClick={() => setShowInstall(false)}
                  className="text-xs text-slate-500 hover:text-slate-800"
                >
                  Свернуть
                </button>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Имя файла модуля</label>
                <input
                  type="text"
                  value={pluginFilename}
                  onChange={(e) => setPluginFilename(e.target.value)}
                  className="w-full max-w-sm rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-mono"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Код модуля с manifest и send()</label>
                <textarea
                  rows={10}
                  value={pluginCode}
                  onChange={(e) => setPluginCode(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-slate-950 p-3 font-mono text-xs text-emerald-300"
                />
              </div>
              <button
                type="submit"
                className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                Установить и активировать
              </button>
            </form>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {plugins.map((pl) => (
              <div key={pl.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h4 className="font-bold text-slate-900">{pl.name}</h4>
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-600">
                        v{pl.version}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                      id: {pl.id} · канал: {pl.channel_type} · файл: {pl.entry_file}
                    </div>
                  </div>
                  <span
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                      pl.status === 'active'
                        ? 'bg-emerald-100 text-emerald-800'
                        : pl.status === 'disabled'
                          ? 'bg-slate-200 text-slate-700'
                          : 'bg-red-100 text-red-800'
                    }`}
                  >
                    {pl.status === 'active' ? 'Активен' : pl.status === 'disabled' ? 'Отключен' : 'Ошибка'}
                  </span>
                </div>

                <p className="text-xs text-slate-600">{pl.description}</p>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleTogglePluginStatus(pl)}
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      {pl.status === 'active' ? 'Отключить' : 'Включить'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleSimulateFailure(pl)}
                      className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
                        pl.config?.simulateFailure
                          ? 'border-orange-300 bg-orange-50 text-orange-800'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {pl.config?.simulateFailure ? 'Сбой: ВКЛ' : 'Тест сбоя'}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeletePlugin(pl)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                    title="Удалить плагин"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'logs' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-bold text-slate-900">
                Активная очередь уведомлений ({queue.length})
              </h3>
              <button
                type="button"
                onClick={handleRunTick}
                className="flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                <Play className="h-3.5 w-3.5" /> Запустить планировщик сейчас
              </button>
            </div>
            {queue.length === 0 ? (
              <p className="text-xs text-slate-500">Очередь отправки пуста (все выполненные задачи очищены).</p>
            ) : (
              <div className="divide-y divide-slate-100 text-xs">
                {queue.map((job) => (
                  <div key={job.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div>
                      <div className="font-semibold text-slate-800">
                        [{job.plugin_id}] {job.recipient} — {job.message_text}
                      </div>
                      <div className="text-slate-500">
                        Попыток: {job.attempts}/{job.max_attempts} · Статус: {job.status}{' '}
                        {job.last_error ? `· Ошибка: ${job.last_error}` : ''}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs overflow-x-auto">
            <h3 className="text-sm font-bold text-slate-900 mb-3">Журнал доставки уведомлений</h3>
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="pb-2 pr-3">Время</th>
                  <th className="pb-2 pr-3">Статус</th>
                  <th className="pb-2 pr-3">Плагин</th>
                  <th className="pb-2 pr-3">Получатель</th>
                  <th className="pb-2 pr-3">Попытка</th>
                  <th className="pb-2">Результат / Ошибка</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((log) => (
                  <tr key={log.id}>
                    <td className="py-2.5 pr-3 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                      {formatUtcDateTime(log.created_at)}
                    </td>
                    <td className="py-2.5 pr-3">
                      {log.status === 'sent' ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100 px-2 py-0.5 font-semibold text-emerald-800">
                          <CheckCircle2 className="h-3 w-3" /> Доставлено
                        </span>
                      ) : (
                        <span className="rounded-md bg-red-100 px-2 py-0.5 font-semibold text-red-800">
                          {log.status === 'failed_permanent' ? 'Сбой (лимит)' : 'Ошибка'}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 font-medium text-slate-800">{log.plugin_name || log.plugin_id}</td>
                    <td className="py-2.5 pr-3 text-slate-600">{log.recipient}</td>
                    <td className="py-2.5 pr-3 text-slate-600">#{log.attempt_number}</td>
                    <td className="py-2.5 text-slate-700">{log.payload_preview || log.error_message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'users' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4 overflow-x-auto">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-sm font-bold text-slate-900">Учетные записи пользователей</h3>
            <input
              type="text"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="Фильтр по имени или email..."
              className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs"
            />
          </div>

          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="pb-2 pr-3">ID</th>
                <th className="pb-2 pr-3">Пользователь</th>
                <th className="pb-2 pr-3">Email</th>
                <th className="pb-2 pr-3">Роль</th>
                <th className="pb-2 pr-3">Статус</th>
                <th className="pb-2 text-right">Действие</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="py-2.5 pr-3 font-mono text-slate-400">#{u.id}</td>
                  <td className="py-2.5 pr-3 font-semibold text-slate-900">
                    {u.name} {u.lastname}
                  </td>
                  <td className="py-2.5 pr-3 text-slate-600">{u.email}</td>
                  <td className="py-2.5 pr-3">
                    <span
                      className={`rounded-md px-2 py-0.5 font-semibold ${
                        u.role === 'admin' ? 'bg-indigo-100 text-indigo-800' : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {u.role}
                    </span>
                  </td>
                  <td className="py-2.5 pr-3">
                    <span
                      className={`rounded-md px-2 py-0.5 font-semibold ${
                        u.is_blocked ? 'bg-red-100 text-red-800' : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {u.is_blocked ? 'Заблокирован' : 'Активен'}
                    </span>
                  </td>
                  <td className="py-2.5 text-right">
                    {u.id !== currentUser.id && (
                      <button
                        type="button"
                        onClick={() => handleToggleBlock(u)}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 font-medium ${
                          u.is_blocked
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                            : 'border-red-200 bg-red-50 text-red-700 hover:bg-red-100'
                        }`}
                      >
                        <Ban className="h-3 w-3" />
                        {u.is_blocked ? 'Разблокировать' : 'Заблокировать'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
