import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  GuildStore,
  runIntegrityCheck,
  ensureUser,
  FEATURE_MAP,
} from '../src/index.js';

const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'orbit-store-'));
const silent = { debug() {}, info() {}, warn() {}, error() {} };
const store = new GuildStore({
  dataDir: root,
  logger: silent,
  watch: false,
});
await store.init();

after(async () => {
  await store.close();
  await fsp.rm(root, { recursive: true, force: true });
});

const guildId = '123456789012345678';

test('ensure() creates a migrated default record', () => {
  const record = store.ensure(guildId);
  assert.equal(record.id, guildId);
  assert.ok(Object.keys(record.features).length >= 30);
  assert.ok(Array.isArray(record.jobs));
  assert.ok(record.settings && typeof record.settings === 'object');
  assert.ok(record.data.users && typeof record.data.users === 'object');
});

test('clan defaults include ranks, medals and the clan command', () => {
  const record = store.ensure(guildId);
  assert.ok(FEATURE_MAP.clan, 'clan feature should be registered');
  assert.deepEqual(FEATURE_MAP.clan.commands, ['clan']);
  assert.ok(record.data.clan, 'clan data domain should exist');
  assert.ok(Array.isArray(record.data.clan.ranks));
  assert.ok(record.data.clan.ranks.length >= 3);
  assert.ok(record.data.clan.ranks.every((rank) => rank.id && rank.name));
  assert.ok(Array.isArray(record.data.clan.medals));
  assert.ok(record.data.clan.medals.length >= 1);
  assert.equal(typeof record.data.clan.members, 'object');
});

test('setFeature() and updateSettings() persist to JSON', async () => {
  await store.setFeature(guildId, 'giveaways', false);
  assert.equal(store.isEnabled(guildId, 'giveaways'), false);

  const welcomeField = FEATURE_MAP.welcome.settings[0];
  assert.ok(welcomeField, 'welcome should expose at least one setting');
  await store.updateSettings(guildId, 'welcome', { [welcomeField.key]: 'Hello!' });
  assert.equal(store.setting(guildId, 'welcome', welcomeField.key), 'Hello!');

  const raw = JSON.parse(fs.readFileSync(store.fileFor(guildId), 'utf8'));
  assert.equal(raw.features.giveaways, false);
  assert.equal(raw.settings.welcome[welcomeField.key], 'Hello!');
});

test('updateSettings() rejects unknown keys and features', () => {
  assert.throws(() => store.updateSettings(guildId, 'welcome', { nope: 1 }), /Unknown setting/);
  assert.throws(() => store.updateSettings(guildId, 'notAFeature', { x: 1 }), /Unknown feature/);
});

test('SQLite mirror receives guild, user, case and job rows', async () => {
  await store.mutate(guildId, (data) => {
    const user = ensureUser(data, '987654321098765432');
    user.level = 7;
    user.balance = 250;
    data.data.cases['case_1'] = { id: 'case_1', type: 'warn', userId: user.id };
    data.data.stats.daily['2026-01-01'] = { messages: 5, joins: 1, leaves: 0 };
  });
  const job = await store.addJob(guildId, { type: 'backup_create', payload: { kind: 'manual' } });
  assert.equal(job.status, 'pending');

  const guildRow = store.db.prepare('SELECT * FROM guilds WHERE id = ?').get(guildId);
  assert.ok(guildRow, 'guilds mirror row should exist');
  assert.ok(guildRow.hash, 'guilds mirror should store a content hash');

  const userRow = store.db.prepare('SELECT * FROM users WHERE guild_id = ? AND user_id = ?').get(guildId, '987654321098765432');
  assert.ok(userRow, 'users mirror row should exist');
  assert.equal(
    store.db.prepare('SELECT COUNT(*) AS c FROM cases WHERE guild_id = ?').get(guildId).c,
    1,
  );
  assert.equal(
    store.db.prepare('SELECT COUNT(*) AS c FROM jobs WHERE guild_id = ?').get(guildId).c,
    1,
  );
  assert.equal(
    store.db.prepare('SELECT COUNT(*) AS c FROM stats_daily WHERE guild_id = ?').get(guildId).c,
    1,
  );
});

test('jobs can be removed again', async () => {
  const before = store.ensure(guildId).jobs.length;
  const job = await store.addJob(guildId, { type: 'reminder_deliver', payload: {} });
  assert.equal(store.ensure(guildId).jobs.length, before + 1);
  await store.removeJob(guildId, job.id);
  assert.equal(store.ensure(guildId).jobs.length, before);
});

