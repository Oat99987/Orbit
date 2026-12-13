import { MessageFlags } from 'discord.js';
import {
  CLAN_PERKS,
  CLAN_WAR_DEFAULT_HOURS,
  CLAN_WAR_DEFAULT_TARGET,
  activeMembers,
  activePerk,
  advanceQuests,
  clanPrestige,
  clanLevelProgress,
  discordRelative,
  ensureClanMember,
  ensureClanShape,
  formatDuration,
  isoWeekKey,
  medalByName,
  nextRankFor,
  perkByKey,
  perkCost,
  perkMultiplier,
  pushClanLog,
  rankByName,
  rankForId,
  rankForMember,
  recordWeek,
  rotateQuests,
  snapshotDay,
  sortedRanks,
  streakCap,
  streakMultiplier,
  touchStreak,
  topMembers,
  warScore,
  warSummary,
} from '@orbit/shared';
import { defineCommand } from '../core/commands.js';
import { baseEmbed } from '../core/embeds.js';
import { hasPermission } from '../core/permissions.js';
import { getChannel } from '../utils/discord.js';
import { replyError, replySuccess } from '../utils/responses.js';

const MAX_LOG = 250;
const MAX_EVENT_CONTRIBUTIONS = 500;
const MAX_MEMBER_MEDALS = 100;
const VOICE_WAR_WEIGHT = 2;
const WAR_TREASURY_DEFAULT = 150;

function trim(list, max) {
  if (Array.isArray(list) && list.length > max) list.splice(0, list.length - max);
}

function clanOf(record) {
  if (!record.data) record.data = {};
  if (!record.data.clan || typeof record.data.clan !== 'object') record.data.clan = {};
  return ensureClanShape(record.data.clan);
}

function clanTitle(guild, clan) {
  return clan.name || `${guild.name} Clan`;
}

function memberCount(clan) {
  return Object.values(clan.members || {}).filter((member) => member && !member.leftAt).length;
}

/**
 * Roll weekly counters, archive the finished week, rotate quests and pay the
 * weekly goal reward. Safe to call on every activity event.
 */
function maybeResetWeek(clan, settings = {}, now = Date.now()) {
  const key = isoWeekKey(now);
  if (clan.weekKey === key) return { reset: false };
  const previousWeek = clan.weekKey || null;
  const previousPoints = clan.weeklyPoints || 0;
  const goal = Math.max(0, Number(settings.weeklyGoal) || 0);
  const goalMet = goal > 0 && previousPoints >= goal;

  if (previousWeek) recordWeek(clan, now);
  clan.weekKey = key;
  clan.weeklyPoints = 0;
  for (const member of Object.values(clan.members || {})) {
    if (member) member.weeklyPoints = 0;
  }

  if (settings.questsEnabled === false) {
    clan.questHistory.push(...(clan.quests || []).map((quest) => ({ ...quest })));
    trim(clan.questHistory, 40);
    clan.quests = [];
  } else {
    rotateQuests(clan, memberCount(clan), now);
  }

  let goalReward = 0;
  if (goalMet) {
    goalReward = Math.max(0, Number(settings.goalReward) || 0);
    if (goalReward) {
      clan.treasury += goalReward;
      clan.points += goalReward;
      pushClanLog(clan, 'goal', { week: previousWeek, reward: goalReward, previousPoints });
    }
  }

  return { reset: true, previousWeek, previousPoints, goalMet, goalReward };
}

function earnedAutoMedals(clan, member) {
  const metrics = {
    xp: member.xp || 0,
    points: member.points || 0,
    messages: member.messages || 0,
    voiceMinutes: member.voiceMinutes || 0,
  };
  const owned = new Set((member.medals || []).map((entry) => entry.medalId));
  return (clan.medals || []).filter((medal) => {
    if (!medal?.autoRule || owned.has(medal.id)) return false;
    const threshold = Number(medal.autoRule.threshold) || 0;
    return (metrics[medal.autoRule.type] || 0) >= threshold;
  });
}

function activityGain(clan, member, {
  xp = 0, points = 0, voice = false, settings = {}, now = Date.now(),
} = {}) {
  const streakEnabled = settings.streakBonuses !== false;
  const streak = streakEnabled ? touchStreak(member, now) : null;
  const streakMult = streak
    ? streakMultiplier(streak.days, streakCap(clan, now), settings.streakStepPercent)
    : 1;
  const xpMult = perkMultiplier(clan, 'xp', now)
    * (voice ? perkMultiplier(clan, 'voice', now) : 1)
    * streakMult;
  const pointsMult = perkMultiplier(clan, 'points', now) * streakMult;
  const gainXp = Math.max(0, Math.round((Number(xp) || 0) * xpMult));
  const gainPoints = Math.max(0, Math.round((Number(points) || 0) * pointsMult));

  member.xp += gainXp;
  member.points += gainPoints;
  member.weeklyPoints += gainPoints;
  member.lastActive = now;
  clan.xp += gainXp;
  clan.points += gainPoints;
  clan.weeklyPoints += gainPoints;

  const treasury = Math.floor(gainPoints * Math.max(0, Number(settings.treasuryShare) || 0) / 100);
  if (treasury > 0) clan.treasury += treasury;

  return { streak, gainXp, gainPoints, treasury, multiplier: xpMult };
}

function runProgression(clan, member, settings, now, userId) {
  const earnedMedals = settings.medalsEnabled === false ? [] : earnedAutoMedals(clan, member);
  for (const medal of earnedMedals) {
    member.medals.push({ medalId: medal.id, awardedAt: now, by: null, reason: 'Automatic milestone' });
  }
  trim(member.medals, MAX_MEMBER_MEDALS);

  let promotedTo = null;
  let previousRank = null;
  if (settings.autoPromote !== false) {
    const current = rankForId(clan, member.rankId);
    const candidate = rankForMember(clan, member);
    if (candidate && (!current || (Number(candidate.order) || 0) > (Number(current.order) || 0))) {
      previousRank = current;
      promotedTo = candidate;
      member.rankId = candidate.id;
      const bonus = Math.max(0, Number(settings.promotionBonus) || 0);
      if (bonus) {
        member.points += bonus;
        member.weeklyPoints += bonus;
        clan.points += bonus;
        clan.weeklyPoints += bonus;
      }
      clan.promotions.push({
        userId,
        fromRankId: current?.id || null,
        toRankId: candidate.id,
        at: now,
        by: null,
        reason: 'Automatic promotion',
      });
      trim(clan.promotions, MAX_LOG);
    }
  }

  return { earnedMedals, promotedTo, previousRank };
}

function rewardQuests(clan, quests, now = Date.now()) {
  let total = 0;
  for (const quest of quests || []) {
    if (!quest || quest.rewardedAt) continue;
    const reward = Math.max(0, Number(quest.reward) || 0);
    quest.rewardedAt = now;
    if (reward) {
      clan.points += reward;
      clan.treasury += Math.floor(reward / 2);
      total += reward;
      pushClanLog(clan, 'quest', { key: quest.key, title: quest.title, reward });
    }
  }
  return total;
}

async function fetchRole(guild, roleId) {
  if (!roleId) return null;
  return guild.roles.cache.get(roleId) || guild.roles.fetch(roleId).catch(() => null);
}

async function assignRole(guild, member, roleId, reason) {
  const role = await fetchRole(guild, roleId);
  if (!role) return false;
  if (guild.members.me && role.position >= guild.members.me.roles.highest.position) return false;
  await member.roles.add(role, reason).catch(() => {});
  return true;
}

async function applyRankRoles(guild, member, clan, rank, { stack = false } = {}) {
  if (!rank?.roleId || !member) return false;
  const role = await fetchRole(guild, rank.roleId);
  if (!role) return false;
  if (guild.members.me && role.position >= guild.members.me.roles.highest.position) return false;
  if (!stack) {
    const previousRoles = (clan.ranks || [])
      .filter((entry) => entry.roleId && entry.roleId !== rank.roleId)
      .map((entry) => entry.roleId);
    if (previousRoles.length) await member.roles.remove(previousRoles, 'Clan rank change').catch(() => {});
  }
  await member.roles.add(role, 'Clan rank change').catch(() => {});
  return true;
}

