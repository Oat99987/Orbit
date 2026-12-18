import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { openDatabase } from './sqlite.js';
import { defaultGuild, migrateGuild, SCHEMA_VERSION } from '../schema.js';
import { FEATURE_MAP } from '../features.js';
import { createLogger } from '../util/logger.js';
import { sha256 } from '../util/ids.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BAD_KEYS = new Set(['__proto__', 'prototype', 'constructor']);

function deepMerge(target, patch) {
  for (const [key, value] of Object.entries(patch || {})) {
    if (BAD_KEYS.has(key)) continue;
    if (
      value !== null &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      target[key] !== null &&
      typeof target[key] === 'object' &&
      !Array.isArray(target[key])
    ) {
      deepMerge(target[key], value);
    } else {
      target[key] = value;
    }
  }
  return target;
}

/**
 * Per-guild JSON is the primary store. It is loaded into an in-memory cache,
 * written through a per-guild promise queue with atomic temp-file+rename
 * writes, and mirrored into SQLite after every successful write.
 *
 * Safe to run in more than one process (bot + dashboard): writes take a
 * per-guild lock directory and the cache is refreshed when the file mtime
 * changes on disk.
 */
export class GuildStore extends EventEmitter {
  constructor({ dataDir, dbPath, logger, watch = true } = {}) {
    super();
    this.dataDir = path.resolve(dataDir || process.env.DATA_DIR || './data');
    this.guildDir = path.join(this.dataDir, 'guilds');
    this.backupsDir = path.join(this.dataDir, 'backups');
    this.dbPath = dbPath || path.join(this.dataDir, 'backup.sqlite');
    this.logger = logger || createLogger('storage');
    this.watch = watch;
    this.cache = new Map();
    this.queues = new Map();
    this.mtimes = new Map();
    this.statTimes = new Map();
    this.synced = new Map();
    this.writing = new Set();
    this.watchTimers = new Map();
    // Pending in-memory changes, written in coalesced batches instead of once
    // per event. A busy channel used to mean 2 fsyncs per message.
    this.dirty = new Map();
    // Per-guild userId → row hash, so the SQLite mirror only touches users
    // that actually changed instead of deleting and re-inserting everyone.
    this.userHashes = new Map();
    this.persistDelayMs = 1000;
    this.maxPersistDelayMs = 5000;
    this.recoveryLog = [];
    this.lastIntegrity = null;
    this.db = null;
    this.watcher = null;
    this.ready = false;
    this.auditCounter = 0;
  }

  // ── lifecycle ──────────────────────────────────────────────────────────

  async init() {
    await fsp.mkdir(this.guildDir, { recursive: true });
    await fsp.mkdir(this.backupsDir, { recursive: true });
    this.db = openDatabase(this.dbPath);
    this.#prepareStatements();
    await this.#recover();
    this.#startWatcher();
    this.ready = true;
    return this;
  }

  async close() {
    for (const timer of this.watchTimers.values()) clearTimeout(timer);
    for (const state of this.dirty.values()) clearTimeout(state.timer);
    this.dirty.clear();
    this.watcher?.close();
    try {
      this.db?.close();
    } catch {
      /* already closed */
    }
    this.ready = false;
  }

  fileFor(guildId) {
    return path.join(this.guildDir, `${guildId}.json`);
  }

  // ── read path ──────────────────────────────────────────────────────────

  /**
   * Return the cached guild record, loading it from disk/SQLite on first use.
   * The returned object is live: use `mutate`/`patch` to persist changes.
   */
  ensure(guildId) {
    if (!guildId) throw new Error('guildId is required');
    if (this.cache.has(guildId)) {
      this.#maybeReload(guildId);
      return this.cache.get(guildId);
    }

    const file = this.fileFor(guildId);
    try {
      const raw = fs.readFileSync(file, 'utf8');
      const parsed = migrateGuild(JSON.parse(raw), guildId);
      this.cache.set(guildId, parsed);
      this.#recordMtime(guildId, fs.statSync(file).mtimeMs);
      return parsed;
    } catch (err) {
      if (err.code !== 'ENOENT') {
        this.logger.warn(`JSON for guild ${guildId} could not be read; falling back to SQLite`, err);
      }
    }

    const row = this.#dbRow(guildId);
    if (row) {
      try {
        const parsed = migrateGuild(JSON.parse(row.data), guildId);
        this.cache.set(guildId, parsed);
        return parsed;
      } catch (err) {
        this.logger.error(`SQLite mirror for guild ${guildId} is unreadable`, err);
      }
    }

    const fresh = defaultGuild(guildId);
    this.cache.set(guildId, fresh);
    return fresh;
  }