test('integrity check reports ok on a healthy store', async () => {
  const report = await runIntegrityCheck(store, { repair: false });
  assert.equal(report.status, 'ok', JSON.stringify(report.issues));
  assert.equal(report.guilds, 1);
  assert.equal(store.getIntegrity(guildId).status, 'ok');
});

test('corrupt JSON is recovered from the SQLite mirror', async () => {
  const file = store.fileFor(guildId);
  await fsp.writeFile(file, '{ this is not valid json', 'utf8');
  store.cache.delete(guildId);

  await store.restoreFromBackup(guildId);

  const restored = store.ensure(guildId);
  assert.equal(restored.features.giveaways, false);
  assert.equal(restored.data.users['987654321098765432'].level, 7);
  assert.equal(restored.data.users['987654321098765432'].balance, 250);

  const parsed = JSON.parse(await fsp.readFile(file, 'utf8'));
  assert.equal(parsed.id, guildId);
  const postRecovery = await runIntegrityCheck(store, { repair: false });
  assert.equal(postRecovery.status, 'ok', JSON.stringify(postRecovery.issues));
});

test('deleteUser() purges only that member', async () => {
  await store.mutate(guildId, (data) => {
    ensureUser(data, '111111111111111111');
  });
  await store.deleteUser(guildId, '987654321098765432');
  const record = store.ensure(guildId);
  assert.equal(record.data.users['987654321098765432'], undefined);
  assert.ok(record.data.users['111111111111111111']);
  assert.equal(
    store.db.prepare('SELECT COUNT(*) AS c FROM users WHERE guild_id = ?').get(guildId).c,
    1,
  );
});

test('exportGuild() returns a full snapshot copy', () => {
  const exported = store.exportGuild(guildId);
  assert.equal(exported.guild.id, guildId);
  assert.ok(exported.exportedAt);
  assert.ok(exported.schemaVersion >= 1);
  exported.guild.features.giveaways = true;
  assert.equal(store.ensure(guildId).features.giveaways, false, 'export must be a deep copy');
});

test('hot mutations are batched into one flush and the mirror stays incremental', async () => {
  const id = '222222222222222222';
  await store.setFeature(id, 'levels', true); // immediate write creates the file
  const file = store.fileFor(id);
  const before = fs.readFileSync(file, 'utf8');

  for (let i = 0; i < 50; i++) {
    await store.mutate(id, (data) => {
      ensureUser(data, '333333333333333333').xp += 1;
    });
  }

  // Nothing hit the disk yet, but the in-memory value is already correct.
  assert.equal(fs.readFileSync(file, 'utf8'), before);
  assert.equal(store.ensure(id).data.users['333333333333333333'].xp, 50);

  await store.flush(id);
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(raw.data.users['333333333333333333'].xp, 50);
  const row = store.db.prepare('SELECT xp FROM users WHERE guild_id = ? AND user_id = ?').get(id, '333333333333333333');
  assert.equal(row.xp, 50);

  await store.deleteGuild(id);
});

test('a flush merges pending mutations over a newer external write', async () => {
  const id = '444444444444444444';
  await store.setFeature(id, 'welcome', true); // immediate write + mtime baseline
  await store.mutate(id, (data) => {
    ensureUser(data, '555555555555555555').xp = 10;
  });

  // Simulate the dashboard saving settings while the bot has unsaved changes.
  const file = store.fileFor(id);
  const disk = JSON.parse(fs.readFileSync(file, 'utf8'));
  disk.settings.welcome.welcomeMessage = 'saved by the dashboard';
  await fsp.writeFile(file, JSON.stringify(disk, null, 2), 'utf8');

  await store.flush(id);
  const merged = store.ensure(id);
  assert.equal(merged.settings.welcome.welcomeMessage, 'saved by the dashboard');
  assert.equal(merged.data.users['555555555555555555'].xp, 10);

  await store.deleteGuild(id);
});

test('deleteGuild() removes JSON and every SQLite row', async () => {
  await store.deleteGuild(guildId);
  assert.equal(fs.existsSync(store.fileFor(guildId)), false);
  assert.equal(store.db.prepare('SELECT COUNT(*) AS c FROM guilds WHERE id = ?').get(guildId).c, 0);
  for (const table of ['users', 'cases', 'jobs', 'stats_daily']) {
    assert.equal(
      store.db.prepare(`SELECT COUNT(*) AS c FROM ${table} WHERE guild_id = ?`).get(guildId).c,
      0,
      `${table} should be empty`,
    );
  }
  assert.equal(store.exists(guildId), false);
});