async function announceClan(ctx, guild, payload) {
  const settings = ctx.store.ensure(guild.id).settings.clan || {};
  if (!settings.announcePromotions && !payload.always) return;
  const channel = await getChannel(guild, settings.rosterChannelId);
  if (channel?.isTextBased?.()) await channel.send(payload).catch(() => {});
}

async function applyProgressionRewards(ctx, guild, userId, clan, settings, progression) {
  const needsMember = progression.promotedTo
    || progression.earnedMedals.some((medal) => medal.roleId);
  const member = needsMember
    ? await guild.members.fetch(userId).catch(() => null)
    : null;
  if (progression.promotedTo) {
    await applyRankRoles(guild, member, clan, progression.promotedTo, {
      stack: settings.stackRankRoles,
    });
    await announceClan(ctx, guild, {
      embeds: [baseEmbed(progression.promotedTo.color || 'cyan')
        .setTitle('⬆️ Promotion')
        .setDescription(`<@${userId}> has been promoted to **${progression.promotedTo.name}**!`)
        .setFooter({ text: `Clan level ${clanLevelProgress(clan.xp).level}` })],
    });
  }
  for (const medal of progression.earnedMedals) {
    if (medal.roleId && member) await assignRole(guild, member, medal.roleId, 'Clan medal');
    await announceClan(ctx, guild, {
      content: `${medal.icon || '🎖️'} <@${userId}> earned **${medal.name}**!`,
    });
  }
}

/**
 * Rank a member, apply the Discord role and announce it. Used by the slash
 * command, automatic promotions and dashboard jobs.
 */
export async function setMemberRank(ctx, guild, userId, rankId, { by = null, reason = 'Manual promotion' } = {}) {
  const outcome = await ctx.store.mutate(guild.id, (data) => {
    const clan = clanOf(data);
    const settings = data.settings.clan || {};
    maybeResetWeek(clan, settings);
    const member = ensureClanMember(clan, userId, sortedRanks(clan)[0]?.id);
    const target = rankForId(clan, rankId);
    if (!target) return { error: 'That rank no longer exists.' };
    const previous = rankForId(clan, member.rankId) || null;
    if (previous?.id === target.id) return { error: `That member is already **${target.name}**.` };
    member.rankId = target.id;
    const bonus = Math.max(0, Number(settings.promotionBonus) || 0);
    if (bonus) {
      member.points += bonus;
      member.weeklyPoints += bonus;
      clan.points += bonus;
      clan.weeklyPoints += bonus;
    }
    clan.promotions.push({
      userId,
      fromRankId: previous?.id || null,
      toRankId: target.id,
      at: Date.now(),
      by,
      reason: String(reason || '').slice(0, 200),
    });
    trim(clan.promotions, MAX_LOG);
    return { clan, settings, previous, target, bonus };
  });

  if (outcome?.error) return outcome;

  const member = await guild.members.fetch(userId).catch(() => null);
  await applyRankRoles(guild, member, outcome.clan, outcome.target, { stack: outcome.settings.stackRankRoles });
  await announceClan(ctx, guild, {
    embeds: [baseEmbed(outcome.target.color || 'cyan')
      .setTitle('⬆️ Promotion')
      .setDescription(`<@${userId}> is now **${outcome.target.name}**${outcome.previous ? ` (was ${outcome.previous.name})` : ''}.`)
      .setFooter({ text: reason || 'Clan promotion' })],
  });
  return outcome;
}

/** Award a medal, grant its role and announce it. */
export async function grantMedal(ctx, guild, userId, medalId, { by = null, reason = 'Awarded by staff' } = {}) {
  const outcome = await ctx.store.mutate(guild.id, (data) => {
    const clan = clanOf(data);
    const settings = data.settings.clan || {};
    if (settings.medalsEnabled === false) return { error: 'Medals are disabled on this server.' };
    const medal = (clan.medals || []).find((entry) => (
      entry.id === medalId || String(entry.name).toLowerCase() === String(medalId).toLowerCase()
    ));
    if (!medal) return { error: 'That medal does not exist.' };
    const member = ensureClanMember(clan, userId, sortedRanks(clan)[0]?.id);
    if ((member.medals || []).some((entry) => entry.medalId === medal.id)) {
      return { error: `That member already has **${medal.name}**.` };
    }
    member.medals.push({
      medalId: medal.id,
      awardedAt: Date.now(),
      by,
      reason: String(reason || '').slice(0, 200),
    });
    trim(member.medals, MAX_MEMBER_MEDALS);
    return { clan, settings, medal, member };
  });

  if (outcome?.error) return outcome;

  if (outcome.medal.roleId) {
    const member = await guild.members.fetch(userId).catch(() => null);
    if (member) await assignRole(guild, member, outcome.medal.roleId, 'Clan medal');
  }
  await announceClan(ctx, guild, {
    content: `${outcome.medal.icon || '🎖️'} <@${userId}> earned **${outcome.medal.name}**!`,
  });
  return outcome;
}

async function autoPromoteIfEligible(ctx, guild, userId) {
  const data = ctx.store.ensure(guild.id);
  const clan = ensureClanShape(data.data.clan);
  const settings = data.settings.clan || {};
  if (settings.autoPromote === false) return null;
  const member = clan.members?.[userId];
  if (!member) return null;
  const current = rankForId(clan, member.rankId);
  const candidate = rankForMember(clan, member);
  if (!candidate || (current && (Number(candidate.order) || 0) <= (Number(current.order) || 0))) return null;
  const outcome = await setMemberRank(ctx, guild, userId, candidate.id, { by: null, reason: 'Automatic promotion' });
  return outcome?.error ? null : outcome;
}

export async function adjustMemberPoints(ctx, guild, userId, amount) {
  const result = await ctx.store.mutate(guild.id, (data) => {
    const clan = clanOf(data);
    const settings = data.settings.clan || {};
    maybeResetWeek(clan, settings);
    const member = ensureClanMember(clan, userId, sortedRanks(clan)[0]?.id);
    const delta = Math.trunc(Number(amount) || 0);
    member.points = Math.max(0, member.points + delta);
    if (delta > 0) member.weeklyPoints += delta;
    clan.points = Math.max(0, clan.points + delta);
    if (delta > 0) clan.weeklyPoints += delta;
    member.lastActive = Date.now();
    pushClanLog(clan, 'points', { userId, amount: delta, by: null });
    return { points: member.points, total: clan.points };
  });

  // A manual point grant can unlock several ranks at once; promote until the
  // member no longer qualifies for a higher rank.
  for (let step = 0; step < 6; step += 1) {
    const promoted = await autoPromoteIfEligible(ctx, guild, userId).catch(() => null);
    if (!promoted) break;
  }
  return result;
}

async function startWar(ctx, guild, {
  name, target, hours, pointsPerUnit, treasuryReward, by = null,
} = {}) {
  const outcome = await ctx.store.mutate(guild.id, (data) => {
    const clan = clanOf(data);
    const settings = data.settings.clan || {};
    if (settings.warsEnabled === false) return { error: 'Clan wars are disabled on this server.' };
    if (clan.war) return { error: 'A war is already running. End it first.' };
    const now = Date.now();
    const targetScore = Math.max(100, Math.min(1_000_000, Math.trunc(
      Number(target) || Number(settings.warTarget) || CLAN_WAR_DEFAULT_TARGET,
    )));
    const durationHours = Math.max(1, Math.min(720,
      Number(hours) || Number(settings.warDurationHours) || CLAN_WAR_DEFAULT_HOURS));
    clan.war = {
      id: `war_${now}`,
      name: String(name || 'Clan war').slice(0, 80),
      target: targetScore,
      startedAt: now,
      endsAt: now + durationHours * 3600000,
      startedBy: by,
      contributions: {},
      pointsPerUnit: Math.max(0, Math.min(100, Number(pointsPerUnit) || 1)),
      treasuryReward: Math.max(0, Math.min(1_000_000, Number(treasuryReward) || 0)),
      targetNotified: false,
    };
    pushClanLog(clan, 'war-start', { name: clan.war.name, target: targetScore, hours: durationHours });
    return { war: clan.war, settings };
  });
  if (outcome?.error) return outcome;

  await announceClan(ctx, guild, {
    embeds: [baseEmbed('warn')
      .setTitle(`⚔️ ${outcome.war.name} has begun`)
      .setDescription([
        `Reach **${outcome.war.target.toLocaleString()}** war score before ${discordRelative(outcome.war.endsAt)}.`,
        'Every message adds **1** score, every voice minute adds **2**.',
        `Points earned during the war are multiplied ×${outcome.war.pointsPerUnit}.`,
      ].join('\n'))],
    always: true,
  });
  return outcome;
}