  get(guildId) {
    return this.ensure(guildId);
  }

  exists(guildId) {
    if (this.cache.has(guildId)) return true;
    if (fs.existsSync(this.fileFor(guildId))) return true;
    return Boolean(this.#dbRow(guildId));
  }

  isEnabled(guildId, featureKey) {
    const guild = this.ensure(guildId);
    return guild.features[featureKey] !== false;
  }

  setting(guildId, featureKey, key, fallback = undefined) {
    const guild = this.ensure(guildId);
    const value = guild.settings?.[featureKey]?.[key];
    return value === undefined ? fallback : value;
  }

  listGuildIds() {
    const ids = new Set(this.cache.keys());
    try {
      for (const row of this.db.prepare('SELECT id FROM guilds').all()) ids.add(row.id);
    } catch {
      /* db not ready */
    }
    try {
      for (const file of fs.readdirSync(this.guildDir)) {
        if (file.endsWith('.json')) ids.add(file.slice(0, -5));
      }
    } catch {
      /* dir not ready */
    }
    return [...ids];
  }

  exportGuild(guildId) {
    return {
      exportedAt: new Date().toISOString(),
      schemaVersion: SCHEMA_VERSION,
      guild: structuredClone(this.ensure(guildId)),
    };
  }

  // ── write path ─────────────────────────────────────────────────────────

  /**
   * Apply `fn` to the guild's latest data. Changes are visible immediately and
   * written to disk in a coalesced batch (default ~1s, max 5s) so hot paths
   * like XP per message never wait on `fsync`. Pass `{ immediate: true }` for
   * settings, jobs and other writes another process must see right away.
   * Serialized per guild; returns whatever `fn` returns (or the data).
   */
  async mutate(guildId, fn, { immediate = false } = {}) {
    const result = await this.#enqueue(guildId, async () => {
      const data = this.ensure(guildId);
      const value = await fn(data);
      data.id = guildId;
      data.updatedAt = Date.now();
      this.#markDirty(guildId, fn);
      return value === undefined ? data : value;
    });
    await this.#schedulePersist(guildId, immediate);
    return result;
  }

  /** Deep-merge a patch (settings/features/permissions) into the guild. */
  async patch(guildId, patchObject, { immediate = true } = {}) {
    const apply = (data) => deepMerge(data, patchObject);
    return this.mutate(guildId, apply, { immediate });
  }

  async replace(guildId, nextData) {
    return this.mutate(guildId, (data) => {
      const migrated = migrateGuild(nextData, guildId);
      for (const key of Object.keys(data)) delete data[key];
      Object.assign(data, migrated);
      return data;
    });
  }

  setFeature(guildId, featureKey, enabled) {
    if (!FEATURE_MAP[featureKey]) throw new Error(`Unknown feature: ${featureKey}`);
    return this.mutate(guildId, (data) => {
      data.features[featureKey] = Boolean(enabled);
    }, { immediate: true });
  }

  updateSettings(guildId, featureKey, values) {
    const feature = FEATURE_MAP[featureKey];
    if (!feature) throw new Error(`Unknown feature: ${featureKey}`);
    const allowed = new Set(feature.settings.map((s) => s.key));
    for (const key of Object.keys(values)) {
      if (!allowed.has(key)) throw new Error(`Unknown setting "${key}" for ${featureKey}`);
    }
    return this.mutate(guildId, (data) => {
      data.settings[featureKey] = { ...data.settings[featureKey], ...values };
    }, { immediate: true });
  }

  setPermissionOverrides(guildId, permissions) {
    return this.patch(guildId, { permissions });
  }

  addJob(guildId, job) {
    return this.mutate(guildId, (data) => {
      const entry = {
        id: job.id || `job_${Math.random().toString(36).slice(2, 10)}`,
        type: job.type,
        payload: job.payload || {},
        runAt: job.runAt || Date.now(),
        cron: job.cron || null,
        status: 'pending',
        attempts: 0,
        lastError: null,
        lastRun: null,
        createdAt: Date.now(),
        ...job,
      };
      data.jobs.push(entry);
      return entry;
    }, { immediate: true });
  }

  removeJob(guildId, jobId) {
    return this.mutate(guildId, (data) => {
      data.jobs = data.jobs.filter((j) => j.id !== jobId);
    }, { immediate: true });
  }

  /** Wait for all pending writes for one guild. */
  async flush(guildId) {
    const state = this.dirty.get(guildId);
    if (state?.timer) {
      clearTimeout(state.timer);
      state.timer = null;
    }
    if (this.dirty.has(guildId)) {
      await this.#enqueue(guildId, () => this.#flushGuild(guildId));
    }
    await (this.queues.get(guildId) || Promise.resolve());
  }

  async flushAll() {
    const ids = new Set([...this.dirty.keys(), ...this.queues.keys()]);
    await Promise.all([...ids].map((id) => this.flush(id)));
  }

  /** Permanently delete a guild's JSON, SQLite rows, jobs, backups and cache. */
  async deleteGuild(guildId) {
    await this.flush(guildId);
    const release = await this.#acquireLock(guildId);
    try {
      await fsp.rm(this.fileFor(guildId), { force: true });
      const tx = this.db.transaction(() => {
        for (const table of ['guilds', 'cases', 'users', 'reminders', 'jobs', 'tickets', 'backups', 'stats_daily', 'audit', 'integrity']) {
          this.db.prepare(`DELETE FROM ${table} WHERE ${table === 'guilds' ? 'id' : 'guild_id'} = ?`).run(guildId);
        }
      });
      tx();
      await fsp.rm(path.join(this.backupsDir, guildId), { recursive: true, force: true });
      this.cache.delete(guildId);
      this.mtimes.delete(guildId);
      this.synced.delete(guildId);
      this.userHashes.delete(guildId);
      this.#discardDirty(guildId);
      this.recoveryLog = this.recoveryLog.filter((r) => r.guildId !== guildId);
      this.emit('changed', { guildId, source: 'delete' });
      this.logger.warn(`Deleted all stored data for guild ${guildId}`);
      return true;
    } finally {
      await release();
    }
  }

  /** Delete personal data for one user inside one guild. */
  async deleteUser(guildId, userId) {
    const { purgeUser } = await import('../schema.js');
    return this.mutate(guildId, (data) => {
      purgeUser(data, userId);
      return true;
    }, { immediate: true });
  }

  // ── audit / integrity helpers ──────────────────────────────────────────

  recordAudit(guildId, type, detail) {
    try {
      this.db.prepare('INSERT INTO audit (guild_id, type, detail, created_at) VALUES (?, ?, ?, ?)')
        .run(guildId, type, typeof detail === 'string' ? detail : JSON.stringify(detail ?? null), Date.now());
      if (++this.auditCounter % 50 === 0) {
        this.db.prepare('DELETE FROM audit WHERE id NOT IN (SELECT id FROM audit ORDER BY id DESC LIMIT 5000)').run();
      }
    } catch (err) {
      this.logger.debug('audit write failed', err);
    }
  }

  getAudit(guildId, limit = 50) {
    try {
      return this.db.prepare('SELECT * FROM audit WHERE guild_id = ? ORDER BY id DESC LIMIT ?').all(guildId, limit);
    } catch {
      return [];
    }
  }

  setIntegrity(guildId, status, detail) {
    try {
      this.db.prepare(`
        INSERT INTO integrity (guild_id, checked_at, status, detail) VALUES (?, ?, ?, ?)
        ON CONFLICT(guild_id) DO UPDATE SET checked_at = excluded.checked_at, status = excluded.status, detail = excluded.detail
      `).run(guildId, Date.now(), status, JSON.stringify(detail ?? null));
    } catch (err) {
      this.logger.debug('integrity write failed', err);
    }
  }

  getIntegrity(guildId) {
    try {
      return this.db.prepare('SELECT * FROM integrity WHERE guild_id = ?').get(guildId) || null;
    } catch {
      return null;
    }
  }

  /** Force a reload of one guild from its JSON file (if it parses). */
  refresh(guildId) {
    return this.#loadFromDisk(guildId, 'manual-refresh') || this.ensure(guildId);
  }

  /** Force the SQLite mirror for one guild to be rebuilt from memory. */
  resync(guildId) {
    this.synced.delete(guildId);
    this.userHashes.delete(guildId);
    this.#mirror(this.ensure(guildId));
    return true;
  }

  /** Rebuild one guild's JSON file from the SQLite mirror. */
  async restoreFromBackup(guildId) {
    const row = this.#dbRow(guildId);
    if (!row) throw new Error('No SQLite backup exists for this guild');
    this.#discardDirty(guildId);
    this.userHashes.delete(guildId);
    const parsed = migrateGuild(JSON.parse(row.data), guildId);
    const file = this.fileFor(guildId);
    await this.#writeAtomic(file, JSON.stringify(parsed, null, 2));
    this.cache.set(guildId, parsed);
    this.#recordMtime(guildId, fs.statSync(file).mtimeMs);
    this.recoveryLog.push({ guildId, reason: 'manual-restore', at: Date.now() });
    if (this.recoveryLog.length > 200) this.recoveryLog = this.recoveryLog.slice(-200);
    this.recordAudit(guildId, 'recovery', 'Manual restore from SQLite mirror');
    this.#mirror(parsed);
    return parsed;
  }

  // ── internals ──────────────────────────────────────────────────────────

  #dbRow(guildId) {
    try {
      return this.db.prepare('SELECT id, data, hash, updated_at FROM guilds WHERE id = ?').get(guildId) || null;
    } catch {
      return null;
    }
  }

  #recordMtime(guildId, mtimeMs) {
    this.mtimes.set(guildId, mtimeMs);
    this.statTimes.set(guildId, Date.now());
  }

  #maybeReload(guildId) {
    // While a guild has unsaved in-memory changes, don't replace the cache
    // underneath them. The pending flush detects external edits itself.
    if (this.dirty.has(guildId)) return;
    const now = Date.now();
    if (now - (this.statTimes.get(guildId) || 0) < 1000) return;
    this.statTimes.set(guildId, now);
    if (this.writing.has(guildId)) return;
    let stat;
    try {
      stat = fs.statSync(this.fileFor(guildId));
    } catch {
      return;
    }
    if (stat.mtimeMs <= (this.mtimes.get(guildId) || 0)) return;
    this.#loadFromDisk(guildId, 'mtime');
  }

  #loadFromDisk(guildId, source) {
    try {
      const raw = fs.readFileSync(this.fileFor(guildId), 'utf8');
      const parsed = migrateGuild(JSON.parse(raw), guildId);
      this.cache.set(guildId, parsed);
      this.#recordMtime(guildId, fs.statSync(this.fileFor(guildId)).mtimeMs);
      this.emit('changed', { guildId, source });
      return parsed;
    } catch (err) {
      this.logger.warn(`Failed to reload guild ${guildId} from disk`, err);
      return null;
    }
  }

  #enqueue(guildId, task) {
    const previous = this.queues.get(guildId) || Promise.resolve();
    const next = previous.then(task, task);
    this.queues.set(guildId, next.catch(() => {}));
    return next;
  }

  #markDirty(guildId, op) {
    const state = this.dirty.get(guildId);
    if (state) state.ops.push(op);
    else this.dirty.set(guildId, { ops: [op], firstAt: Date.now(), timer: null });
  }

  #discardDirty(guildId) {
    const state = this.dirty.get(guildId);
    if (state?.timer) clearTimeout(state.timer);
    this.dirty.delete(guildId);
  }

  async #schedulePersist(guildId, immediate) {
    const state = this.dirty.get(guildId);
    if (!state) return;
    if (immediate) {
      if (state.timer) {
        clearTimeout(state.timer);
        state.timer = null;
      }
      await this.#enqueue(guildId, () => this.#flushGuild(guildId));
      return;
    }
    if (state.timer) clearTimeout(state.timer);
    const elapsed = Date.now() - state.firstAt;
    const delay = Math.max(0, Math.min(this.persistDelayMs, this.maxPersistDelayMs - elapsed));
    state.timer = setTimeout(() => {
      state.timer = null;
      this.#enqueue(guildId, () => this.#flushGuild(guildId))
        .catch((err) => this.logger.error(`Background write failed for guild ${guildId}`, err));
    }, delay);
    state.timer.unref?.();
  }

  /**
   * Flush one guild's pending changes. If another process wrote the file while
   * we had unsaved changes, replay our pending mutations on top of the newer
   * disk copy so dashboard edits are not lost.
   */
  async #flushGuild(guildId) {
    const state = this.dirty.get(guildId);
    if (!state) return;
    this.dirty.delete(guildId);
    if (state.timer) clearTimeout(state.timer);
    const release = await this.#acquireLock(guildId);
    try {
      let data = this.cache.get(guildId);
      if (!data) return;
      let diskMtime = 0;
      try {
        diskMtime = (await fsp.stat(this.fileFor(guildId))).mtimeMs;
      } catch {
        /* file missing; keep the in-memory copy */
      }
      if (diskMtime > (this.mtimes.get(guildId) || 0)) {
        try {
          const raw = await fsp.readFile(this.fileFor(guildId), 'utf8');
          const disk = migrateGuild(JSON.parse(raw), guildId);
          for (const op of state.ops) {
            try {
              await op(disk);
            } catch (err) {
              this.logger.debug('Could not replay a pending change onto newer data', err);
            }
          }
          disk.id = guildId;
          disk.updatedAt = Date.now();
          data = disk;
          this.cache.set(guildId, data);
        } catch (err) {
          this.logger.warn(`Could not merge external changes for guild ${guildId}`, err);
        }
      }
      await this.#persist(data);
    } finally {
      await release();
    }
  }

  async #acquireLock(guildId) {
    const lockDir = path.join(this.guildDir, `.${guildId}.lock`);
    const started = Date.now();
    for (;;) {
      try {
        await fsp.mkdir(lockDir);
        return async () => {
          await fsp.rm(lockDir, { recursive: true, force: true }).catch(() => {});
        };
      } catch (err) {
        if (err.code !== 'EEXIST') throw err;
        try {
          const stat = await fsp.stat(lockDir);
          if (Date.now() - stat.mtimeMs > 15000) {
            await fsp.rm(lockDir, { recursive: true, force: true }).catch(() => {});
            continue;
          }
        } catch {
          continue;
        }
        if (Date.now() - started > 8000) {
          throw new Error(`Timed out waiting for the data lock on guild ${guildId}`);
        }
        await sleep(40);
      }
    }
  }

  async #writeAtomic(file, contents) {
    await fsp.mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`;
    const handle = await fsp.open(tmp, 'w');
    try {
      await handle.writeFile(contents, 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
    for (let attempt = 0; ; attempt++) {
      try {
        await fsp.rename(tmp, file);
        return;
      } catch (err) {
        if (attempt >= 4) {
          await fsp.rm(tmp, { force: true }).catch(() => {});
          throw err;
        }
        await sleep(50);
      }
    }
  }

  async #persist(data) {
    const guildId = data.id;
    const json = JSON.stringify(data, null, 2);
    this.writing.add(guildId);
    try {
      await this.#writeAtomic(this.fileFor(guildId), json);
      this.#recordMtime(guildId, (await fsp.stat(this.fileFor(guildId))).mtimeMs);
      this.cache.set(guildId, data);
      try {
        this.#mirror(data);
      } catch (err) {
        this.logger.error(`SQLite mirror failed for guild ${guildId}; integrity job will repair`, err);
        this.recordAudit(guildId, 'mirror-error', String(err?.message || err));
      }
    } finally {
      this.writing.delete(guildId);
    }
    this.emit('changed', { guildId, source: 'local' });
  }

  #prepareStatements() {
    const db = this.db;
    this.stmt = {
      upsertGuild: db.prepare(`
        INSERT INTO guilds (id, name, data, hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET name = excluded.name, data = excluded.data, hash = excluded.hash, updated_at = excluded.updated_at
      `),
      delCases: db.prepare('DELETE FROM cases WHERE guild_id = ?'),
      insCase: db.prepare(`INSERT INTO cases (guild_id, id, user_id, moderator_id, action, reason, created_at, expires_at, active, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
      delUsers: db.prepare('DELETE FROM users WHERE guild_id = ?'),
      insUser: db.prepare('INSERT INTO users (guild_id, user_id, xp, level, balance, birthday, data) VALUES (?, ?, ?, ?, ?, ?, ?)'),
      upsertUser: db.prepare(`
        INSERT INTO users (guild_id, user_id, xp, level, balance, birthday, data) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(guild_id, user_id) DO UPDATE SET
          xp = excluded.xp, level = excluded.level, balance = excluded.balance,
          birthday = excluded.birthday, data = excluded.data
      `),
      delUser: db.prepare('DELETE FROM users WHERE guild_id = ? AND user_id = ?'),
      delReminders: db.prepare('DELETE FROM reminders WHERE guild_id = ?'),
      insReminder: db.prepare('INSERT INTO reminders (guild_id, id, user_id, channel_id, message, run_at, dm, status, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'),
      delJobs: db.prepare('DELETE FROM jobs WHERE guild_id = ?'),
      insJob: db.prepare('INSERT INTO jobs (guild_id, id, type, status, run_at, cron, payload, last_run, last_error, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'),
      delTickets: db.prepare('DELETE FROM tickets WHERE guild_id = ?'),
      insTicket: db.prepare('INSERT INTO tickets (guild_id, id, channel_id, user_id, status, claimed_by, created_at, closed_at, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'),
      delBackups: db.prepare('DELETE FROM backups WHERE guild_id = ?'),
      insBackup: db.prepare('INSERT INTO backups (guild_id, id, file, kind, size, created_at, created_by, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'),
      delStats: db.prepare('DELETE FROM stats_daily WHERE guild_id = ?'),
      insStat: db.prepare('INSERT INTO stats_daily (guild_id, day, messages, joins, leaves, voice_minutes, active_users) VALUES (?, ?, ?, ?, ?, ?, ?)'),
    };
  }

  #syncDomain(guildId, domain, rows) {
    if (domain === 'users') {
      this.#syncUsers(guildId, rows);
      return;
    }
    const snapshot = JSON.stringify(rows);
    const hash = sha256(snapshot);
    const perGuild = this.synced.get(guildId) || {};
    if (perGuild[domain] === hash) return;
    switch (domain) {
      case 'cases':
        this.stmt.delCases.run(guildId);
        for (const c of rows) {
          this.stmt.insCase.run(guildId, c.id, c.userId ?? null, c.moderatorId ?? null, c.action ?? null, c.reason ?? null, c.createdAt ?? null, c.expiresAt ?? null, c.active === false ? 0 : 1, JSON.stringify(c));
        }
        break;
      case 'users':
        this.stmt.delUsers.run(guildId);
        for (const u of rows) {
          this.stmt.insUser.run(guildId, u.id, u.xp ?? 0, u.level ?? 0, u.balance ?? 0, u.birthday ? `${u.birthday.month}-${u.birthday.day}` : null, JSON.stringify(u));
        }
        break;
      case 'reminders':
        this.stmt.delReminders.run(guildId);
        for (const r of rows) {
          this.stmt.insReminder.run(guildId, r.id, r.userId ?? null, r.channelId ?? null, r.message ?? null, r.runAt ?? null, r.dm ? 1 : 0, r.status || 'pending', JSON.stringify(r));
        }
        break;
      case 'jobs':
        this.stmt.delJobs.run(guildId);
        for (const j of rows) {
          this.stmt.insJob.run(guildId, j.id, j.type ?? null, j.status || 'pending', j.runAt ?? null, j.cron ?? null, JSON.stringify(j.payload ?? {}), j.lastRun ?? null, j.lastError ?? null, JSON.stringify(j));
        }
        break;
      case 'tickets':
        this.stmt.delTickets.run(guildId);
        for (const t of rows) {
          this.stmt.insTicket.run(guildId, t.id, t.channelId ?? null, t.userId ?? null, t.status ?? null, t.claimedBy ?? null, t.createdAt ?? null, t.closedAt ?? null, JSON.stringify(t));
        }
        break;
      case 'backups':
        this.stmt.delBackups.run(guildId);
        for (const b of rows) {
          this.stmt.insBackup.run(guildId, b.id, b.file ?? null, b.kind ?? null, b.size ?? null, b.createdAt ?? null, b.createdBy ?? null, JSON.stringify(b));
        }
        break;
      case 'stats':
        this.stmt.delStats.run(guildId);
        for (const s of rows) {
          this.stmt.insStat.run(guildId, s.day, s.messages ?? 0, s.joins ?? 0, s.leaves ?? 0, s.voiceMinutes ?? 0, s.activeUsers ?? 0);
        }
        break;
      default:
        return;
    }
    perGuild[domain] = hash;
    this.synced.set(guildId, perGuild);
  }

  /**
   * Mirror only the users whose stored JSON changed. Previously every write
   * deleted and re-inserted the whole users table, which is O(members) per
   * message on an active server.
   */
  #syncUsers(guildId, rows) {
    let seen = this.userHashes.get(guildId);
    if (!seen) {
      seen = new Map();
      this.userHashes.set(guildId, seen);
    }
    const present = new Set();
    const tx = this.db.transaction(() => {
      for (const u of rows) {
        present.add(u.id);
        const serialized = JSON.stringify(u);
        const hash = sha256(serialized);
        if (seen.get(u.id) === hash) continue;
        this.stmt.upsertUser.run(
          guildId,
          u.id,
          u.xp ?? 0,
          u.level ?? 0,
          u.balance ?? 0,
          u.birthday ? `${u.birthday.month}-${u.birthday.day}` : null,
          serialized,
        );
        seen.set(u.id, hash);
      }
      for (const id of seen.keys()) {
        if (present.has(id)) continue;
        this.stmt.delUser.run(guildId, id);
        seen.delete(id);
      }
    });
    tx();
  }

  #mirror(data) {
    const guildId = data.id;
    const canonical = JSON.stringify(data);
    const hash = sha256(canonical);
    const tx = this.db.transaction(() => {
      this.stmt.upsertGuild.run(guildId, data.name ?? null, canonical, hash, data.createdAt || Date.now(), data.updatedAt || Date.now());
      this.#syncDomain(guildId, 'cases', Object.values(data.data.cases || {}));
      this.#syncDomain(guildId, 'users', Object.values(data.data.users || {}));
      this.#syncDomain(guildId, 'reminders', data.data.reminders || []);
      this.#syncDomain(guildId, 'jobs', data.jobs || []);
      this.#syncDomain(guildId, 'tickets', Object.values(data.data.tickets || {}));
      this.#syncDomain(guildId, 'backups', data.data.backups || []);
      this.#syncDomain(guildId, 'stats', Object.entries(data.data.stats?.daily || {}).map(([day, s]) => ({ day, ...s })));
    });
    tx();
  }

  async #recover() {
    const rows = this.db.prepare('SELECT id, data, updated_at FROM guilds').all();
    const known = new Set();

    for (const row of rows) {
      known.add(row.id);
      const file = this.fileFor(row.id);
      let disk = null;
      let reason = null;
      let diskRaw = null;
      try {
        diskRaw = await fsp.readFile(file, 'utf8');
        disk = JSON.parse(diskRaw);
      } catch (err) {
        reason = err.code === 'ENOENT' ? 'missing-json' : 'unparsable-json';
      }

      if (!disk) {
        let restored;
        try {
          restored = migrateGuild(JSON.parse(row.data), row.id);
        } catch (err) {
          this.logger.error(`Both JSON and SQLite backup are corrupt for guild ${row.id}`, err);
          this.recordAudit(row.id, 'recovery-failed', 'JSON and SQLite both unreadable');
          continue;
        }
        await this.#writeAtomic(file, JSON.stringify(restored, null, 2));
        this.cache.set(row.id, restored);
        this.#recordMtime(row.id, (await fsp.stat(file)).mtimeMs);
        this.recoveryLog.push({ guildId: row.id, reason, at: Date.now() });
        if (this.recoveryLog.length > 200) this.recoveryLog = this.recoveryLog.slice(-200);
        this.logger.warn(`Recovered guild ${row.id} from SQLite (${reason})`);
        this.recordAudit(row.id, 'recovery', `Restored JSON from SQLite mirror (${reason})`);
        try {
          this.#mirror(restored);
        } catch (err) {
          this.logger.error('mirror after recovery failed', err);
        }
        continue;
      }

      let migrated = migrateGuild(disk, row.id);
      if (row.updated_at > (migrated.updatedAt || 0) + 2000) {
        try {
          const newer = migrateGuild(JSON.parse(row.data), row.id);
          await this.#writeAtomic(file, JSON.stringify(newer, null, 2));
          migrated = newer;
          this.recoveryLog.push({ guildId: row.id, reason: 'sqlite-newer', at: Date.now() });
          if (this.recoveryLog.length > 200) this.recoveryLog = this.recoveryLog.slice(-200);
          this.logger.warn(`SQLite mirror was newer than JSON for guild ${row.id}; restored it`);
          this.recordAudit(row.id, 'recovery', 'SQLite mirror was newer; JSON restored from mirror');
        } catch (err) {
          this.logger.warn(`Could not restore newer SQLite mirror for guild ${row.id}`, err);
        }
      }
      this.cache.set(row.id, migrated);
      this.#recordMtime(row.id, (await fsp.stat(file)).mtimeMs);
      try {
        this.#mirror(migrated);
      } catch (err) {
        this.logger.error(`Initial mirror failed for guild ${row.id}`, err);
      }
    }

    let files = [];
    try {
      files = await fsp.readdir(this.guildDir);
    } catch {
      /* empty */
    }
    for (const file of files) {
      if (!file.endsWith('.json')) continue;
      const guildId = file.slice(0, -5);
      if (known.has(guildId)) continue;
      const full = path.join(this.guildDir, file);
      try {
        const parsed = migrateGuild(JSON.parse(await fsp.readFile(full, 'utf8')), guildId);
        this.cache.set(guildId, parsed);
        this.#recordMtime(guildId, (await fsp.stat(full)).mtimeMs);
        this.#mirror(parsed);
        this.logger.info(`Imported guild ${guildId} from JSON into SQLite mirror`);
        this.recordAudit(guildId, 'import', 'JSON file imported into SQLite mirror');
      } catch (err) {
        const aside = `${full}.corrupt-${Date.now()}`;
        await fsp.rename(full, aside).catch(() => {});
        this.logger.error(`Guild JSON ${file} is corrupt and has no backup; moved to ${path.basename(aside)}`, err);
        this.recordAudit(guildId, 'corrupt', `Unreadable JSON moved to ${path.basename(aside)}`);
      }
    }

    if (this.recoveryLog.length) {
      this.logger.warn(`${this.recoveryLog.length} guild(s) recovered at startup`);
    }
    this.db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run('last_startup', String(Date.now()));
  }

  #startWatcher() {
    if (!this.watch) return;
    try {
      this.watcher = fs.watch(this.guildDir, { persistent: false }, (_event, filename) => {
        if (!filename || !filename.endsWith('.json')) return;
        const guildId = filename.slice(0, -5);
        clearTimeout(this.watchTimers.get(guildId));
        this.watchTimers.set(guildId, setTimeout(() => {
          if (this.writing.has(guildId) || this.dirty.has(guildId)) return;
          this.#loadFromDisk(guildId, 'watch');
        }, 250));
      });
      this.watcher.unref?.();
    } catch (err) {
      this.logger.warn('File watcher could not start; falling back to mtime checks', err);
    }
  }
}
