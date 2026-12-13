/**
 * Shared clan engine.
 *
 * The clan record lives at `guild.data.clan` and is read by both the bot and
 * the dashboard. Everything in this file is pure (or mutates the passed clan
 * record in place) so it can be unit-tested without Discord or storage.
 *
 * Concepts:
 *  - ranks      ordered progression gated by clan XP + points
 *  - medals     manual or threshold rewards, optionally tied to a Discord role
 *  - streaks    consecutive active days, feeding an XP/point multiplier
 *  - treasury   a share of earned points, spent on timed clan-wide perks
 *  - quests     rotating weekly team goals with a reward
 *  - wars       timed score pushes with per-member contributions and rewards
 *  - history    daily snapshots + weekly recaps for the dashboard analytics
 */

import { dayKey } from './util/time.js';
import { levelFromXp, levelProgress } from './util/levels.js';

export const MAX_CLAN_HISTORY = 30;
export const MAX_CLAN_WEEKS = 12;
export const MAX_CLAN_WARS = 20;
export const MAX_CLAN_QUEST_HISTORY = 40;
export const MAX_CLAN_MEMBER_HISTORY = 50;
export const MAX_CLAN_LOG = 250;

export const CLAN_WAR_DEFAULT_TARGET = 3000;
export const CLAN_WAR_DEFAULT_HOURS = 72;

const asNumber = (value, fallback = 0) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};
const nonNegative = (value, fallback = 0) => Math.max(0, asNumber(value, fallback));
const whole = (value, fallback = 0) => Math.trunc(asNumber(value, fallback));
const trim = (list, max) => {
  if (Array.isArray(list) && list.length > max) list.splice(0, list.length - max);
};

