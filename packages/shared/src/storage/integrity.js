import fsp from 'node:fs/promises';
import { sha256 } from '../util/ids.js';

const TABLES = {
  cases: (data) => Object.keys(data.data.cases || {}).length,
  users: (data) => Object.keys(data.data.users || {}).length,
  reminders: (data) => (data.data.reminders || []).length,
  jobs: (data) => (data.jobs || []).length,
  tickets: (data) => Object.keys(data.data.tickets || {}).length,
  backups: (data) => (data.data.backups || []).length,
  stats_daily: (data) => Object.keys(data.data.stats?.daily || {}).length,
};

/**
 * Compare the JSON store with the SQLite mirror.
 *
 * JSON is the source of truth, so drift is repaired by re-mirroring it.
 * A missing/unreadable JSON file is repaired from SQLite. Every guild's
 * result is written to the `integrity` table and returned in the report.
 *
 * @param {import('./store.js').GuildStore} store
 * @param {{repair?: boolean}} options
 */
export async function runIntegrityCheck(store, { repair = true } = {}) {
  // Flush coalesced writes first, otherwise a healthy store can look drifted.
  if (typeof store.flushAll === 'function') await store.flushAll();
  const startedAt = Date.now();
  const report = {
    startedAt,
    finishedAt: null,
    guilds: 0,
    status: 'ok',
    repaired: 0,
    issues: [],
  };
  const ids = store.listGuildIds();

  for (const guildId of ids) {
    report.guilds++;
    const issues = [];
    let data = null;
    try {
      data = store.ensure(guildId);
    } catch (err) {
      issues.push(`cache-error:${err.message}`);
    }

    // 1. JSON file must exist and parse.
    let diskOk = false;
    try {
      JSON.parse(await fsp.readFile(store.fileFor(guildId), 'utf8'));
      diskOk = true;
    } catch {
      issues.push('json-missing-or-unreadable');
    }

    // 2. SQLite row must exist and match the JSON.
    const row = store.db.prepare('SELECT id, data, hash FROM guilds WHERE id = ?').get(guildId);
    if (!row) {
      issues.push('missing-sqlite-row');
    } else if (data) {
      const hash = sha256(JSON.stringify(data));
      if (hash !== row.hash) issues.push('hash-mismatch');
    }

    // 3. Normalized mirror tables must have the same row counts.
    if (row && data) {
      for (const [table, expectedFn] of Object.entries(TABLES)) {
        try {
          const actual = store.db.prepare(`SELECT COUNT(*) AS c FROM ${table} WHERE guild_id = ?`).get(guildId).c;
          const expected = expectedFn(data);
          if (actual !== expected) issues.push(`normalized-drift:${table}:json=${expected},sqlite=${actual}`);
        } catch {
          issues.push(`normalized-error:${table}`);
        }
      }
    }

    if (issues.length) {
      store.logger.warn(`Integrity drift for guild ${guildId}: ${issues.join(', ')}`);
      if (repair) {
        try {
          if (!diskOk) {
            // JSON is gone/corrupt: rebuild it from SQLite.
            await store.restoreFromBackup(guildId);
          } else {
            // JSON is authoritative: re-read it and rebuild the mirror.
            store.refresh(guildId);
            store.resync(guildId);
          }
          report.repaired++;
          store.recordAudit(guildId, 'integrity-repair', issues.join(', '));
        } catch (err) {
          store.logger.error(`Integrity repair failed for guild ${guildId}`, err);
          issues.push(`repair-failed:${err.message}`);
        }
      }
      for (const issue of issues) report.issues.push({ guildId, issue });
      store.setIntegrity(guildId, 'drift', { issues, repaired: repair });
    } else {
      store.setIntegrity(guildId, 'ok', null);
    }
  }

  report.finishedAt = Date.now();
  report.status = report.issues.length ? (repair ? 'repaired' : 'drift') : 'ok';
  store.lastIntegrity = report;
  store.db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run('last_integrity', String(report.finishedAt));
  return report;
}