async function finishWar(ctx, guild, { by = null, reason = 'War ended' } = {}) {
  const outcome = await ctx.store.mutate(guild.id, (data) => {
    const clan = clanOf(data);
    const settings = data.settings.clan || {};
    if (!clan.war) return { error: 'There is no active clan war.' };
    const now = Date.now();
    const summary = warSummary(clan.war, now);
    const rate = Math.max(0, Number(clan.war.pointsPerUnit) || 1);
    let total = 0;
    let contributors = 0;
    for (const [userId, score] of Object.entries(clan.war.contributions || {})) {
      const award = Math.max(0, Math.round((Number(score) || 0) * rate));
      if (!award) continue;
      const member = ensureClanMember(clan, userId, sortedRanks(clan)[0]?.id);
      member.points += award;
      member.weeklyPoints += award;
      member.lastActive = now;
      total += award;
      contributors += 1;
    }
    clan.points += total;
    clan.weeklyPoints += total;
    const treasuryReward = summary.won
      ? Math.max(0, Number(clan.war.treasuryReward) || 0)
      : 0;
    if (treasuryReward) clan.treasury += treasuryReward;

    const record = {
      ...clan.war,
      score: summary.score,
      target: summary.target,
      won: summary.won,
      endedAt: now,
      endedBy: by,
      reason: String(reason || '').slice(0, 200),
      totalAwarded: total,
      contributors,
      mvpUserId: summary.leaders[0]?.userId || null,
      mvpScore: summary.leaders[0]?.score || 0,
    };
    delete record.contributions;
    delete record.targetNotified;
    clan.wars.push(record);
    trim(clan.wars, 20);
    pushClanLog(clan, 'war-end', {
      name: record.name, won: record.won, score: record.score, target: record.target, total, treasuryReward,
    });
    clan.war = null;
    snapshotDay(clan, now);
    return { summary, total, contributors, treasuryReward, record, settings };
  });
  if (outcome?.error) return outcome;

  const { summary, record } = outcome;
  const lines = [
    summary.won
      ? `🏆 The clan reached the **${summary.target.toLocaleString()}** score target!`
      : `The clan finished at **${summary.score.toLocaleString()} / ${summary.target.toLocaleString()}** score.`,
    `**${outcome.contributors}** members earned **${outcome.total.toLocaleString()}** points.`,
  ];
  if (outcome.treasuryReward) lines.push(`🏦 **${outcome.treasuryReward.toLocaleString()}** points were added to the treasury.`);
  if (summary.leaders.length) {
    lines.push('', summary.leaders.slice(0, 5)
      .map((entry, index) => `**${index + 1}.** <@${entry.userId}> — ${entry.score.toLocaleString()} score`)
      .join('\n'));
  }
  await announceClan(ctx, guild, {
    embeds: [baseEmbed(summary.won ? 'success' : 'warn')
      .setTitle(`⚔️ ${record.name} ended`)
      .setDescription(lines.join('\n'))],
    always: true,
  });

  // War Hero goes to the MVP of a won war when that default medal still exists.
  if (summary.won && record.mvpUserId) {
    const clan = ensureClanShape(ctx.store.ensure(guild.id).data.clan);
    const medal = (clan.medals || []).find((entry) => entry.id === 'medal_war')
      || (clan.medals || []).find((entry) => String(entry.name).toLowerCase() === 'war hero');
    if (medal) {
      await grantMedal(ctx, guild, record.mvpUserId, medal.id, {
        by: by || null,
        reason: `MVP of ${record.name}`,
      }).catch(() => {});
    }
  }
  return outcome;
}

async function buyPerk(ctx, guild, key, { by = null } = {}) {
  const outcome = await ctx.store.mutate(guild.id, (data) => {
    const clan = clanOf(data);
    const settings = data.settings.clan || {};
    if (settings.perksEnabled === false) return { error: 'Clan perks are disabled on this server.' };
    const perk = perkByKey(key);
    if (!perk) return { error: 'Unknown clan perk.' };
    const active = activePerk(clan, key);
    const level = active?.level || 0;
    if (level >= perk.maxLevel) return { error: `${perk.name} is already at its maximum tier.` };
    const cost = perkCost(key, level);
    if (clan.treasury < cost) {
      return { error: `The treasury needs **${cost.toLocaleString()}** points but only has **${clan.treasury.toLocaleString()}**.` };
    }
    const now = Date.now();
    clan.treasury -= cost;
    const expiresAt = Math.max(now, active?.expiresAt || now) + perk.durationHours * 3600000;
    clan.perks[key] = { level: level + 1, expiresAt, purchasedAt: now };
    pushClanLog(clan, 'perk', { perk: key, level: level + 1, cost, by });
    return { perk, level: level + 1, cost, expiresAt, treasury: clan.treasury };
  });
  if (outcome?.error) return outcome;

  await announceClan(ctx, guild, {
    embeds: [baseEmbed('success')
      .setTitle(`${outcome.perk.icon || '✨'} ${outcome.perk.name} upgraded`)
      .setDescription(`The clan is now tier **${outcome.level}/${outcome.perk.maxLevel}** until ${discordRelative(outcome.expiresAt)}.`)
      .setFooter({ text: `Cost ${outcome.cost.toLocaleString()} treasury · ${outcome.treasury.toLocaleString()} left` })],
    always: true,
  });
  return outcome;
}

function memberProfileEmbed(guild, clan, member) {
  const rank = rankForId(clan, member.rankId) || sortedRanks(clan)[0];
  const next = nextRankFor(clan, member);
  const medals = (member.medals || [])
    .map((entry) => (clan.medals || []).find((medal) => medal.id === entry.medalId))
    .filter(Boolean);
  const progress = clanLevelProgress(member.xp || 0);
  const war = warSummary(clan.war);
  const warScoreValue = war?.contributions?.[member.id] || 0;
  const embed = baseEmbed(rank?.color || 'cyan')
    .setTitle(`🛡️ ${clanTitle(guild, clan)}`)
    .setDescription(member.notes ? `*${member.notes}*` : (clan.motto || 'No motto set yet.'))
    .addFields(
      { name: 'Rank', value: rank ? `**${rank.name}**` : 'Unranked', inline: true },
      { name: 'Level', value: `**${progress.level}**`, inline: true },
      { name: 'Prestige', value: `**${clanPrestige(clan).toLocaleString()}**`, inline: true },
      { name: 'Points', value: `**${(member.points || 0).toLocaleString()}**`, inline: true },
      { name: 'Clan XP', value: `${(member.xp || 0).toLocaleString()} XP`, inline: true },
      { name: 'This week', value: `${(member.weeklyPoints || 0).toLocaleString()} pts`, inline: true },
      { name: 'Daily streak', value: `🔥 **${member.streak?.days || 0}** days (best ${member.streak?.best || 0})`, inline: true },
      { name: 'Messages', value: `${(member.messages || 0).toLocaleString()}`, inline: true },
      { name: 'Voice', value: `${(member.voiceMinutes || 0).toLocaleString()} min`, inline: true },
      { name: 'Medals', value: medals.length ? medals.map((medal) => `${medal.icon || '🎖️'} ${medal.name}`).join('\n') : 'None yet', inline: false },
    )
    .setFooter({
      text: next
        ? `Next rank: ${next.name} at ${Number(next.minXp || 0).toLocaleString()} XP / ${Number(next.minPoints || 0).toLocaleString()} pts`
        : 'Top rank reached',
    });
  if (war) {
    embed.addFields({ name: '⚔️ Active war', value: `${(warScoreValue || 0).toLocaleString()} score contributed`, inline: true });
  }
  const avatar = guild.members.me?.user?.displayAvatarURL?.();
  if (avatar) embed.setThumbnail(avatar);
  return embed;
}

