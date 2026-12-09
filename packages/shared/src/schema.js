import { FEATURES, FEATURE_KEYS, allDefaultSettings, defaultFeatureFlags } from './features.js';

export const SCHEMA_VERSION = 1;

export const emptyStats = () => ({
  totals: { messages: 0, joins: 0, leaves: 0, voiceMinutes: 0, commands: 0 },
  daily: {},
  hours: Object.fromEntries(Array.from({ length: 24 }, (_, i) => [String(i), 0])),
  channels: {},
  users: {},
});

/**
 * The complete per-guild record. One of these is stored as
 * `data/guilds/<guildId>.json` and mirrored into SQLite.
 *
 * @param {string} guildId
 * @returns {object}
 */
export function defaultGuild(guildId) {
  const now = Date.now();
  return {
    schemaVersion: SCHEMA_VERSION,
    id: guildId,
    name: null,
    createdAt: now,
    updatedAt: now,
    features: defaultFeatureFlags(),
    settings: allDefaultSettings(),
    permissions: {
      adminRoleIds: [],
      adminUserIds: [],
      // commandName -> { allowedRoles, deniedRoles, allowedChannels, cooldownSeconds }
      commandOverrides: {},
      // channelId -> { disabledCommands: [], cooldowns: {} }
      channelOverrides: {},
    },
    counters: {
      cases: 0,
      tickets: 0,
      polls: 0,
      suggestions: 0,
      giveaways: 0,
      reminders: 0,
      backups: 0,
    },
    data: {
      cases: {},
      users: {},
      security: { lockdown: false, lockedChannels: [] },
      verify: {},
      reactionRoles: [],
      info: {},
      invites: { counts: {}, joined: [] },
      levels: { roleRewards: [] },
      achievements: { definitions: [] },
      starboard: { entries: {} },
      economy: { shop: [] },
      polls: {},
      giveaways: {},
      birthdays: { lastRunDay: null, roleMembers: [] },
      suggestions: {},
      tickets: {},
      forms: [],
      formResponses: [],
      tempVoice: {},
      automations: [],
      customCommands: [],
      embedTemplates: [],
      embedStudioTemplates: [],
      sticky: {},
      tags: {},
      reminders: [],
      stats: emptyStats(),
      backups: [],
      emojis: [],
    },
    // Persisted scheduled work (reminders, giveaways, polls, dashboard actions).
    // Rehydrated on startup by the bot's scheduler.
    jobs: [],
  };
}

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Recursively fill in keys that are missing in `target`, without overwriting. */
function fillDefaults(target, defaults) {
  for (const [key, value] of Object.entries(defaults)) {
    if (target[key] === undefined) {
      target[key] = structuredClone(value);
    } else if (isPlainObject(value) && isPlainObject(target[key])) {
      fillDefaults(target[key], value);
    }
  }
  return target;
}

/**
 * Migrate an on-disk guild record to the current schema.
 * Safe to run on every load: new features/settings are added with defaults,
 * existing values are never overwritten.
 */
export function migrateGuild(raw, guildId) {
  const base = defaultGuild(guildId || raw?.id || 'unknown');
  if (!isPlainObject(raw)) return base;

  const data = { ...base, ...raw };
  data.schemaVersion = SCHEMA_VERSION;
  data.id = guildId || raw.id;
  data.createdAt = raw.createdAt || base.createdAt;
  data.updatedAt = raw.updatedAt || base.updatedAt;

  // Feature flags: keep known values, add new keys.
  data.features = { ...base.features, ...(isPlainObject(raw.features) ? raw.features : {}) };
  for (const key of FEATURE_KEYS) {
    if (typeof data.features[key] !== 'boolean') data.features[key] = base.features[key];
  }

  // Settings: merge per feature, add new fields.
  data.settings = isPlainObject(raw.settings) ? raw.settings : {};
  for (const feature of FEATURES) {
    data.settings[feature.key] = fillDefaults(
      isPlainObject(data.settings[feature.key]) ? data.settings[feature.key] : {},
      base.settings[feature.key],
    );
  }

  data.permissions = fillDefaults(
    isPlainObject(raw.permissions) ? raw.permissions : {},
    base.permissions,
  );
  data.counters = fillDefaults(isPlainObject(raw.counters) ? raw.counters : {}, base.counters);

  // Data domains: fill any missing domain, but keep unknown extra domains.
  data.data = isPlainObject(raw.data) ? raw.data : {};
  data.data = fillDefaults(data.data, base.data);

  // Counters may be missing for guilds created before a feature existed.
  for (const key of Object.keys(base.counters)) {
    if (typeof data.counters[key] !== 'number') data.counters[key] = base.counters[key];
  }

  if (!Array.isArray(data.jobs)) data.jobs = [];
  return data;
}

/**
 * Lazily create and return the per-user record stored at
 * `guild.data.users[userId]`. All personal data lives here so it can be
 * exported or deleted by user ID.
 */
export function ensureUser(guild, userId) {
  const users = guild.data.users;
  let user = users[userId];
  if (!user) {
    user = {
      id: userId,
      xp: 0,
      level: 0,
      messages: 0,
      voiceMinutes: 0,
      balance: 0,
      lastDaily: 0,
      dailyStreak: 0,
      lastWork: 0,
      lastMessageXp: 0,
      lastActiveDay: null,
      birthday: null, // { month: 1-12, day: 1-31 }
      inventory: {},
      achievements: [],
      createdAt: Date.now(),
    };
    users[userId] = user;
  }
  // Backfill records written by older versions.
  for (const [key, value] of Object.entries({
    xp: 0, level: 0, messages: 0, voiceMinutes: 0, balance: 0,
    lastDaily: 0, dailyStreak: 0, lastWork: 0, lastMessageXp: 0,
    lastActiveDay: null, birthday: null, achievements: [],
  })) {
    if (user[key] === undefined) user[key] = structuredClone(value);
  }
  if (!isPlainObject(user.inventory)) user.inventory = {};
  if (!Array.isArray(user.achievements)) user.achievements = [];
  return user;
}

/** Remove all personal data for a single user inside one guild. */
export function purgeUser(guild, userId) {
  delete guild.data.users[userId];
  for (const [caseId, entry] of Object.entries(guild.data.cases)) {
    if (entry.userId === userId || entry.moderatorId === userId) delete guild.data.cases[caseId];
  }
  guild.data.invites.joined = (guild.data.invites.joined || []).filter((j) => j.userId !== userId && j.inviterId !== userId);
  guild.data.reminders = (guild.data.reminders || []).filter((r) => r.userId !== userId);
  guild.data.suggestions = Object.fromEntries(
    Object.entries(guild.data.suggestions || {}).filter(([, s]) => s.userId !== userId),
  );
  guild.data.formResponses = (guild.data.formResponses || []).filter((r) => r.userId !== userId);
  guild.data.jobs = (guild.data.jobs || []).filter((j) => j.payload?.userId !== userId);
  for (const [id, rec] of Object.entries(guild.data.polls || {})) {
    if (rec.votes) delete rec.votes[userId];
  }
  return guild;
}
