import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../utils/errors.js';

const SUPPORTED_API_VERSION = '1.0';
const SLUG_RE = /^[a-z0-9][a-z0-9_-]{1,40}$/;

/**
 * Dynamic Plugin Manager ("Управление плагинами уведомлений"):
 * discovers, validates, hot-loads, updates, toggles, and deletes notification plugins
 * at runtime without recompiling or restarting the core server, isolating plugin faults.
 */
export class PluginManager {
  constructor(db, pluginsDir) {
    this.db = db;
    this.pluginsDir = pluginsDir;
    this.loadedModules = new Map();
    fs.mkdirSync(this.pluginsDir, { recursive: true });
  }

  validateManifest(manifest, mod) {
    if (!manifest || typeof manifest !== 'object') {
      throw new ValidationError('Плагин не содержит корректного объекта manifest');
    }
    if (!SLUG_RE.test(String(manifest.id ?? ''))) {
      throw new ValidationError('Некорректный идентификатор плагина в манифесте (ожидается a-z, 0-9, -, _)');
    }
    if (!String(manifest.name ?? '').trim()) {
      throw new ValidationError('В манифесте плагина отсутствует название (name)');
    }
    if (!String(manifest.version ?? '').trim()) {
      throw new ValidationError('В манифесте плагина отсутствует версия (version)');
    }
    if (!String(manifest.channelType ?? '').trim()) {
      throw new ValidationError('В манифесте плагина отсутствует тип канала (channelType)');
    }
    if (String(manifest.compatibleApiVersion ?? '') !== SUPPORTED_API_VERSION) {
      throw new ValidationError(
        `Несовместимая версия API плагина (${manifest.compatibleApiVersion}); требуется ${SUPPORTED_API_VERSION}`
      );
    }
    if (typeof mod.send !== 'function') {
      throw new ValidationError('Модуль плагина должен экспортировать функцию send(payload, config)');
    }
  }

