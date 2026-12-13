import test from 'node:test';
import assert from 'node:assert/strict';
import {
  APPEALABLE_ACTIONS,
  FEATURE_MAP,
  appealActionLabel,
  appealStatusLabel,
  defaultGuild,
  isAppealableAction,
  isOpenAppeal,
  publicAppeal,
} from '../src/index.js';

test('appeals and moderation DMs are registered features', () => {
  assert.ok(FEATURE_MAP.appeals, 'appeals feature should be registered');
  assert.equal(FEATURE_MAP.appeals.category, 'moderation');
  assert.deepEqual(FEATURE_MAP.appeals.commands, ['appeal']);
  assert.ok(FEATURE_MAP.appeals.settings.some((field) => field.key === 'maxOpenAppeals'));
  assert.ok(FEATURE_MAP.appeals.settings.some((field) => field.key === 'autoUnbanOnApprove'));

  assert.ok(FEATURE_MAP.modDm, 'moderation DM module should be registered');
  assert.equal(FEATURE_MAP.modDm.commands.length, 0);
  assert.ok(FEATURE_MAP.modDm.settings.some((field) => field.key === 'includeAppealLink'));
});

test('general-purpose modules ship disabled by default except AFK', () => {
  for (const key of ['afk', 'autoresponder', 'tempRoles', 'memberCounter']) {
    assert.ok(FEATURE_MAP[key], `${key} should be registered`);
  }
  assert.equal(FEATURE_MAP.afk.defaultEnabled, true);
  assert.equal(FEATURE_MAP.autoresponder.defaultEnabled, false);
  assert.equal(FEATURE_MAP.tempRoles.defaultEnabled, false);
  assert.equal(FEATURE_MAP.memberCounter.defaultEnabled, false);
});

test('default guild record includes the new data domains and flags', () => {
  const record = defaultGuild('123456789012345678');
  assert.deepEqual(record.data.appeals, { items: {}, counter: 0 });
  assert.deepEqual(record.data.afk, {});
  assert.deepEqual(record.data.autoresponders, []);
  assert.deepEqual(record.data.tempRoles, []);
  assert.deepEqual(record.data.memberCounter, {});
  assert.equal(record.features.appeals, true);
  assert.equal(record.features.modDm, true);
  assert.equal(record.features.afk, true);
});

test('only member-facing actions are appealable and toggles are honoured', () => {
  assert.deepEqual([...APPEALABLE_ACTIONS], ['warn', 'timeout', 'kick', 'ban']);
  for (const action of APPEALABLE_ACTIONS) {
    assert.equal(isAppealableAction(action, {}), true, `${action} should be appealable by default`);
  }
  assert.equal(isAppealableAction('ban', { allowBanAppeals: false }), false);
  assert.equal(isAppealableAction('warn', { allowWarnAppeals: false }), false);
  assert.equal(isAppealableAction('purge', {}), false);
  assert.equal(isAppealableAction('security-kick', {}), false);
});

test('publicAppeal hides moderator identity and internal fields', () => {
  const appeal = {
    id: 'appeal-3',
    number: 3,
    userId: '123456789012345678',
    decidedBy: '987654321098765432',
    caseId: 'case-9',
    caseNumber: 9,
    action: 'ban',
    caseReason: 'Spam',
    text: 'I was not spamming.',
    status: 'pending',
    createdAt: 1,
    updatedAt: 2,
    moderatorId: 'secret',
  };
  const view = publicAppeal(appeal);
  assert.equal(view.id, 'appeal-3');
  assert.equal(view.number, 3);
  assert.equal(view.status, 'pending');
  assert.equal(view.userId, undefined);
  assert.equal(view.decidedBy, undefined);
  assert.equal(view.moderatorId, undefined);
  assert.equal(isOpenAppeal(appeal), true);
  assert.equal(isOpenAppeal({ status: 'approved' }), false);
});

test('appeal labels are human readable', () => {
  assert.equal(appealActionLabel('ban'), 'Ban');
  assert.equal(appealActionLabel('timeout'), 'Timeout');
  assert.equal(appealStatusLabel('pending'), 'Pending review');
  assert.equal(appealStatusLabel('expired'), 'Expired');
  assert.equal(appealActionLabel('mystery'), 'mystery');
});
