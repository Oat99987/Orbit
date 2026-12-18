import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FEATURE_MAP,
  FEATURES,
  defaultGuild,
  migrateGuild,
  purgeUser,
  renderInfoCard,
} from '../src/index.js';
import { sanitizeStudioPayload } from '../../../dashboard/src/lib/embed-studio.js';
import { parseBorderQuestions } from '../../../bot/src/modules/border.js';
import { gateState } from '../../../bot/src/modules/joinGates.js';
import { buildEmbedV2Container } from '../../../bot/src/utils/embedV2.js';
import { pruneOlderThan, pruneWindows } from '../../../bot/src/utils/memory.js';

const NEW_FEATURES = [
  'honeypot',
  'quarantine',
  'arrest',
  'hardmute',
  'raidProtection',
  'joinGates',
  'goodbye',
  'border',
];

test('new feature modules are registered with settings', () => {
  for (const key of NEW_FEATURES) {
    const feature = FEATURE_MAP[key];
    assert.ok(feature, `${key} should be registered`);
    assert.ok(feature.settings.length > 0, `${key} should have settings`);
    assert.ok(feature.description, `${key} should have a description`);
  }
  assert.equal(FEATURES.length, 53);
  assert.ok(FEATURE_MAP.welcome.settings.some((s) => s.key === 'style'));
  assert.ok(FEATURE_MAP.infoChannel.settings.some((s) => s.key === 'style'));
  assert.ok(FEATURE_MAP.embedStudio.settings.some((s) => s.key === 'useComponentsV2'));
});

test('guild defaults include new data domains and migrate older records', () => {
  const record = defaultGuild('123456789012345678');
  assert.ok(record.data.honeypot && typeof record.data.honeypot.triggers === 'number');
  assert.ok(record.data.quarantine.members);
  assert.ok(record.data.arrest.members);
  assert.ok(record.data.hardmute.members);
  assert.ok(record.data.joinGates.pending);
  assert.ok(record.data.border.applications);
  assert.equal(record.data.raidProtection.active, false);

  const migrated = migrateGuild({ id: '123456789012345678', data: { cases: {} } }, '123456789012345678');
  assert.deepEqual(migrated.data.joinGates.pending, {});
  assert.deepEqual(migrated.data.border.applications, {});
  assert.equal(migrated.data.raidProtection.active, false);
});

test('purgeUser clears detention, gate, border and honeypot records for one user', () => {
  const record = defaultGuild('123456789012345678');
  const userId = '111111111111111111';
  record.data.quarantine.members[userId] = { userId };
  record.data.arrest.members[userId] = { userId };
  record.data.hardmute.members[userId] = { userId };
  record.data.joinGates.pending[userId] = { userId };
  record.data.border.active[userId] = 'border_1';
  record.data.border.applications.border_1 = { id: 'border_1', userId };
  record.data.border.cooldowns[userId] = Date.now() + 1000;
  record.data.honeypot.recent = [{ userId }, { userId: '222222222222222222' }];
  record.jobs.push({ id: 'j1', payload: { userId } }, { id: 'j2', payload: { userId: '222222222222222222' } });

  purgeUser(record, userId);

  assert.equal(record.data.quarantine.members[userId], undefined);
  assert.equal(record.data.arrest.members[userId], undefined);
  assert.equal(record.data.hardmute.members[userId], undefined);
  assert.equal(record.data.joinGates.pending[userId], undefined);
  assert.equal(record.data.border.active[userId], undefined);
  assert.equal(record.data.border.applications.border_1, undefined);
  assert.equal(record.data.border.cooldowns[userId], undefined);
  assert.deepEqual(record.data.honeypot.recent.map((entry) => entry.userId), ['222222222222222222']);
  assert.deepEqual(record.jobs.map((job) => job.id), ['j2']);
});

test('embed studio sanitizer preserves the per-message Components V2 flag', () => {
  const on = sanitizeStudioPayload({ content: 'Hello', embeds: [], componentsV2: true });
  assert.equal(on.componentsV2, true);
  const off = sanitizeStudioPayload({ content: 'Hello', embeds: [], componentsV2: false });
  assert.equal(off.componentsV2, false);
  const omitted = sanitizeStudioPayload({ content: 'Hello', embeds: [], componentsV2: 'yes' });
  assert.equal('componentsV2' in omitted, false);
});

test('Components V2 container converts content and embeds into valid components', () => {
  const box = buildEmbedV2Container({
    content: 'Announcement',
    embeds: [{ title: 'Patch notes', description: 'New features', color: '#22D3EE', fields: [{ name: 'Fixes', value: 'Bugs' }] }],
  });
  const json = box.toJSON();
  assert.equal(json.type, 17);
  assert.equal(json.components[0].type, 10);
  assert.ok(JSON.stringify(json).includes('Patch notes'));
});

test('border questions parse one per line and are capped at ten', () => {
  assert.deepEqual(parseBorderQuestions('One\n\nTwo\r\nThree'), ['One', 'Two', 'Three']);
  const many = Array.from({ length: 15 }, (_, index) => `Q${index + 1}`).join('\n');
  assert.equal(parseBorderQuestions(many).length, 10);
});

test('join gate state initialises pending storage on demand', () => {
  const record = { data: {} };
  const state = gateState(record);
  assert.deepEqual(state.pending, {});
  assert.equal(gateState(record), state);
});

test('in-memory pruning helpers drop stale entries only', () => {
  const now = 1_000_000;
  const timestamps = new Map([
    ['fresh', now - 1000],
    ['stale', now - 120000],
  ]);
  assert.equal(pruneOlderThan(timestamps, now - 60000), 1);
  assert.deepEqual([...timestamps.keys()], ['fresh']);

  const windows = new Map([
    ['active', [now - 5000, now - 1000]],
    ['old', [now - 90000, now - 70000]],
    ['empty', []],
  ]);
  assert.equal(pruneWindows(windows, now - 60000), 2);
  assert.deepEqual([...windows.keys()], ['active']);
});

test('renderInfoCard generates a PNG banner from SVG', async () => {
  const buffer = await renderInfoCard({
    title: 'Server Info',
    subtitle: 'Welcome',
    guildName: 'Orbit',
    content: 'Rules and links',
    accent: '#22D3EE',
    background: '#0F172A',
  });
  assert.ok(Buffer.isBuffer(buffer));
  assert.deepEqual([...buffer.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
});