  async importPluginFile(filePath) {
    const fileUrl = `${pathToFileURL(filePath).href}?t=${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const mod = await import(fileUrl);
    const pluginExport = mod.default && typeof mod.default === 'object' ? { ...mod, ...mod.default } : mod;
    this.validateManifest(pluginExport.manifest, pluginExport);
    return pluginExport;
  }

  /**
   * Scans the plugins directory and registers/loads valid plugin files without restart.
   */
  async discoverAndSync() {
    const files = fs
      .readdirSync(this.pluginsDir)
      .filter((f) => f.endsWith('.plugin.js') || f.endsWith('.plugin.mjs'))
      .sort();

    const nowIso = new Date().toISOString();

    for (const file of files) {
      const fullPath = path.join(this.pluginsDir, file);
      try {
        const pluginMod = await this.importPluginFile(fullPath);
        const { manifest } = pluginMod;
        this.loadedModules.set(manifest.id, pluginMod);

        const existing = this.db.prepare('SELECT * FROM plugins WHERE id = ?').get(manifest.id);
        const defaultConfig = JSON.stringify(manifest.defaultConfig || {});
        const manifestJson = JSON.stringify(manifest);

        if (!existing) {
          this.db
            .prepare(
              `INSERT INTO plugins
               (id, name, channel_type, version, description, entry_file, config_json, manifest_json, status, last_error, installed_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', NULL, ?, ?)`
            )
            .run(
              manifest.id,
              manifest.name,
              manifest.channelType,
              manifest.version,
              manifest.description || '',
              file,
              defaultConfig,
              manifestJson,
              nowIso,
              nowIso
            );
        } else {
          this.db
            .prepare(
              `UPDATE plugins
               SET name = ?, channel_type = ?, version = ?, description = ?, entry_file = ?,
                   manifest_json = ?, updated_at = ?
               WHERE id = ?`
            )
            .run(
              manifest.name,
              manifest.channelType,
              manifest.version,
              manifest.description || existing.description,
              file,
              manifestJson,
              nowIso,
              manifest.id
            );
        }
      } catch (err) {
        // Isolate broken plugin file on disk without crashing startup
        const fallbackId = file.replace(/\.plugin\.(m)?js$/, '');
        const existing = this.db.prepare('SELECT id FROM plugins WHERE id = ?').get(fallbackId);
        if (existing) {
          this.db
            .prepare("UPDATE plugins SET status = 'error', last_error = ?, updated_at = ? WHERE id = ?")
            .run(err.message, nowIso, fallbackId);
        }
      }
    }

    return this.listPlugins();
  }

  listPlugins({ activeOnly = false } = {}) {
    const sql = activeOnly
      ? "SELECT * FROM plugins WHERE status = 'active' ORDER BY installed_at ASC"
      : 'SELECT * FROM plugins ORDER BY installed_at ASC';
    return this.db.prepare(sql).all().map((row) => ({
      ...row,
      config: this.safeParseJson(row.config_json),
      manifest: this.safeParseJson(row.manifest_json),
    }));
  }

  getPluginOrThrow(pluginId) {
    const row = this.db.prepare('SELECT * FROM plugins WHERE id = ?').get(String(pluginId));
    if (!row) {
      throw new NotFoundError('Плагин уведомлений не найден');
    }
    return {
      ...row,
      config: this.safeParseJson(row.config_json),
      manifest: this.safeParseJson(row.manifest_json),
    };
  }

  safeParseJson(raw) {
    try {
      return JSON.parse(raw || '{}');
    } catch {
      return {};
    }
  }

  /**
   * Installs a brand-new plugin module dynamically from JS code (Admin UI upload/paste),
   * validating format & manifest before activating it.
   */
  async installPluginFromCode({ code, filename }) {
    if (!String(code ?? '').trim()) {
      throw new ValidationError('Код плагина не может быть пустым');
    }

    const tempName = `_staging_${Date.now()}.plugin.mjs`;
    const tempPath = path.join(this.pluginsDir, tempName);
    fs.writeFileSync(tempPath, code, 'utf8');

    let pluginMod;
    try {
      pluginMod = await this.importPluginFile(tempPath);
    } catch (err) {
      fs.rmSync(tempPath, { force: true });
      throw err instanceof ValidationError ? err : new ValidationError(`Ошибка загрузки пакета плагина: ${err.message}`);
    }

    const { manifest } = pluginMod;
    const existing = this.db.prepare('SELECT id FROM plugins WHERE id = ?').get(manifest.id);
    if (existing) {
      fs.rmSync(tempPath, { force: true });
      throw new ConflictError(`Плагин с id "${manifest.id}" уже установлен`);
    }

    const safeFileName = filename && /^[\w.-]+\.plugin\.(m)?js$/.test(filename)
      ? filename
      : `${manifest.id}.plugin.mjs`;
    const finalPath = path.join(this.pluginsDir, safeFileName);
    fs.renameSync(tempPath, finalPath);

    // Reload from final location
    const finalMod = await this.importPluginFile(finalPath);
    this.loadedModules.set(manifest.id, finalMod);

    const nowIso = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO plugins
         (id, name, channel_type, version, description, entry_file, config_json, manifest_json, status, last_error, installed_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', NULL, ?, ?)`
      )
      .run(
        manifest.id,
        manifest.name,
        manifest.channelType,
        manifest.version,
        manifest.description || '',
        safeFileName,
        JSON.stringify(manifest.defaultConfig || {}),
        JSON.stringify(manifest),
        nowIso,
        nowIso
      );

    return this.getPluginOrThrow(manifest.id);
  }

  /**
   * Updates an installed plugin's code and/or configuration while preserving existing user config
   * (Lab 2 Table 31).
   */
  async updatePlugin(pluginId, { code, config }) {
    const existing = this.getPluginOrThrow(pluginId);
    const nowIso = new Date().toISOString();

    if (code !== undefined && String(code).trim()) {
      const tempPath = path.join(this.pluginsDir, `_update_${Date.now()}.plugin.mjs`);
      fs.writeFileSync(tempPath, code, 'utf8');
      let nextMod;
      try {
        nextMod = await this.importPluginFile(tempPath);
        if (nextMod.manifest.id !== existing.id) {
          throw new ValidationError(`Идентификатор плагина (${nextMod.manifest.id}) не совпадает с ${existing.id}`);
        }
      } catch (err) {
        fs.rmSync(tempPath, { force: true });
        throw err instanceof ValidationError ? err : new ValidationError(`Обновление несовместимо: ${err.message}`);
      }

      const targetPath = path.join(this.pluginsDir, existing.entry_file);
      fs.renameSync(tempPath, targetPath);
      this.loadedModules.set(existing.id, await this.importPluginFile(targetPath));

      const mergedConfig = {
        ...(nextMod.manifest.defaultConfig || {}),
        ...existing.config,
        ...(config && typeof config === 'object' ? config : {}),
      };

      this.db
        .prepare(
          `UPDATE plugins
           SET name = ?, channel_type = ?, version = ?, description = ?, config_json = ?,
               manifest_json = ?, status = 'active', last_error = NULL, updated_at = ?
           WHERE id = ?`
        )
        .run(
          nextMod.manifest.name,
          nextMod.manifest.channelType,
          nextMod.manifest.version,
          nextMod.manifest.description || existing.description,
          JSON.stringify(mergedConfig),
          JSON.stringify(nextMod.manifest),
          nowIso,
          existing.id
        );
    } else if (config && typeof config === 'object') {
      const mergedConfig = { ...existing.config, ...config };
      this.db
        .prepare('UPDATE plugins SET config_json = ?, updated_at = ? WHERE id = ?')
        .run(JSON.stringify(mergedConfig), nowIso, existing.id);
    }

    return this.getPluginOrThrow(existing.id);
  }

  setPluginStatus(pluginId, status) {
    if (!['active', 'disabled'].includes(status)) {
      throw new ValidationError('Допустимые статусы плагина: active или disabled');
    }
    const existing = this.getPluginOrThrow(pluginId);
    this.db
      .prepare('UPDATE plugins SET status = ?, last_error = NULL, updated_at = ? WHERE id = ?')
      .run(status, new Date().toISOString(), existing.id);
    return this.getPluginOrThrow(existing.id);
  }

  deletePlugin(pluginId) {
    const existing = this.getPluginOrThrow(pluginId);
    this.loadedModules.delete(existing.id);
    const fullPath = path.join(this.pluginsDir, existing.entry_file);
    if (fs.existsSync(fullPath)) {
      fs.rmSync(fullPath, { force: true });
    }
    this.db.prepare('DELETE FROM plugins WHERE id = ?').run(existing.id);
    return { deletedId: existing.id };
  }

  /**
   * Executes plugin delivery safely inside try/catch (Business Rule #6:
   * a plugin failure must never crash the core system).
   */
  async dispatch(pluginId, payload) {
    const pluginRow = this.db.prepare('SELECT * FROM plugins WHERE id = ?').get(String(pluginId));
    if (!pluginRow) {
      return { ok: false, error: `Плагин "${pluginId}" не найден` };
    }
    if (pluginRow.status !== 'active') {
      return { ok: false, error: `Плагин "${pluginRow.name}" отключен или находится в состоянии сбоя` };
    }

    let mod = this.loadedModules.get(pluginRow.id);
    if (!mod) {
      const fullPath = path.join(this.pluginsDir, pluginRow.entry_file);
      if (!fs.existsSync(fullPath)) {
        return { ok: false, error: `Файл плагина ${pluginRow.entry_file} не найден` };
      }
      try {
        mod = await this.importPluginFile(fullPath);
        this.loadedModules.set(pluginRow.id, mod);
      } catch (err) {
        return { ok: false, error: `Ошибка инициализации плагина: ${err.message}` };
      }
    }

    const config = this.safeParseJson(pluginRow.config_json);
    try {
      const result = await mod.send(payload, config);
      if (result && result.ok === false) {
        return { ok: false, error: result.error || 'Плагин отклонил доставку' };
      }
      return {
        ok: true,
        preview: result?.preview || `Доставлено через ${pluginRow.name}`,
      };
    } catch (err) {
      return { ok: false, error: err?.message || 'Непредвиденная ошибка плагина' };
    }
  }
}
