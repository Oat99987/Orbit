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
      appeals: { items: {}, counter: 0 },
      users: {},
      afk: {},
      autoresponders: [],
      tempRoles: [],
      memberCounter: {},
      security: { lockdown: false, lockedChannels: [] },
      raidProtection: {
        active: false,
        activeUntil: null,
        triggeredAt: null,
        totalRaids: 0,
        lockdownChannels: [],
        recentBlocks: [],
      },
      honeypot: { triggers: 0, recent: [] },
      quarantine: { members: {} },
      arrest: { members: {} },
      hardmute: { members: {} },
      joinGates: { pending: {} },
      border: { counter: 0, applications: {}, cooldowns: {}, active: {} },
      verify: {},
      reactionRoles: [],
      info: {},
      invites: { counts: {}, joined: [] },
      levels: { roleRewards: [] },
      achievements: { definitions: [] },
      clan: {
        name: null,
        motto: '',
        xp: 0,
        points: 0,
        weeklyPoints: 0,
        weekKey: null,
        // Spendable pool fed by a share of earned points and war/quest rewards.
        treasury: 0,
        event: null,
        war: null,
        wars: [],
        quests: [],
        questHistory: [],
        perks: {},
        history: [],
        weeks: [],
        members: {},
        promotions: [],
        ledger: [],
        // Every rank can grant a Discord role. Members are promoted when both
        // the XP and points thresholds are met (unless autoPromote is off).
        ranks: [
          { id: 'rank_recruit', name: 'Recruit', order: 0, roleId: null, minXp: 0, minPoints: 0, color: '#94A3B8', description: 'Fresh blood. Welcome to the clan.' },
          { id: 'rank_member', name: 'Member', order: 1, roleId: null, minXp: 500, minPoints: 100, color: '#22D3EE', description: 'A trusted full member.' },
          { id: 'rank_veteran', name: 'Veteran', order: 2, roleId: null, minXp: 2500, minPoints: 500, color: '#8B5CF6', description: 'Proven in battle and in chat.' },
          { id: 'rank_officer', name: 'Officer', order: 3, roleId: null, minXp: 8000, minPoints: 2000, color: '#F59E0B', description: 'Leads the roster and keeps the peace.' },
          { id: 'rank_commander', name: 'Commander', order: 4, roleId: null, minXp: 20000, minPoints: 6000, color: '#EF4444', description: 'The tip of the spear.' },
        ],
        // Medals can be awarded manually or automatically when an activity
        // threshold is crossed. `autoRule` is `{ type, threshold }` or null.
        medals: [
          { id: 'medal_founding', name: 'Founding Member', icon: '🎖️', description: 'Was here before the banners were raised.', roleId: null, autoRule: null },
          { id: 'medal_war', name: 'War Hero', icon: '⚔️', description: 'Carried the clan through a war.', roleId: null, autoRule: null },
          { id: 'medal_contributor', name: 'Top Contributor', icon: '💎', description: 'Reached 1,000 clan points.', roleId: null, autoRule: { type: 'points', threshold: 1000 } },
          { id: 'medal_voice', name: 'Voice Veteran', icon: '🎙️', description: 'Spent 10 hours in clan voice.', roleId: null, autoRule: { type: 'voiceMinutes', threshold: 600 } },
          { id: 'medal_streak', name: 'Streak Keeper', icon: '🔥', description: 'Sent 1,000 messages for the clan.', roleId: null, autoRule: { type: 'messages', threshold: 1000 } },
        ],
      },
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
      botProfile: {
        avatar: null,
        banner: null,
        nickname: '',
        bio: '',
        updatedAt: null,
        updatedBy: null,
        appliedAt: null,
        lastError: null,
      },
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

  // Preserve pre-split servers that configured goodbye inside the welcome module.
  const rawGoodbye = isPlainObject(raw.settings?.goodbye) ? raw.settings.goodbye : null;
  const legacyWelcome = data.settings.welcome || {};
  if (!rawGoodbye?.channelId && legacyWelcome.goodbyeChannelId) {
    data.settings.goodbye.channelId = legacyWelcome.goodbyeChannelId;
    if (!rawGoodbye?.message && legacyWelcome.goodbyeMessage) {
      data.settings.goodbye.message = legacyWelcome.goodbyeMessage;
    }
    if (rawGoodbye?.enabled === undefined && legacyWelcome.goodbyeEnabled === false) {
      data.settings.goodbye.enabled = false;
    }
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
  guild.jobs = (guild.jobs || []).filter((j) => j.payload?.userId !== userId);
  for (const domain of ['quarantine', 'arrest', 'hardmute', 'joinGates']) {
    if (guild.data[domain]?.members?.[userId]) delete guild.data[domain].members[userId];
    if (guild.data[domain]?.pending?.[userId]) delete guild.data[domain].pending[userId];
  }
  for (const [id, application] of Object.entries(guild.data.border?.applications || {})) {
    if (application.userId === userId) delete guild.data.border.applications[id];
  }
  if (guild.data.border?.cooldowns) delete guild.data.border.cooldowns[userId];
  if (guild.data.border?.active) delete guild.data.border.active[userId];
  if (guild.data.honeypot?.recent) {
    guild.data.honeypot.recent = guild.data.honeypot.recent.filter((entry) => entry.userId !== userId);
  }
  for (const [id, rec] of Object.entries(guild.data.polls || {})) {
    if (rec.votes) delete rec.votes[userId];
  }
  return guild;
}