export default {
  key: 'clan',
  events: {
    async messageCreate(ctx, message) {
      if (!message.inGuild() || message.author.bot || message.system) return;
      const guildId = message.guildId;
      const now = Date.now();

      const result = await ctx.store.mutate(guildId, (data) => {
        const clan = clanOf(data);
        const settings = data.settings.clan || {};
        maybeResetWeek(clan, settings, now);
        const member = ensureClanMember(clan, message.author.id, sortedRanks(clan)[0]?.id, now);
        const cooldownMs = Math.max(0, Number(settings.messageCooldownSeconds ?? 60)) * 1000;

        member.messages += 1;
        member.lastActive = now;
        const completedQuests = advanceQuests(clan, 'messages', 1, now);

        if (clan.event) {
          clan.event.contributions = clan.event.contributions || {};
          clan.event.contributions[message.author.id] = (clan.event.contributions[message.author.id] || 0) + 1;
          const keys = Object.keys(clan.event.contributions);
          if (keys.length > MAX_EVENT_CONTRIBUTIONS) {
            for (const key of keys.slice(0, keys.length - MAX_EVENT_CONTRIBUTIONS)) delete clan.event.contributions[key];
          }
        }

        let warTargetReached = false;
        if (clan.war) {
          clan.war.contributions = clan.war.contributions || {};
          clan.war.contributions[message.author.id] = (clan.war.contributions[message.author.id] || 0) + 1;
          if (warScore(clan.war) >= (Number(clan.war.target) || 0) && !clan.war.targetNotified) {
            clan.war.targetNotified = true;
            warTargetReached = true;
          }
        }

        let gain = { gainXp: 0, gainPoints: 0, streak: null, treasury: 0 };
        if (now - member.lastMessageXp >= cooldownMs) {
          member.lastMessageXp = now;
          gain = activityGain(clan, member, {
            xp: Math.max(0, Number(settings.xpPerMessage) || 0),
            points: Math.max(0, Number(settings.pointsPerMessage) || 0),
            settings,
            now,
          });
          completedQuests.push(...advanceQuests(clan, 'xp', gain.gainXp, now));
          completedQuests.push(...advanceQuests(clan, 'points', gain.gainPoints, now));
        }

        const progression = runProgression(clan, member, settings, now, message.author.id);
        const questReward = rewardQuests(clan, completedQuests, now);
        return {
          clan,
          settings,
          member,
          gain,
          progression,
          completedQuests,
          questReward,
          warTargetReached,
        };
      });

      if (!message.guild) return;

      await applyProgressionRewards(
        ctx, message.guild, message.author.id, result.clan, result.settings, result.progression,
      );

      const seen = new Set();
      for (const quest of result.completedQuests) {
        if (seen.has(quest.id)) continue;
        seen.add(quest.id);
        await announceClan(ctx, message.guild, {
          embeds: [baseEmbed('success')
            .setTitle(`${quest.icon || '🎯'} Quest complete: ${quest.title}`)
            .setDescription(`The clan reached **${Number(quest.target).toLocaleString()}** ${quest.metric}. Reward: **${Number(quest.reward).toLocaleString()}** clan points.`)],
          always: true,
        });
      }

      if (result.warTargetReached && result.clan.war) {
        await announceClan(ctx, message.guild, {
          embeds: [baseEmbed('warn')
            .setTitle('⚔️ War target reached')
            .setDescription(`The clan hit **${Number(result.clan.war.target).toLocaleString()}** score in **${result.clan.war.name}**. End the war to pay out rewards.`)],
          always: true,
        });
      }
    },

    async guildMemberAdd(ctx, member) {
      if (member.user.bot) return;
      const result = await ctx.store.mutate(member.guild.id, (data) => {
        const clan = clanOf(data);
        const settings = data.settings.clan || {};
        const record = ensureClanMember(clan, member.id, sortedRanks(clan)[0]?.id);
        record.joinedAt = record.joinedAt || Date.now();
        record.lastActive = Date.now();
        const base = sortedRanks(clan)[0];
        const recruitRoleId = settings.recruitRoleId || base?.roleId || null;
        return { settings, recruitRoleId };
      });
      if (result.recruitRoleId) {
        await assignRole(member.guild, member, result.recruitRoleId, 'Clan recruit');
      }
      await announceClan(ctx, member.guild, {
        content: `🛡️ Welcome to the clan, <@${member.id}>!`,
      });
    },

    async guildMemberRemove(ctx, member) {
      if (member.user.bot) return;
      await ctx.store.mutate(member.guild.id, (data) => {
        const clan = clanOf(data);
        const record = clan.members?.[member.id];
        if (record) {
          record.leftAt = Date.now();
          record.lastActive = Date.now();
        }
      });
    },
  },

  crons: [
    {
      name: 'clan-weekly-reset',
      schedule: '0 0 * * 1',
      async handler(ctx, guild) {
        const outcome = await ctx.store.mutate(guild.id, (data) => {
          const clan = clanOf(data);
          const settings = data.settings.clan || {};
          const top = topMembers(clan, 'weeklyPoints', 3).map((member) => ({
            id: member.id,
            points: member.weeklyPoints || 0,
          }));
          const before = {
            week: clan.weekKey,
            points: clan.weeklyPoints || 0,
            goal: Math.max(0, Number(settings.weeklyGoal) || 0),
          };
          const reset = maybeResetWeek(clan, settings);
          snapshotDay(clan);
          return { clan, settings, top, before, reset };
        }).catch(() => null);
        if (!outcome?.reset?.reset) return;

        if (outcome.settings.weeklyDigest !== false) {
          const lines = [
            `**Week ${outcome.before.week || 'ending'}** closed with **${outcome.before.points.toLocaleString()}** points.`,
            outcome.reset.goalMet
              ? `✅ Weekly goal met — **${outcome.reset.goalReward.toLocaleString()}** treasury points awarded.`
              : `Goal: **${outcome.before.points.toLocaleString()} / ${outcome.before.goal.toLocaleString()}** points.`,
          ];
          if (outcome.top.length) {
            lines.push('', '🏆 Top contributors:', ...outcome.top.map((entry, index) => (
              `**${index + 1}.** <@${entry.id}> — ${entry.points.toLocaleString()} pts`
            )));
          }
          if (outcome.clan.quests?.length) {
            lines.push('', '🎯 New quests:', ...outcome.clan.quests.map((quest) => (
              `${quest.icon} **${quest.title}** — ${quest.target.toLocaleString()} ${quest.metric} for ${quest.reward.toLocaleString()} pts`
            )));
          }
          await announceClan(ctx, guild, {
            embeds: [baseEmbed('cyan').setTitle('📊 Weekly clan digest').setDescription(lines.join('\n'))],
            always: true,
          });
        }

        if (outcome.settings.autoWar && outcome.settings.warsEnabled !== false && !outcome.clan.war) {
          await startWar(ctx, guild, {
            name: 'Weekly clan war',
            target: outcome.settings.warTarget,
            hours: outcome.settings.warDurationHours,
            treasuryReward: WAR_TREASURY_DEFAULT,
          }).catch(() => {});
        }
      },
    },
    {
      name: 'clan-voice-xp',
      schedule: '* * * * *',
      async handler(ctx, guild) {
        const settings = ctx.store.ensure(guild.id).settings.clan || {};
        for (const state of guild.voiceStates.cache.values()) {
          if (!state.channelId || state.selfDeaf || state.member?.user?.bot) continue;
          const channel = state.channel;
          if (!channel) continue;
          const humans = channel.members.filter((entry) => !entry.user.bot).size;
          if (humans < 2) continue;
          const now = Date.now();
          const result = await ctx.store.mutate(guild.id, (data) => {
            const clan = clanOf(data);
            const liveSettings = data.settings.clan || {};
            maybeResetWeek(clan, liveSettings, now);
            const member = ensureClanMember(clan, state.id, sortedRanks(clan)[0]?.id, now);
            member.voiceMinutes += 1;
            member.lastActive = now;

            let gain = { gainXp: 0, gainPoints: 0, streak: null };
            const amount = Math.max(0, Number(liveSettings.xpPerVoiceMinute) || 0);
            if (amount > 0) {
              gain = activityGain(clan, member, { xp: amount, voice: true, settings: liveSettings, now });
              advanceQuests(clan, 'xp', gain.gainXp, now);
            }
            advanceQuests(clan, 'voiceMinutes', 1, now);

            if (clan.war) {
              clan.war.contributions = clan.war.contributions || {};
              clan.war.contributions[state.id] = (clan.war.contributions[state.id] || 0) + VOICE_WAR_WEIGHT;
              if (warScore(clan.war) >= (Number(clan.war.target) || 0) && !clan.war.targetNotified) {
                clan.war.targetNotified = true;
              }
            }

            const progression = runProgression(clan, member, liveSettings, now, state.id);
            return { clan, settings: liveSettings, progression, gain };
          }).catch(() => null);
          if (!result) continue;
          await applyProgressionRewards(ctx, guild, state.id, result.clan, result.settings, result.progression);
        }
      },
    },
    {
      name: 'clan-inactivity',
      schedule: '0 9 * * *',
      async handler(ctx, guild) {
        const settings = ctx.store.ensure(guild.id).settings.clan || {};
        if (!settings.autoDemoteInactive) return;
        const threshold = Date.now() - Math.max(1, Number(settings.inactiveDays) || 30) * 86400000;
        const demotions = await ctx.store.mutate(guild.id, (data) => {
          const clan = clanOf(data);
          const ranks = sortedRanks(clan);
          const out = [];
          if (ranks.length < 2) return out;
          for (const member of Object.values(clan.members || {})) {
            if (!member || member.leftAt || !member.lastActive || member.lastActive >= threshold) continue;
            const currentIndex = ranks.findIndex((rank) => rank.id === member.rankId);
            if (currentIndex <= 0) continue;
            const target = ranks[currentIndex - 1];
            member.rankId = target.id;
            out.push({ userId: member.id, rankId: target.id, fromRankId: ranks[currentIndex].id });
            clan.promotions.push({
              userId: member.id,
              fromRankId: ranks[currentIndex].id,
              toRankId: target.id,
              at: Date.now(),
              by: null,
              reason: 'Inactivity demotion',
            });
          }
          trim(clan.promotions, MAX_LOG);
          return out;
        }).catch(() => []);
        for (const entry of demotions || []) {
          const member = await guild.members.fetch(entry.userId).catch(() => null);
          if (!member) continue;
          const clan = clanOf(ctx.store.ensure(guild.id));
          const target = rankForId(clan, entry.rankId);
          await applyRankRoles(guild, member, clan, target, { stack: settings.stackRankRoles });
          await announceClan(ctx, guild, {
            content: `💤 <@${entry.userId}> was demoted to **${target?.name || 'the previous rank'}** for inactivity.`,
          });
        }
      },
    },
    {
      name: 'clan-daily-snapshot',
      schedule: '5 0 * * *',
      async handler(ctx, guild) {
        await ctx.store.mutate(guild.id, (data) => {
          const clan = clanOf(data);
          snapshotDay(clan);
        }).catch(() => {});
      },
    },
    {
      name: 'clan-war-expire',
      schedule: '* * * * *',
      async handler(ctx, guild) {
        const clan = clanOf(ctx.store.ensure(guild.id));
        if (!clan.war) return;
        const summary = warSummary(clan.war);
        if (!summary?.expired) return;
        await finishWar(ctx, guild, { reason: 'War timer expired' }).catch(() => {});
      },
    },
  ],

  jobs: {
    async clan_action(ctx, job, guild) {
      const payload = job.payload || {};
      const action = payload.action;
      const userId = String(payload.userId || '');
      const by = payload.by || null;
      const needsUser = !['start_war', 'end_war', 'rotate_quests', 'buy_perk', 'snapshot'].includes(action);
      if (needsUser && !userId) throw new Error('clan_action requires a userId');

      if (action === 'promote' || action === 'demote' || action === 'set_rank') {
        const clan = clanOf(ctx.store.ensure(guild.id));
        let rank = rankForId(clan, payload.rankId);
        if (action === 'demote') {
          const ranks = sortedRanks(clan);
          const current = ranks.findIndex((entry) => entry.id === (clan.members?.[userId]?.rankId));
          rank = current > 0 ? ranks[current - 1] : null;
        }
        if (!rank) throw new Error('That rank does not exist');
        await setMemberRank(ctx, guild, userId, rank.id, {
          by,
          reason: payload.reason || 'Changed from dashboard',
        });
        return;
      }

      if (action === 'award_medal') {
        const result = await grantMedal(ctx, guild, userId, payload.medalId, {
          by,
          reason: payload.reason || 'Awarded from dashboard',
        });
        if (result?.error) throw new Error(result.error);
        return;
      }

      if (action === 'points') {
        await adjustMemberPoints(ctx, guild, userId, payload.amount);
        return;
      }

      if (action === 'note') {
        await ctx.store.mutate(guild.id, (data) => {
          const member = ensureClanMember(clanOf(data), userId, sortedRanks(clanOf(data))[0]?.id);
          member.notes = String(payload.note || '').slice(0, 500);
        });
        return;
      }

      if (action === 'kick') {
        const removed = await ctx.store.mutate(guild.id, (data) => {
          const clan = clanOf(data);
          const member = clan.members?.[userId];
          if (!member) return { error: 'That member is not on the clan roster.' };
          const rank = rankForId(clan, member.rankId);
          member.leftAt = Date.now();
          member.history = Array.isArray(member.history) ? member.history : [];
          member.history.push({ type: 'kicked', at: Date.now(), by });
          trim(member.history, 50);
          pushClanLog(clan, 'kick', { userId, by });
          return { rankRoleId: rank?.roleId || null, rankIds: (clan.ranks || []).map((entry) => entry.roleId).filter(Boolean) };
        });
        if (removed?.error) throw new Error(removed.error);
        const target = await guild.members.fetch(userId).catch(() => null);
        if (target && removed.rankIds?.length) {
          await target.roles.remove(removed.rankIds, 'Removed from clan roster').catch(() => {});
        }
        await announceClan(ctx, guild, {
          content: `🚪 <@${userId}> was removed from the clan roster.`,
          always: true,
        });
        return;
      }

      if (action === 'start_war') {
        const result = await startWar(ctx, guild, {
          name: payload.name,
          target: payload.target,
          hours: payload.hours,
          pointsPerUnit: payload.pointsPerUnit,
          treasuryReward: payload.treasuryReward,
          by,
        });
        if (result?.error) throw new Error(result.error);
        return;
      }

      if (action === 'end_war') {
        const result = await finishWar(ctx, guild, {
          by,
          reason: payload.reason || 'Ended from dashboard',
        });
        if (result?.error) throw new Error(result.error);
        return;
      }

      if (action === 'rotate_quests') {
        await ctx.store.mutate(guild.id, (data) => {
          const clan = clanOf(data);
          const settings = data.settings.clan || {};
          rotateQuests(clan, memberCount(clan));
          if (settings.questsEnabled === false) clan.quests = [];
        });
        await announceClan(ctx, guild, {
          embeds: [baseEmbed('cyan').setTitle('🎯 New clan quests').setDescription('A fresh set of weekly quests is live. Check `/clan quests`.')],
          always: true,
        });
        return;
      }

      if (action === 'buy_perk') {
        const result = await buyPerk(ctx, guild, payload.perk, { by });
        if (result?.error) throw new Error(result.error);
        return;
      }

      if (action === 'snapshot') {
        await ctx.store.mutate(guild.id, (data) => {
          snapshotDay(clanOf(data));
        });
        return;
      }

      throw new Error(`Unknown clan action "${action}"`);
    },
  },

  commands: [
    defineCommand({
      name: 'clan',
      description: 'Clan levels, ranks, medals, streaks, quests, wars and perks',
      category: 'Engagement',
      feature: 'clan',
      cooldown: 3,
      options: (b) => b
        .addSubcommand((s) => s.setName('profile').setDescription('Show a clan profile')
          .addUserOption((o) => o.setName('member').setDescription('Member to look up')))
        .addSubcommand((s) => s.setName('roster').setDescription('Show the clan roster')
          .addIntegerOption((o) => o.setName('size').setDescription('How many members (5-25)').setMinValue(5).setMaxValue(25)))
        .addSubcommand((s) => s.setName('leaderboard').setDescription('Top clan contributors')
          .addStringOption((o) => o.setName('metric').setDescription('What to rank by')
            .addChoices(
              { name: 'Points', value: 'points' },
              { name: 'Clan XP', value: 'xp' },
              { name: 'This week', value: 'weekly' },
              { name: 'Messages', value: 'messages' },
              { name: 'Voice minutes', value: 'voiceMinutes' },
              { name: 'Daily streak', value: 'streak' },
            ))
          .addIntegerOption((o) => o.setName('size').setDescription('How many members (5-25)').setMinValue(5).setMaxValue(25)))
        .addSubcommand((s) => s.setName('stats').setDescription('Clan overview, war and quest progress'))
        .addSubcommand((s) => s.setName('medals').setDescription('List every clan medal'))
        .addSubcommand((s) => s.setName('quests').setDescription('Show this week\'s clan quests'))
        .addSubcommand((s) => s.setName('perks').setDescription('Show the treasury and clan perks'))
        .addSubcommand((s) => s.setName('history').setDescription('Recent weekly clan recaps'))
        .addSubcommand((s) => s.setName('promote').setDescription('Promote a member (staff)')
          .addUserOption((o) => o.setName('member').setDescription('Member').setRequired(true))
          .addStringOption((o) => o.setName('rank').setDescription('Rank to assign').setAutocomplete(true)))
        .addSubcommand((s) => s.setName('demote').setDescription('Demote a member one rank (staff)')
          .addUserOption((o) => o.setName('member').setDescription('Member').setRequired(true)))
        .addSubcommand((s) => s.setName('award').setDescription('Award a medal (staff)')
          .addUserOption((o) => o.setName('member').setDescription('Member').setRequired(true))
          .addStringOption((o) => o.setName('medal').setDescription('Medal').setRequired(true).setAutocomplete(true))
          .addStringOption((o) => o.setName('reason').setDescription('Why they earned it')))
        .addSubcommand((s) => s.setName('points').setDescription('Add or remove clan points (staff)')
          .addUserOption((o) => o.setName('member').setDescription('Member').setRequired(true))
          .addIntegerOption((o) => o.setName('amount').setDescription('Points to add (negative removes)').setRequired(true).setMinValue(-1000000).setMaxValue(1000000))
          .addStringOption((o) => o.setName('reason').setDescription('Reason')))
        .addSubcommand((s) => s.setName('event').setDescription('Start or end a clan event (staff)')
          .addStringOption((o) => o.setName('action').setDescription('Start or end').setRequired(true)
            .addChoices({ name: 'Start', value: 'start' }, { name: 'End', value: 'end' }))
          .addStringOption((o) => o.setName('name').setDescription('Event name'))
          .addIntegerOption((o) => o.setName('points').setDescription('Points per contribution when it ends').setMinValue(0).setMaxValue(1000)))
        .addSubcommand((s) => s.setName('war').setDescription('Start, end or inspect a clan war (staff)')
          .addStringOption((o) => o.setName('action').setDescription('What to do').setRequired(true)
            .addChoices({ name: 'Status', value: 'status' }, { name: 'Start', value: 'start' }, { name: 'End', value: 'end' }))
          .addStringOption((o) => o.setName('name').setDescription('War name'))
          .addIntegerOption((o) => o.setName('target').setDescription('Score target').setMinValue(100).setMaxValue(1000000))
          .addIntegerOption((o) => o.setName('hours').setDescription('Duration in hours').setMinValue(1).setMaxValue(720)))
        .addSubcommand((s) => s.setName('perk').setDescription('Buy the next tier of a clan perk (staff)')
          .addStringOption((o) => o.setName('name').setDescription('Perk').setRequired(true).setAutocomplete(true)))
        .addSubcommand((s) => s.setName('kick').setDescription('Remove a member from the clan roster (staff)')
          .addUserOption((o) => o.setName('member').setDescription('Member').setRequired(true))
          .addStringOption((o) => o.setName('reason').setDescription('Reason')))
        .addSubcommand((s) => s.setName('note').setDescription('Save a private note about a member (staff)')
          .addUserOption((o) => o.setName('member').setDescription('Member').setRequired(true))
          .addStringOption((o) => o.setName('text').setDescription('Note').setRequired(true).setMaxLength(500))),
      async autocomplete(ctx, interaction) {
        const focused = interaction.options.getFocused(true);
        const sub = interaction.options.getSubcommand();
        const clan = clanOf(ctx.store.ensure(interaction.guildId));
        if (focused.name === 'rank') {
          return sortedRanks(clan)
            .filter((rank) => String(rank.name).toLowerCase().includes(String(focused.value).toLowerCase()))
            .map((rank) => ({ name: `${rank.name} (${rank.minXp} XP / ${rank.minPoints} pts)`, value: rank.name }));
        }
        if (focused.name === 'medal') {
          return (clan.medals || [])
            .filter((medal) => String(medal.name).toLowerCase().includes(String(focused.value).toLowerCase()))
            .map((medal) => ({ name: `${medal.icon || '🎖️'} ${medal.name}`, value: medal.name }));
        }
        if (focused.name === 'name' && sub === 'perk') {
          return CLAN_PERKS
            .filter((perk) => perk.key.includes(String(focused.value).toLowerCase())
              || perk.name.toLowerCase().includes(String(focused.value).toLowerCase()))
            .map((perk) => ({ name: `${perk.icon} ${perk.name}`, value: perk.key }));
        }
        return [];
      },
      async run(ctx, interaction) {
        const sub = interaction.options.getSubcommand();
        const guild = interaction.guild;
        const data = ctx.store.ensure(interaction.guildId);
        const clan = clanOf(data);
        const settings = data.settings.clan || {};

        if (['profile', 'roster', 'leaderboard', 'stats', 'medals', 'quests', 'perks', 'history'].includes(sub)) {
          return runReadCommand(ctx, interaction, sub, guild, clan, settings);
        }

        // Mutating subcommands are staff-only. Structural changes require admin.
        const needsAdmin = ['promote', 'demote', 'points', 'event', 'war', 'kick'].includes(sub);
        const allowed = hasPermission(ctx, interaction, needsAdmin ? 'admin' : 'staff');
        if (!allowed) {
          return replyError(interaction, `You need **${needsAdmin ? 'Administrator' : 'Staff'}** permission to use that clan action.`);
        }

        if (sub === 'promote') {
          const user = interaction.options.getUser('member', true);
          const rankInput = interaction.options.getString('rank');
          const ranks = sortedRanks(clan);
          const current = rankForId(clan, clan.members?.[user.id]?.rankId) || ranks[0];
          const target = rankInput
            ? rankByName(clan, rankInput)
            : ranks.find((rank) => (Number(rank.order) || 0) > (Number(current?.order) || 0));
          if (!target) return replyError(interaction, 'There is no higher rank to promote to. Add one from the dashboard.');
          const result = await setMemberRank(ctx, guild, user.id, target.id, {
            by: interaction.user.id,
            reason: `Promoted by ${interaction.user.username}`,
          });
          if (result?.error) return replyError(interaction, result.error);
          return replySuccess(interaction, `${user} is now **${result.target.name}**.`);
        }

        if (sub === 'demote') {
          const user = interaction.options.getUser('member', true);
          const ranks = sortedRanks(clan);
          const currentIndex = ranks.findIndex((rank) => rank.id === (clan.members?.[user.id]?.rankId));
          if (currentIndex <= 0) return replyError(interaction, 'That member is already at the lowest rank.');
          const target = ranks[currentIndex - 1];
          const result = await setMemberRank(ctx, guild, user.id, target.id, {
            by: interaction.user.id,
            reason: `Demoted by ${interaction.user.username}`,
          });
          if (result?.error) return replyError(interaction, result.error);
          return replySuccess(interaction, `${user} is now **${result.target.name}**.`);
        }

        if (sub === 'award') {
          const user = interaction.options.getUser('member', true);
          const medalInput = interaction.options.getString('medal', true);
          const medal = medalByName(clan, medalInput);
          if (!medal) return replyError(interaction, 'No medal with that name. Add medals from the dashboard.');
          const result = await grantMedal(ctx, guild, user.id, medal.id, {
            by: interaction.user.id,
            reason: interaction.options.getString('reason') || `Awarded by ${interaction.user.username}`,
          });
          if (result?.error) return replyError(interaction, result.error);
          return replySuccess(interaction, `${user} earned **${result.medal.name}** ${result.medal.icon || ''}`.trim());
        }

        if (sub === 'points') {
          const user = interaction.options.getUser('member', true);
          const amount = interaction.options.getInteger('amount', true);
          const result = await adjustMemberPoints(ctx, guild, user.id, amount);
          return replySuccess(interaction, `${user} now has **${result.points.toLocaleString()}** points (clan total ${result.total.toLocaleString()}).`);
        }

        if (sub === 'event') {
          const action = interaction.options.getString('action', true);
          const name = (interaction.options.getString('name') || 'Clan event').slice(0, 80);
          const points = Math.max(0, interaction.options.getInteger('points') ?? 10);
          if (action === 'start') {
            await ctx.store.mutate(interaction.guildId, (record) => {
              clanOf(record).event = {
                name,
                startedAt: Date.now(),
                points,
                contributions: {},
                startedBy: interaction.user.id,
              };
            });
            await announceClan(ctx, guild, { content: `⚔️ **${name}** has begun! Every message counts toward the clan event.`, always: true });
            return replySuccess(interaction, `Started **${name}** (${points} pts per contribution).`);
          }
          const summary = await ctx.store.mutate(interaction.guildId, (record) => {
            const live = clanOf(record);
            const event = live.event;
            if (!event) return { error: 'There is no active clan event to end.' };
            const contributions = event.contributions || {};
            const top = Object.entries(contributions)
              .sort((a, b) => b[1] - a[1])
              .slice(0, 10);
            let total = 0;
            for (const [userId, count] of Object.entries(contributions)) {
              const member = ensureClanMember(live, userId, sortedRanks(live)[0]?.id);
              const award = Math.max(0, Number(event.points) || 0) * count;
              member.points += award;
              member.weeklyPoints += award;
              total += award;
            }
            live.points += total;
            live.weeklyPoints += total;
            pushClanLog(live, 'event', { name: event.name, total, contributors: Object.keys(contributions).length });
            live.event = null;
            return { name: event.name, total, contributors: Object.keys(contributions).length, top };
          });
          if (summary?.error) return replyError(interaction, summary.error);
          const topLines = summary.top.length
            ? summary.top.map(([userId, count], index) => `**${index + 1}.** <@${userId}> — ${count} contributions`).join('\n')
            : 'No contributions this time.';
          await announceClan(ctx, guild, {
            embeds: [baseEmbed('success')
              .setTitle(`⚔️ ${summary.name} ended`)
              .setDescription(`**${summary.contributors}** members earned **${summary.total.toLocaleString()}** points.\n\n${topLines}`)],
            always: true,
          });
          return replySuccess(interaction, `Ended **${summary.name}** — ${summary.total.toLocaleString()} points awarded.`);
        }

        if (sub === 'war') {
          const action = interaction.options.getString('action', true);
          if (action === 'status') {
            return replyWarStatus(interaction, clan);
          }
          if (action === 'start') {
            const result = await startWar(ctx, guild, {
              name: interaction.options.getString('name') || 'Clan war',
              target: interaction.options.getInteger('target'),
              hours: interaction.options.getInteger('hours'),
              pointsPerUnit: 1,
              treasuryReward: WAR_TREASURY_DEFAULT,
              by: interaction.user.id,
            });
            if (result?.error) return replyError(interaction, result.error);
            return replySuccess(interaction, `Started **${result.war.name}** (${result.war.target.toLocaleString()} score, ends ${discordRelative(result.war.endsAt)}).`);
          }
          const result = await finishWar(ctx, guild, {
            by: interaction.user.id,
            reason: `Ended by ${interaction.user.username}`,
          });
          if (result?.error) return replyError(interaction, result.error);
          return replySuccess(interaction, `Ended **${result.record.name}** — ${result.total.toLocaleString()} points awarded.`);
        }

        if (sub === 'perk') {
          const name = interaction.options.getString('name', true);
          const perk = perkByKey(name) || perkByKey(String(name).toLowerCase());
          if (!perk) return replyError(interaction, 'Unknown perk. Check `/clan perks` for the catalog.');
          const result = await buyPerk(ctx, guild, perk.key, { by: interaction.user.id });
          if (result?.error) return replyError(interaction, result.error);
          return replySuccess(interaction, `**${result.perk.name}** is now tier **${result.level}/${result.perk.maxLevel}** until ${discordRelative(result.expiresAt)}.`);
        }

        if (sub === 'kick') {
          const user = interaction.options.getUser('member', true);
          const reason = interaction.options.getString('reason') || `Removed by ${interaction.user.username}`;
          const removed = await ctx.store.mutate(interaction.guildId, (record) => {
            const live = clanOf(record);
            const member = live.members?.[user.id];
            if (!member || member.leftAt) return { error: 'That member is not on the clan roster.' };
            const rankIds = (live.ranks || []).map((entry) => entry.roleId).filter(Boolean);
            member.leftAt = Date.now();
            member.history = Array.isArray(member.history) ? member.history : [];
            member.history.push({ type: 'kicked', at: Date.now(), by: interaction.user.id, reason });
            trim(member.history, 50);
            pushClanLog(live, 'kick', { userId: user.id, by: interaction.user.id, reason });
            return { rankIds };
          });
          if (removed?.error) return replyError(interaction, removed.error);
          const target = await guild.members.fetch(user.id).catch(() => null);
          if (target && removed.rankIds?.length) {
            await target.roles.remove(removed.rankIds, 'Removed from clan roster').catch(() => {});
          }
          await announceClan(ctx, guild, {
            content: `🚪 ${user} was removed from the clan roster.`,
            always: true,
          });
          return replySuccess(interaction, `${user} was removed from the clan roster.`);
        }

        if (sub === 'note') {
          const user = interaction.options.getUser('member', true);
          const text = interaction.options.getString('text', true);
          await ctx.store.mutate(interaction.guildId, (record) => {
            const live = clanOf(record);
            const member = ensureClanMember(live, user.id, sortedRanks(live)[0]?.id);
            member.notes = String(text).slice(0, 500);
          });
          return replySuccess(interaction, `Saved a note about ${user}.`);
        }

        return replyError(interaction, 'Unknown clan subcommand.');
      },
    }),
  ],
};