/** ISO week key such as `2026-W50`, used for weekly resets and quest ids. */
export function isoWeekKey(ts = Date.now()) {
  const d = new Date(ts);
  const utc = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const week = Math.ceil((((utc - yearStart) / 86400000) + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

// ── ranks ────────────────────────────────────────────────────────────────

export function sortedRanks(clan = {}) {
  return [...(clan.ranks || [])].sort((a, b) => (
    (Number(a.order) || 0) - (Number(b.order) || 0)
    || (Number(a.minXp) || 0) - (Number(b.minXp) || 0)
  ));
}

export function rankForId(clan = {}, rankId) {
  if (!rankId) return null;
  return (clan.ranks || []).find((rank) => rank.id === rankId) || null;
}

export function rankByName(clan = {}, name) {
  const needle = String(name || '').trim().toLowerCase();
  if (!needle) return null;
  return (clan.ranks || []).find((rank) => (
    String(rank.id).toLowerCase() === needle || String(rank.name).toLowerCase() === needle
  )) || null;
}

export function medalByName(clan = {}, name) {
  const needle = String(name || '').trim().toLowerCase();
  if (!needle) return null;
  return (clan.medals || []).find((medal) => (
    String(medal.id).toLowerCase() === needle || String(medal.name).toLowerCase() === needle
  )) || null;
}

/** Highest rank whose XP *and* point floors are met. */
export function rankForMember(clan = {}, member = {}) {
  const ranks = sortedRanks(clan);
  let best = ranks[0] || null;
  for (const rank of ranks) {
    if ((member.xp || 0) >= (Number(rank.minXp) || 0)
      && (member.points || 0) >= (Number(rank.minPoints) || 0)
      && (!best || (Number(rank.order) || 0) >= (Number(best.order) || 0))) {
      best = rank;
    }
  }
  return best;
}

/** The next rank after the member's current one, regardless of thresholds. */
export function nextRankFor(clan = {}, member = {}) {
  const ranks = sortedRanks(clan);
  const current = rankForId(clan, member?.rankId);
  if (!current) return ranks[0] || null;
  return ranks.find((rank) => (Number(rank.order) || 0) > (Number(current.order) || 0)) || null;
}

// ── perks ────────────────────────────────────────────────────────────────

export const CLAN_PERKS = Object.freeze([
  {
    key: 'xp',
    name: 'XP Surge',
    icon: '⚡',
    description: 'Extra clan XP from every message and voice minute.',
    bonusPerLevel: 0.1,
    maxLevel: 5,
    baseCost: 400,
    durationHours: 168,
  },
  {
    key: 'points',
    name: 'Point Harvest',
    icon: '💎',
    description: 'Extra clan points from every eligible message.',
    bonusPerLevel: 0.1,
    maxLevel: 5,
    baseCost: 500,
    durationHours: 168,
  },
  {
    key: 'voice',
    name: 'Voice Rally',
    icon: '🎙️',
    description: 'Extra clan XP for every active voice minute.',
    bonusPerLevel: 0.2,
    maxLevel: 3,
    baseCost: 350,
    durationHours: 168,
  },
  {
    key: 'streak',
    name: 'Streak Guard',
    icon: '🔥',
    description: 'Raises the maximum daily streak multiplier.',
    bonusPerLevel: 0.1,
    maxLevel: 3,
    baseCost: 450,
    durationHours: 168,
  },
]);

export function perkByKey(key) {
  return CLAN_PERKS.find((perk) => perk.key === key) || null;
}

/** Cost of buying the next tier of a perk. */
export function perkCost(key, level = 0) {
  const perk = perkByKey(key);
  if (!perk) return 0;
  const tier = Math.max(0, Math.min(perk.maxLevel - 1, whole(level)));
  return Math.round(perk.baseCost * (1.6 ** tier));
}

/** The active perk entry (level + expiry), or null when expired/not bought. */
export function activePerk(clan = {}, key, now = Date.now()) {
  const perk = perkByKey(key);
  const entry = clan?.perks?.[key];
  if (!perk || !entry) return null;
  if (whole(entry.expiresAt) <= now || whole(entry.level) <= 0) return null;
  return {
    ...perk,
    level: Math.min(perk.maxLevel, whole(entry.level)),
    expiresAt: whole(entry.expiresAt),
    purchasedAt: whole(entry.purchasedAt) || null,
  };
}

/** Multiplier applied to XP/points earned for a perk kind (`xp`, `points`). */
export function perkMultiplier(clan = {}, key, now = Date.now()) {
  const active = activePerk(clan, key, now);
  return active ? 1 + active.bonusPerLevel * active.level : 1;
}

/** Maximum daily streak multiplier, boosted by the Streak Guard perk. */
export function streakCap(clan = {}, now = Date.now()) {
  const active = activePerk(clan, 'streak', now);
  return 1.5 + (active ? active.bonusPerLevel * active.level : 0);
}

// ── streaks ──────────────────────────────────────────────────────────────

export function streakMultiplier(days, cap = 1.5, stepPercent = 5) {
  const step = Math.max(0, asNumber(stepPercent, 5)) / 100;
  return Math.min(Math.max(1, cap), 1 + Math.max(0, whole(days) - 1) * step);
}

/**
 * Register a day of activity on a member. Returns the streak state and
 * whether this call started a new day.
 */
export function touchStreak(member, now = Date.now()) {
  if (!member) return { days: 0, best: 0, lastDay: null, changed: false };
  if (!member.streak || typeof member.streak !== 'object') {
    member.streak = { days: 0, best: 0, lastDay: null };
  }
  const today = dayKey(now);
  const yesterday = dayKey(now - 86400000);
  if (member.streak.lastDay === today) {
    return { ...member.streak, changed: false };
  }
  const days = member.streak.lastDay === yesterday
    ? Math.max(1, whole(member.streak.days)) + 1
    : 1;
  member.streak.days = days;
  member.streak.best = Math.max(days, whole(member.streak.best));
  member.streak.lastDay = today;
  return { ...member.streak, changed: true };
}

// ── levels & prestige ────────────────────────────────────────────────────

export function clanLevel(xp = 0) {
  return Math.max(1, levelFromXp(nonNegative(xp)));
}

export function clanLevelProgress(xp = 0) {
  const raw = levelFromXp(nonNegative(xp));
  return { level: Math.max(1, raw), ...levelProgress(nonNegative(xp), raw) };
}

/** A single score that blends points, level, wars and quests. */
export function clanPrestige(clan = {}) {
  const warsWon = (clan.wars || []).filter((war) => war?.won).length;
  const questsDone = [
    ...(clan.questHistory || []),
    ...(clan.quests || []),
  ].filter((quest) => quest?.completedAt).length;
  return Math.round(nonNegative(clan.points) / 100)
    + clanLevel(clan.xp) * 25
    + warsWon * 100
    + questsDone * 10;
}

// ── wars ─────────────────────────────────────────────────────────────────

export function warScore(war = {}) {
  return Object.values(war?.contributions || {}).reduce((sum, value) => sum + nonNegative(value), 0);
}

export function warSummary(war, now = Date.now()) {
  if (!war) return null;
  const score = warScore(war);
  const target = Math.max(1, whole(war.target, CLAN_WAR_DEFAULT_TARGET));
  const endsAt = whole(war.endsAt);
  const remainingMs = endsAt ? Math.max(0, endsAt - now) : 0;
  const leaders = Object.entries(war.contributions || {})
    .map(([userId, value]) => ({ userId, score: nonNegative(value) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 10);
  return {
    id: war.id || null,
    name: war.name || 'Clan war',
    startedAt: whole(war.startedAt),
    endsAt,
    target,
    score,
    percent: Math.min(100, Math.round((score / target) * 100)),
    remainingMs,
    expired: Boolean(endsAt && endsAt <= now),
    won: score >= target,
    pointsPerUnit: nonNegative(war.pointsPerUnit, 1),
    treasuryReward: nonNegative(war.treasuryReward),
    contributions: war.contributions || {},
    leaders,
  };
}

// ── quests ───────────────────────────────────────────────────────────────

export const CLAN_QUEST_CATALOG = Object.freeze([
  {
    key: 'messages',
    title: 'Chat campaign',
    icon: '💬',
    metric: 'messages',
    perMember: 25,
    minTarget: 100,
    reward: 250,
  },
  {
    key: 'voice',
    title: 'Voice muster',
    icon: '🎙️',
    metric: 'voiceMinutes',
    perMember: 10,
    minTarget: 60,
    reward: 300,
  },
  {
    key: 'points',
    title: 'Point push',
    icon: '💎',
    metric: 'points',
    perMember: 40,
    minTarget: 250,
    reward: 350,
  },
  {
    key: 'xp',
    title: 'Level drive',
    icon: '⚡',
    metric: 'xp',
    perMember: 150,
    minTarget: 500,
    reward: 400,
  },
]);

export function generateQuests(memberCount = 0, weekKey = isoWeekKey(), now = Date.now()) {
  const members = Math.max(1, whole(memberCount, 1));
  return CLAN_QUEST_CATALOG.map((quest) => ({
    id: `quest_${weekKey}_${quest.key}`,
    key: quest.key,
    title: quest.title,
    icon: quest.icon,
    metric: quest.metric,
    target: Math.max(quest.minTarget, Math.round(quest.perMember * members)),
    progress: 0,
    reward: quest.reward,
    createdAt: now,
    completedAt: null,
  }));
}

/** Progress every active quest matching `metric`. Returns newly completed quests. */
export function advanceQuests(clan = {}, metric, amount, now = Date.now()) {
  const delta = nonNegative(amount);
  const completed = [];
  if (!delta) return completed;
  for (const quest of clan.quests || []) {
    if (quest.completedAt || quest.metric !== metric) continue;
    const target = Math.max(1, whole(quest.target, 1));
    quest.progress = Math.min(target, nonNegative(quest.progress) + delta);
    if (quest.progress >= target) {
      quest.completedAt = now;
      completed.push(quest);
    }
  }
  return completed;
}

/** Archive the current quests and generate a fresh set. */
export function rotateQuests(clan = {}, memberCount = 0, now = Date.now()) {
  ensureClanShape(clan);
  clan.questHistory.push(...clan.quests.map((quest) => ({ ...quest })));
  trim(clan.questHistory, MAX_CLAN_QUEST_HISTORY);
  clan.quests = generateQuests(memberCount, clan.weekKey || isoWeekKey(now), now);
  return clan.quests;
}

// ── activity history ─────────────────────────────────────────────────────

export function activeMembers(clan = {}) {
  return Object.values(clan?.members || {}).filter((member) => !member.leftAt);
}

export function topMembers(clan = {}, metric = 'points', limit = 10) {
  return [...activeMembers(clan)]
    .sort((a, b) => nonNegative(b?.[metric]) - nonNegative(a?.[metric]))
    .slice(0, Math.max(1, whole(limit, 10)));
}

/** Append or refresh today's analytics row. */
export function snapshotDay(clan = {}, now = Date.now()) {
  ensureClanShape(clan);
  const day = dayKey(now);
  const members = activeMembers(clan);
  const active = members.filter((member) => dayKey(member.lastActive || 0) === day).length;
  const row = {
    day,
    xp: nonNegative(clan.xp),
    points: nonNegative(clan.points),
    members: members.length,
    active,
  };
  const existing = clan.history.find((entry) => entry?.day === day);
  if (existing) Object.assign(existing, row);
  else clan.history.push(row);
  trim(clan.history, MAX_CLAN_HISTORY);
  return row;
}

/** Record the week that just ended before counters are zeroed. */
export function recordWeek(clan = {}, now = Date.now()) {
  ensureClanShape(clan);
  const members = activeMembers(clan);
  const top = topMembers(clan, 'weeklyPoints', 1)[0] || null;
  const row = {
    week: clan.weekKey || isoWeekKey(now),
    points: nonNegative(clan.weeklyPoints),
    xp: nonNegative(clan.xp),
    active: members.filter((member) => nonNegative(member.weeklyPoints) > 0).length,
    members: members.length,
    topUserId: top?.id || null,
    topPoints: nonNegative(top?.weeklyPoints),
    recordedAt: now,
  };
  const existing = clan.weeks.find((entry) => entry?.week === row.week);
  if (existing) Object.assign(existing, row);
  else clan.weeks.push(row);
  trim(clan.weeks, MAX_CLAN_WEEKS);
  return row;
}

// ── shape normalisation ──────────────────────────────────────────────────

export function ensureClanMember(clan, userId, baseRankId = null, now = Date.now()) {
  if (!clan.members) clan.members = {};
  let member = clan.members[userId];
  if (!member || typeof member !== 'object') {
    member = {
      id: userId,
      joinedAt: now,
      rankId: baseRankId,
      xp: 0,
      points: 0,
      weeklyPoints: 0,
      messages: 0,
      voiceMinutes: 0,
      lastActive: now,
      lastMessageXp: 0,
      medals: [],
      notes: '',
      history: [],
      streak: { days: 0, best: 0, lastDay: null },
    };
    clan.members[userId] = member;
  }
  member.id = member.id || userId;
  member.rankId = member.rankId || baseRankId || null;
  member.xp = nonNegative(member.xp);
  member.points = nonNegative(member.points);
  member.weeklyPoints = nonNegative(member.weeklyPoints);
  member.messages = nonNegative(member.messages);
  member.voiceMinutes = nonNegative(member.voiceMinutes);
  member.lastActive = nonNegative(member.lastActive);
  member.lastMessageXp = nonNegative(member.lastMessageXp);
  if (!Array.isArray(member.medals)) member.medals = [];
  if (!Array.isArray(member.history)) member.history = [];
  member.notes = typeof member.notes === 'string' ? member.notes.slice(0, 500) : '';
  if (!member.streak || typeof member.streak !== 'object') {
    member.streak = { days: 0, best: 0, lastDay: null };
  }
  member.streak.days = nonNegative(member.streak.days);
  member.streak.best = nonNegative(member.streak.best);
  member.streak.lastDay = member.streak.lastDay || null;
  return member;
}

/** Fill in every field the new clan UI and engine expects. Mutates in place. */
export function ensureClanShape(clan = {}) {
  if (!clan || typeof clan !== 'object') return clan;
  clan.name = clan.name || null;
  clan.motto = typeof clan.motto === 'string' ? clan.motto : '';
  clan.xp = nonNegative(clan.xp);
  clan.points = nonNegative(clan.points);
  clan.weeklyPoints = nonNegative(clan.weeklyPoints);
  clan.treasury = nonNegative(clan.treasury);
  clan.weekKey = clan.weekKey || null;
  if (!clan.members || typeof clan.members !== 'object') clan.members = {};
  for (const key of ['promotions', 'ledger', 'history', 'weeks', 'wars', 'quests', 'questHistory']) {
    if (!Array.isArray(clan[key])) clan[key] = [];
  }
  if (!clan.perks || typeof clan.perks !== 'object') clan.perks = {};
  if (!Array.isArray(clan.ranks)) clan.ranks = [];
  if (!Array.isArray(clan.medals)) clan.medals = [];
  trim(clan.promotions, MAX_CLAN_LOG);
  trim(clan.ledger, MAX_CLAN_LOG);
  trim(clan.history, MAX_CLAN_HISTORY);
  trim(clan.weeks, MAX_CLAN_WEEKS);
  trim(clan.wars, MAX_CLAN_WARS);
  trim(clan.questHistory, MAX_CLAN_QUEST_HISTORY);

  const base = sortedRanks(clan)[0]?.id || null;
  for (const [userId, member] of Object.entries(clan.members)) {
    if (!member || typeof member !== 'object' || member.leftAt) continue;
    ensureClanMember(clan, userId, base);
  }
  return clan;
}

/** Push a log entry, keeping every log bounded. */
export function pushClanLog(clan, type, entry = {}) {
  ensureClanShape(clan);
  const row = { type, at: Date.now(), ...entry };
  if (type === 'promotion') {
    clan.promotions.push(row);
    trim(clan.promotions, MAX_CLAN_LOG);
  } else {
    clan.ledger.push(row);
    trim(clan.ledger, MAX_CLAN_LOG);
  }
  return row;
}

// ── dashboard projection ─────────────────────────────────────────────────

export function publicClan(clan = {}, { rosterLimit = 50, now = Date.now() } = {}) {
  ensureClanShape(clan);
  const members = activeMembers(clan);
  const progress = clanLevelProgress(clan.xp);
  const war = warSummary(clan.war, now);
  const today = dayKey(now);
  const roster = [...members]
    .sort((a, b) => nonNegative(b.points) - nonNegative(a.points))
    .slice(0, rosterLimit)
    .map((member) => ({
      id: member.id,
      rankId: member.rankId || null,
      xp: nonNegative(member.xp),
      points: nonNegative(member.points),
      weeklyPoints: nonNegative(member.weeklyPoints),
      messages: nonNegative(member.messages),
      voiceMinutes: nonNegative(member.voiceMinutes),
      lastActive: member.lastActive || null,
      joinedAt: member.joinedAt || null,
      medals: (member.medals || []).map((entry) => entry.medalId),
      notes: member.notes || '',
      streakDays: nonNegative(member.streak?.days),
      bestStreak: nonNegative(member.streak?.best),
      warScore: nonNegative(war?.contributions?.[member.id]),
    }));

  const perks = CLAN_PERKS.map((perk) => {
    const active = activePerk(clan, perk.key, now);
    return {
      key: perk.key,
      name: perk.name,
      icon: perk.icon,
      description: perk.description,
      bonusPerLevel: perk.bonusPerLevel,
      maxLevel: perk.maxLevel,
      durationHours: perk.durationHours,
      level: active?.level || 0,
      expiresAt: active?.expiresAt || null,
      active: Boolean(active),
      nextCost: perkCost(perk.key, active?.level || 0),
      maxed: (active?.level || 0) >= perk.maxLevel,
    };
  });

  return {
    name: clan.name || null,
    motto: clan.motto || '',
    xp: nonNegative(clan.xp),
    points: nonNegative(clan.points),
    weeklyPoints: nonNegative(clan.weeklyPoints),
    weekKey: clan.weekKey || null,
    treasury: nonNegative(clan.treasury),
    level: progress.level,
    levelProgress: progress,
    prestige: clanPrestige(clan),
    event: clan.event || null,
    war,
    wars: [...(clan.wars || [])].reverse().slice(0, 10),
    quests: (clan.quests || []).map((quest) => ({ ...quest })),
    questHistory: [...(clan.questHistory || [])].reverse().slice(0, 20),
    perks,
    history: [...(clan.history || [])],
    weeks: [...(clan.weeks || [])].reverse().slice(0, 12),
    ranks: clan.ranks || [],
    medals: clan.medals || [],
    memberCount: members.length,
    activeToday: members.filter((member) => dayKey(member.lastActive || 0) === today).length,
    activeWeek: members.filter((member) => nonNegative(member.weeklyPoints) > 0).length,
    roster,
  };
}
