import test from 'node:test';
import assert from 'node:assert/strict';
import { FEATURE_MAP, defaultGuild } from '../src/index.js';

test('Bot Profile is a registered dashboard-only feature', () => {
  assert.ok(FEATURE_MAP.botProfile, 'botProfile should be registered');
  assert.equal(FEATURE_MAP.botProfile.category, 'automation');
  assert.deepEqual(FEATURE_MAP.botProfile.commands, []);
  for (const key of ['allowAvatar', 'allowBanner', 'allowNickname', 'allowBio']) {
    assert.ok(FEATURE_MAP.botProfile.settings.some((field) => field.key === key), `${key} should exist`);
  }
});

test('new guilds get an empty bot profile record', () => {
  const record = defaultGuild('123456789012345678');
  assert.deepEqual(record.data.botProfile, {
    avatar: null,
    banner: null,
    nickname: '',
    bio: '',
    updatedAt: null,
    updatedBy: null,
    appliedAt: null,
    lastError: null,
  });
  assert.equal(record.features.botProfile, true);
});