function progressBar(progress, target) {
  const ratio = Math.max(0, Math.min(1, (Number(progress) || 0) / Math.max(1, Number(target) || 1)));
  const filled = Math.round(ratio * 10);
  return `${'█'.repeat(filled)}${'░'.repeat(10 - filled)} ${Math.round(ratio * 100)}%`;
}

function replyWarStatus(interaction, clan) {
  const war = warSummary(clan.war);
  if (!war) return interaction.reply({ content: 'No clan war is running. Staff can start one with `/clan war action:Start`.', flags: MessageFlags.Ephemeral });
  const lines = [
    `**${war.score.toLocaleString()} / ${war.target.toLocaleString()}** score · ${war.percent}%`,
    progressBar(war.score, war.target),
    `Ends ${discordRelative(war.endsAt)} · ${formatDuration(war.remainingMs)} left`,
    war.won ? '🏆 Target reached — end the war to pay out.' : 'Keep chatting and sitting in voice to push the score.',
  ];
  if (war.leaders.length) {
    lines.push('', ...war.leaders.slice(0, 5).map((entry, index) => (
      `**${index + 1}.** <@${entry.userId}> — ${entry.score.toLocaleString()} score`
    )));
  }
  return interaction.reply({
    embeds: [baseEmbed(war.won ? 'success' : 'warn').setTitle(`⚔️ ${war.name}`).setDescription(lines.join('\n'))],
  });
}

async function runReadCommand(ctx, interaction, sub, guild, clan, settings) {
  if (sub === 'profile') {
    const user = interaction.options.getUser('member') || interaction.user;
    const member = clan.members?.[user.id] || {
      id: user.id,
      rankId: sortedRanks(clan)[0]?.id || null,
      xp: 0,
      points: 0,
      weeklyPoints: 0,
      messages: 0,
      voiceMinutes: 0,
      medals: [],
      joinedAt: null,
      streak: { days: 0, best: 0 },
    };
    return interaction.reply({ embeds: [memberProfileEmbed(guild, clan, member)] });
  }

  if (sub === 'roster') {
    const size = interaction.options.getInteger('size') || 15;
    const members = topMembers(clan, 'points', size);
    if (!members.length) return interaction.reply({ content: 'The roster is empty — start chatting to earn clan XP.', flags: MessageFlags.Ephemeral });
    const lines = members.map((member, index) => {
      const rank = rankForId(clan, member.rankId);
      const medalCount = (member.medals || []).length;
      const streak = member.streak?.days ? ` · 🔥 ${member.streak.days}d` : '';
      return `**${index + 1}.** <@${member.id}> — ${rank?.name || 'Unranked'} · ${(member.points || 0).toLocaleString()} pts${streak}${medalCount ? ` · 🎖️ ${medalCount}` : ''}`;
    });
    return interaction.reply({
      embeds: [baseEmbed('cyan')
        .setTitle(`🛡️ ${clanTitle(guild, clan)} roster`)
        .setDescription(lines.join('\n'))
        .setFooter({ text: `${memberCount(clan)} members · Level ${clanLevelProgress(clan.xp).level} · Prestige ${clanPrestige(clan).toLocaleString()}` })],
    });
  }

  if (sub === 'leaderboard') {
    const metric = interaction.options.getString('metric') || 'points';
    const size = interaction.options.getInteger('size') || 10;
    const key = metric === 'weekly' ? 'weeklyPoints' : metric === 'streak' ? 'streak' : metric;
    const members = [...activeMembers(clan)]
      .sort((a, b) => {
        const value = (member) => (key === 'streak' ? (member.streak?.days || 0) : (member[key] || 0));
        return value(b) - value(a);
      })
      .slice(0, size);
    if (!members.length) return interaction.reply({ content: 'No clan activity yet.', flags: MessageFlags.Ephemeral });
    const labels = {
      points: 'points',
      xp: 'clan XP',
      weeklyPoints: 'weekly points',
      messages: 'messages',
      voiceMinutes: 'voice minutes',
      streak: 'day streak',
    };
    const lines = members.map((member, index) => {
      const value = key === 'streak' ? (member.streak?.days || 0) : (member[key] || 0);
      return `**${index + 1}.** <@${member.id}> — ${value.toLocaleString()} ${labels[key] || key}`;
    });
    return interaction.reply({
      embeds: [baseEmbed('warn').setTitle(`🏆 Clan leaderboard · ${labels[key] || key}`).setDescription(lines.join('\n'))],
    });
  }

  if (sub === 'medals') {
    const medals = clan.medals || [];
    if (!medals.length) return interaction.reply({ content: 'No medals configured yet. Add some from the dashboard.', flags: MessageFlags.Ephemeral });
    const lines = medals.map((medal) => {
      const rule = medal.autoRule ? ` · auto at ${Number(medal.autoRule.threshold).toLocaleString()} ${medal.autoRule.type}` : '';
      const role = medal.roleId ? ` · <@&${medal.roleId}>` : '';
      return `${medal.icon || '🎖️'} **${medal.name}** — ${medal.description || 'No description'}${rule}${role}`;
    });
    return interaction.reply({
      embeds: [baseEmbed('cyan').setTitle('🎖️ Clan medals').setDescription(lines.join('\n'))],
    });
  }

  if (sub === 'quests') {
    const quests = clan.quests || [];
    if (!quests.length) return interaction.reply({ content: 'No quests are running. Staff can rotate them from the dashboard.', flags: MessageFlags.Ephemeral });
    const lines = quests.map((quest) => (
      `${quest.icon || '🎯'} **${quest.title}** ${quest.completedAt ? '✅' : ''}\n`
      + `${Number(quest.progress || 0).toLocaleString()} / ${Number(quest.target || 0).toLocaleString()} ${quest.metric}\n`
      + `${progressBar(quest.progress, quest.target)} · reward ${Number(quest.reward || 0).toLocaleString()} pts`
    ));
    return interaction.reply({
      embeds: [baseEmbed('cyan')
        .setTitle('🎯 Weekly clan quests')
        .setDescription(lines.join('\n\n'))
        .setFooter({ text: `Week ${clan.weekKey || isoWeekKey()}` })],
    });
  }

  if (sub === 'perks') {
    const treasury = clan.treasury || 0;
    const lines = [];
    for (const perk of ['xp', 'points', 'voice', 'streak'].map(perkByKey).filter(Boolean)) {
      const active = activePerk(clan, perk.key);
      const level = active?.level || 0;
      const cost = perkCost(perk.key, level);
      const state = level >= perk.maxLevel
        ? '✅ max tier'
        : active
          ? `tier ${level}/${perk.maxLevel} · ${discordRelative(active.expiresAt)} · next ${cost.toLocaleString()}`
          : `not active · ${cost.toLocaleString()} for tier 1`;
      lines.push(`${perk.icon} **${perk.name}** — ${perk.description}\n${state}`);
    }
    return interaction.reply({
      embeds: [baseEmbed('cyan')
        .setTitle('🏦 Clan treasury & perks')
        .setDescription(`Treasury: **${Number(treasury).toLocaleString()}** points\n\n${lines.join('\n\n')}`)
        .setFooter({ text: 'Buy with /clan perk · points accumulate from activity, wars and quests' })],
    });
  }

  if (sub === 'history') {
    const weeks = [...(clan.weeks || [])].reverse().slice(0, 8);
    if (!weeks.length) return interaction.reply({ content: 'No weekly history yet — it appears after the first weekly reset.', flags: MessageFlags.Ephemeral });
    const lines = weeks.map((week) => (
      `**${week.week}** — ${Number(week.points || 0).toLocaleString()} pts · ${week.active || 0} active`
      + (week.topUserId ? ` · top <@${week.topUserId}> (${Number(week.topPoints || 0).toLocaleString()})` : '')
    ));
    return interaction.reply({
      embeds: [baseEmbed('cyan').setTitle('📊 Weekly clan history').setDescription(lines.join('\n'))],
    });
  }

  // stats
  const ranks = sortedRanks(clan);
  const members = memberCount(clan);
  const activeWeek = Object.values(clan.members || {}).filter((member) => (member.weeklyPoints || 0) > 0).length;
  const activeToday = Object.values(clan.members || {}).filter((member) => member?.streak?.lastDay === new Date().toISOString().slice(0, 10)).length;
  const level = clanLevelProgress(clan.xp);
  const war = warSummary(clan.war);
  const quests = (clan.quests || []).filter((quest) => !quest.completedAt);
  const streakLeader = topMembers(clan, 'points', 50)
    .sort((a, b) => (b.streak?.days || 0) - (a.streak?.days || 0))[0] || null;
  const embed = baseEmbed('cyan')
    .setTitle(`🛡️ ${clanTitle(guild, clan)}`)
    .setDescription(clan.motto || 'No motto set yet — add one from the dashboard.')
    .addFields(
      { name: 'Level', value: `**${level.level}** · ${level.percent}%`, inline: true },
      { name: 'Prestige', value: `**${clanPrestige(clan).toLocaleString()}**`, inline: true },
      { name: 'Treasury', value: `**${(clan.treasury || 0).toLocaleString()}**`, inline: true },
      { name: 'Total points', value: `${(clan.points || 0).toLocaleString()}`, inline: true },
      { name: 'This week', value: `${(clan.weeklyPoints || 0).toLocaleString()} / ${(settings.weeklyGoal || 0).toLocaleString()}`, inline: true },
      { name: 'Clan XP', value: `${(clan.xp || 0).toLocaleString()} XP`, inline: true },
      { name: 'Members', value: `${members}`, inline: true },
      { name: 'Active today', value: `${activeToday}`, inline: true },
      { name: 'Active this week', value: `${activeWeek}`, inline: true },
      { name: 'Ranks', value: ranks.length ? ranks.map((entry) => entry.name).join(' → ') : 'None', inline: false },
    )
    .setFooter({ text: `Next level: ${level.current}/${level.needed} XP` });

  if (war) {
    embed.addFields({
      name: `⚔️ Active war · ${war.name}`,
      value: `${war.score.toLocaleString()} / ${war.target.toLocaleString()} (${war.percent}%) · ends ${discordRelative(war.endsAt)}`,
      inline: false,
    });
  }
  if (quests.length) {
    embed.addFields({
      name: '🎯 Open quests',
      value: quests.map((quest) => `${quest.icon || '•'} ${quest.title}: ${quest.progress}/${quest.target}`).join('\n'),
      inline: false,
    });
  }
  if (streakLeader?.streak?.days) {
    embed.addFields({ name: '🔥 Longest current streak', value: `<@${streakLeader.id}> — ${streakLeader.streak.days} days`, inline: false });
  }
  return interaction.reply({ embeds: [embed] });
}
