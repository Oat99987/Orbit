import { MessageFlags } from 'discord.js';
import { levelFromXp, levelProgress } from '@orbit/shared';
import { defineCommand } from '../core/commands.js';
import { baseEmbed } from '../core/embeds.js';
import { hasPermission } from '../core/permissions.js';
import { getChannel } from '../utils/discord.js';
import { replyError, replySuccess } from '../utils/responses.js';

const MAX_LOG = 250;
const MAX_EVENT_CONTRIBUTIONS = 500;

function trim(list, max) {
  if (Array.isArray(list) && list.length > max) list.splice(0, list.length - max);
}

function sortedRanks(clan) {
  return [...(clan.ranks || [])].sort((a, b) => (
    (Number(a.order) || 0) - (Number(b.order) || 0)
    || (Number(a.minXp) || 0) - (Number(b.minXp) || 0)
  ));
}

function rankForId(clan, rankId) {
  return (clan.ranks || []).find((rank) => rank.id === rankId) || null;
}

function rankByName(clan, name) {
  const needle = String(name || '').trim().toLowerCase();
  if (!needle) return null;
  return (clan.ranks || []).find((rank) => (
    String(rank.id).toLowerCase() === needle || String(rank.name).toLowerCase() === needle
  )) || null;
}

function medalByName(clan, name) {
  const needle = String(name || '').trim().toLowerCase();
  if (!needle) return null;
  return (clan.medals || []).find((medal) => (
    String(medal.id).toLowerCase() === needle || String(medal.name).toLowerCase() === needle
  )) || null;
}

function ensureMember(clan, userId) {
  if (!clan.members) clan.members = {};
  if (!clan.members[userId]) {
    const base = sortedRanks(clan)[0];
    clan.members[userId] = {
      id: userId,
      joinedAt: Date.now(),
      rankId: base?.id || null,
      xp: 0,
      points: 0,
      weeklyPoints: 0,
      messages: 0,
      voiceMinutes: 0,
      lastActive: Date.now(),
      lastMessageXp: 0,
      medals: [],
      notes: '',
      history: [],
    };
  }
  return clan.members[userId];
}

const weekCache = { at: 0, key: '' };

function isoWeekKey() {
  const now = Date.now();
  if (now - weekCache.at < 60_000) return weekCache.key;
  const d = new Date();
  const utc = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const week = Math.ceil((((utc - yearStart) / 86400000) + 1) / 7);
  weekCache.at = now;
  weekCache.key = `${utc.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
  return weekCache.key;
}

/** Reset weekly counters once per ISO week. Returns true when a reset ran. */
function maybeResetWeek(clan) {
  const key = isoWeekKey();
  if (clan.weekKey === key) return false;
  clan.weekKey = key;
  clan.weeklyPoints = 0;
  for (const member of Object.values(clan.members || {})) member.weeklyPoints = 0;
  return true;
}

function qualifies(clan, member) {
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

function clanLevel(clan) {
  return Math.max(1, levelFromXp(clan.xp || 0));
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

function clanTitle(guild, clan) {
  return clan.name || `${guild.name} Clan`;
}

function progressLine(clan) {
  const level = clanLevel(clan);
  const progress = levelProgress(clan.xp || 0, levelFromXp(clan.xp || 0));
  return `Level **${level}** · ${progress.current}/${progress.needed} XP to next (${progress.percent}%)`;
}

/**
 * Rank a member, apply the Discord role and announce it. Used by the slash
 * command, automatic promotions and dashboard jobs.
 */
export async function setMemberRank(ctx, guild, userId, rankId, { by = null, reason = 'Manual promotion' } = {}) {
  const outcome = await ctx.store.mutate(guild.id, (data) => {
    const clan = data.data.clan;
    maybeResetWeek(clan);
    const settings = data.settings.clan || {};
    const member = ensureMember(clan, userId);
    const target = rankForId(clan, rankId);
    if (!target) return { error: 'That rank no longer exists.' };
    const previous = rankForId(clan, member.rankId) || null;
    if (previous?.id === target.id) return { error: `That member is already **${target.name}**.` };
    member.rankId = target.id;
    const bonus = Math.max(0, Number(settings.promotionBonus) || 0);
    if (bonus) {
      member.points = (member.points || 0) + bonus;
      member.weeklyPoints = (member.weeklyPoints || 0) + bonus;
      clan.points = (clan.points || 0) + bonus;
      clan.weeklyPoints = (clan.weeklyPoints || 0) + bonus;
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
    const clan = data.data.clan;
    const settings = data.settings.clan || {};
    if (settings.medalsEnabled === false) return { error: 'Medals are disabled on this server.' };
    const medal = (clan.medals || []).find((entry) => (
      entry.id === medalId || String(entry.name).toLowerCase() === String(medalId).toLowerCase()
    ));
    if (!medal) return { error: 'That medal does not exist.' };
    const member = ensureMember(clan, userId);
    if ((member.medals || []).some((entry) => entry.medalId === medal.id)) {
      return { error: `That member already has **${medal.name}**.` };
    }
    member.medals.push({
      medalId: medal.id,
      awardedAt: Date.now(),
      by,
      reason: String(reason || '').slice(0, 200),
    });
    trim(member.medals, 100);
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
  const clan = data.data.clan;
  const settings = data.settings.clan || {};
  if (settings.autoPromote === false) return null;
  const member = clan.members?.[userId];
  if (!member) return null;
  const current = rankForId(clan, member.rankId);
  const candidate = qualifies(clan, member);
  if (!candidate || (current && (Number(candidate.order) || 0) <= (Number(current.order) || 0))) return null;
  const outcome = await setMemberRank(ctx, guild, userId, candidate.id, { by: null, reason: 'Automatic promotion' });
  return outcome?.error ? null : outcome;
}

export async function adjustMemberPoints(ctx, guild, userId, amount) {
  const result = await ctx.store.mutate(guild.id, (data) => {
    const clan = data.data.clan;
    maybeResetWeek(clan);
    const member = ensureMember(clan, userId);
    const delta = Math.trunc(Number(amount) || 0);
    member.points = Math.max(0, (member.points || 0) + delta);
    if (delta > 0) member.weeklyPoints = (member.weeklyPoints || 0) + delta;
    clan.points = Math.max(0, (clan.points || 0) + delta);
    if (delta > 0) clan.weeklyPoints = (clan.weeklyPoints || 0) + delta;
    member.lastActive = Date.now();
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

function memberProfileEmbed(guild, clan, member) {
  const rank = rankForId(clan, member.rankId) || sortedRanks(clan)[0];
  const medals = (member.medals || [])
    .map((entry) => (clan.medals || []).find((medal) => medal.id === entry.medalId))
    .filter(Boolean);
  const progress = levelProgress(member.xp || 0, levelFromXp(member.xp || 0));
  const embed = baseEmbed(rank?.color || 'cyan')
    .setTitle(`🛡️ ${clanTitle(guild, clan)}`)
    .setDescription(member.notes ? `*${member.notes}*` : (clan.motto || 'No motto set yet.'))
    .addFields(
      { name: 'Rank', value: rank ? `**${rank.name}**` : 'Unranked', inline: true },
      { name: 'Level', value: `**${Math.max(1, progress.level)}**`, inline: true },
      { name: 'Points', value: `**${(member.points || 0).toLocaleString()}**`, inline: true },
      { name: 'Clan XP', value: `${(member.xp || 0).toLocaleString()} XP`, inline: true },
      { name: 'This week', value: `${(member.weeklyPoints || 0).toLocaleString()} pts`, inline: true },
      { name: 'Messages', value: `${(member.messages || 0).toLocaleString()}`, inline: true },
      { name: 'Medals', value: medals.length ? medals.map((medal) => `${medal.icon || '🎖️'} ${medal.name}`).join('\n') : 'None yet', inline: false },
    )
    .setFooter({ text: `Member since ${new Date(member.joinedAt || Date.now()).toLocaleDateString()}` });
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
      const settings = ctx.store.ensure(guildId).settings.clan || {};
      const now = Date.now();
      const cooldownMs = Math.max(0, Number(settings.messageCooldownSeconds ?? 60)) * 1000;

      const result = await ctx.store.mutate(guildId, (data) => {
        const clan = data.data.clan;
        const liveSettings = data.settings.clan || {};
        maybeResetWeek(clan);
        const member = ensureMember(clan, message.author.id);
        member.messages = (member.messages || 0) + 1;
        member.lastActive = now;
        if (clan.event) {
          clan.event.contributions = clan.event.contributions || {};
          clan.event.contributions[message.author.id] = (clan.event.contributions[message.author.id] || 0) + 1;
          const keys = Object.keys(clan.event.contributions);
          if (keys.length > MAX_EVENT_CONTRIBUTIONS) {
            for (const key of keys.slice(0, keys.length - MAX_EVENT_CONTRIBUTIONS)) delete clan.event.contributions[key];
          }
        }

        const canEarn = now - (member.lastMessageXp || 0) >= cooldownMs;
        if (canEarn) {
          const xp = Math.max(0, Number(liveSettings.xpPerMessage) || 0);
          const points = Math.max(0, Number(liveSettings.pointsPerMessage) || 0);
          member.lastMessageXp = now;
          member.xp = (member.xp || 0) + xp;
          member.points = (member.points || 0) + points;
          member.weeklyPoints = (member.weeklyPoints || 0) + points;
          clan.xp = (clan.xp || 0) + xp;
          clan.points = (clan.points || 0) + points;
          clan.weeklyPoints = (clan.weeklyPoints || 0) + points;
        }

        const earnedMedals = liveSettings.medalsEnabled === false ? [] : earnedAutoMedals(clan, member);
        for (const medal of earnedMedals) {
          member.medals.push({ medalId: medal.id, awardedAt: now, by: null, reason: 'Automatic milestone' });
        }
        trim(member.medals, 100);

        let promotedTo = null;
        let previousRank = null;
        if (liveSettings.autoPromote !== false) {
          const current = rankForId(clan, member.rankId);
          const candidate = qualifies(clan, member);
          if (candidate && (!current || (Number(candidate.order) || 0) > (Number(current.order) || 0))) {
            previousRank = current;
            promotedTo = candidate;
            member.rankId = candidate.id;
            const bonus = Math.max(0, Number(liveSettings.promotionBonus) || 0);
            if (bonus) {
              member.points += bonus;
              member.weeklyPoints += bonus;
              clan.points += bonus;
              clan.weeklyPoints += bonus;
            }
            clan.promotions.push({
              userId: message.author.id,
              fromRankId: current?.id || null,
              toRankId: candidate.id,
              at: now,
              by: null,
              reason: 'Automatic promotion',
            });
            trim(clan.promotions, MAX_LOG);
          }
        }

        return { clan, settings: liveSettings, member, earnedMedals, promotedTo, previousRank };
      });

      if (!result?.promotedTo && !result?.earnedMedals?.length) return;
      if (!message.guild) return;

      const needsMember = result.promotedTo
        || result.earnedMedals.some((medal) => medal.roleId);
      const member = needsMember
        ? await message.guild.members.fetch(message.author.id).catch(() => null)
        : null;
      if (result.promotedTo) {
        await applyRankRoles(message.guild, member, result.clan, result.promotedTo, {
          stack: result.settings.stackRankRoles,
        });
        await announceClan(ctx, message.guild, {
          embeds: [baseEmbed(result.promotedTo.color || 'cyan')
            .setTitle('⬆️ Promotion')
            .setDescription(`<@${message.author.id}> has been promoted to **${result.promotedTo.name}**!`)
            .setFooter({ text: `Clan level ${clanLevel(result.clan)}` })],
        });
      }
      for (const medal of result.earnedMedals) {
        if (medal.roleId && member) await assignRole(message.guild, member, medal.roleId, 'Clan medal');
        await announceClan(ctx, message.guild, {
          content: `${medal.icon || '🎖️'} <@${message.author.id}> earned **${medal.name}**!`,
        });
      }
    },

    async guildMemberAdd(ctx, member) {
      if (member.user.bot) return;
      const result = await ctx.store.mutate(member.guild.id, (data) => {
        const clan = data.data.clan;
        const settings = data.settings.clan || {};
        const record = ensureMember(clan, member.id);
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
        const clan = data.data.clan;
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
        await ctx.store.mutate(guild.id, (data) => {
          const clan = data.data.clan;
          maybeResetWeek(clan);
        });
      },
    },
    {
      name: 'clan-voice-xp',
      schedule: '* * * * *',
      async handler(ctx, guild) {
        const settings = ctx.store.ensure(guild.id).settings.clan || {};
        const amount = Math.max(0, Number(settings.xpPerVoiceMinute) || 0);
        if (amount <= 0) return;
        for (const state of guild.voiceStates.cache.values()) {
          if (!state.channelId || state.selfDeaf || state.member?.user?.bot) continue;
          const channel = state.channel;
          if (!channel) continue;
          const humans = channel.members.filter((entry) => !entry.user.bot).size;
          if (humans < 2) continue;
          await ctx.store.mutate(guild.id, (data) => {
            const clan = data.data.clan;
            maybeResetWeek(clan);
            const member = ensureMember(clan, state.id);
            member.voiceMinutes = (member.voiceMinutes || 0) + 1;
            member.xp = (member.xp || 0) + amount;
            member.lastActive = Date.now();
            clan.xp = (clan.xp || 0) + amount;
            const earned = settings.medalsEnabled === false ? [] : earnedAutoMedals(clan, member);
            for (const medal of earned) {
              member.medals.push({ medalId: medal.id, awardedAt: Date.now(), by: null, reason: 'Automatic milestone' });
            }
            trim(member.medals, 100);
          }).catch(() => {});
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
          const clan = data.data.clan;
          const ranks = sortedRanks(clan);
          const out = [];
          if (ranks.length < 2) return out;
          for (const member of Object.values(clan.members || {})) {
            if (member.leftAt || !member.lastActive || member.lastActive >= threshold) continue;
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
          const clan = ctx.store.ensure(guild.id).data.clan;
          const target = rankForId(clan, entry.rankId);
          await applyRankRoles(guild, member, clan, target, { stack: settings.stackRankRoles });
          await announceClan(ctx, guild, {
            content: `💤 <@${entry.userId}> was demoted to **${target?.name || 'the previous rank'}** for inactivity.`,
          });
        }
      },
    },
  ],

  jobs: {
    async clan_action(ctx, job, guild) {
      const payload = job.payload || {};
      const action = payload.action;
      const userId = String(payload.userId || '');
      if (!userId) throw new Error('clan_action requires a userId');

      if (action === 'promote' || action === 'demote' || action === 'set_rank') {
        const clan = ctx.store.ensure(guild.id).data.clan;
        let rank = rankForId(clan, payload.rankId);
        if (action === 'demote') {
          const ranks = sortedRanks(clan);
          const current = ranks.findIndex((entry) => entry.id === (clan.members?.[userId]?.rankId));
          rank = current > 0 ? ranks[current - 1] : null;
        }
        if (!rank) throw new Error('That rank does not exist');
        await setMemberRank(ctx, guild, userId, rank.id, {
          by: payload.by || null,
          reason: payload.reason || 'Changed from dashboard',
        });
        return;
      }

      if (action === 'award_medal') {
        const result = await grantMedal(ctx, guild, userId, payload.medalId, {
          by: payload.by || null,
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
          const member = ensureMember(data.data.clan, userId);
          member.notes = String(payload.note || '').slice(0, 500);
        });
        return;
      }

      throw new Error(`Unknown clan action "${action}"`);
    },
  },

  commands: [
    defineCommand({
      name: 'clan',
      description: 'Clan levels, ranks, promotions, medals, events and the roster',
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
            .addChoices({ name: 'Points', value: 'points' }, { name: 'Clan XP', value: 'xp' }, { name: 'This week', value: 'weekly' }))
          .addIntegerOption((o) => o.setName('size').setDescription('How many members (5-25)').setMinValue(5).setMaxValue(25)))
        .addSubcommand((s) => s.setName('stats').setDescription('Clan overview and progress'))
        .addSubcommand((s) => s.setName('medals').setDescription('List every clan medal'))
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
        .addSubcommand((s) => s.setName('note').setDescription('Save a private note about a member (staff)')
          .addUserOption((o) => o.setName('member').setDescription('Member').setRequired(true))
          .addStringOption((o) => o.setName('text').setDescription('Note').setRequired(true).setMaxLength(500))),
      async autocomplete(ctx, interaction) {
        const focused = interaction.options.getFocused(true);
        const clan = ctx.store.ensure(interaction.guildId).data.clan;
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
        return [];
      },
      async run(ctx, interaction) {
        const sub = interaction.options.getSubcommand();
        const guild = interaction.guild;
        const data = ctx.store.ensure(interaction.guildId);
        const clan = data.data.clan;
        const settings = data.settings.clan || {};

        if (sub === 'profile' || sub === 'roster' || sub === 'leaderboard' || sub === 'stats' || sub === 'medals') {
          return runReadCommand(interaction, sub, guild, clan, settings);
        }

        // Mutating subcommands are staff-only. `promote`/`demote`/`points`/`event`
        // require admin; `award`/`note` require staff.
        const needsAdmin = ['promote', 'demote', 'points', 'event'].includes(sub);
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
              record.data.clan.event = {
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
            const live = record.data.clan;
            const event = live.event;
            if (!event) return { error: 'There is no active clan event to end.' };
            const contributions = event.contributions || {};
            const top = Object.entries(contributions)
              .sort((a, b) => b[1] - a[1])
              .slice(0, 10);
            let total = 0;
            for (const [userId, count] of Object.entries(contributions)) {
              const member = ensureMember(live, userId);
              const award = Math.max(0, Number(event.points) || 0) * count;
              member.points = (member.points || 0) + award;
              member.weeklyPoints = (member.weeklyPoints || 0) + award;
              total += award;
            }
            live.points = (live.points || 0) + total;
            live.weeklyPoints = (live.weeklyPoints || 0) + total;
            live.ledger.push({ type: 'event', name: event.name, at: Date.now(), total, contributors: Object.keys(contributions).length });
            trim(live.ledger, MAX_LOG);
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

        if (sub === 'note') {
          const user = interaction.options.getUser('member', true);
          const text = interaction.options.getString('text', true);
          await ctx.store.mutate(interaction.guildId, (record) => {
            const member = ensureMember(record.data.clan, user.id);
            member.notes = String(text).slice(0, 500);
          });
          return replySuccess(interaction, `Saved a note about ${user}.`);
        }

        return replyError(interaction, 'Unknown clan subcommand.');
      },
    }),
  ],
};

async function runReadCommand(interaction, sub, guild, clan, settings) {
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
    };
    return interaction.reply({ embeds: [memberProfileEmbed(guild, clan, member)] });
  }

  if (sub === 'roster') {
    const size = interaction.options.getInteger('size') || 15;
    const members = Object.values(clan.members || {})
      .filter((member) => !member.leftAt)
      .sort((a, b) => (b.points || 0) - (a.points || 0))
      .slice(0, size);
    if (!members.length) return interaction.reply({ content: 'The roster is empty — start chatting to earn clan XP.', flags: MessageFlags.Ephemeral });
    const lines = members.map((member, index) => {
      const rank = rankForId(clan, member.rankId);
      const medalCount = (member.medals || []).length;
      return `**${index + 1}.** <@${member.id}> — ${rank?.name || 'Unranked'} · ${(member.points || 0).toLocaleString()} pts${medalCount ? ` · 🎖️ ${medalCount}` : ''}`;
    });
    return interaction.reply({
      embeds: [baseEmbed('cyan')
        .setTitle(`🛡️ ${clanTitle(guild, clan)} roster`)
        .setDescription(lines.join('\n'))
        .setFooter({ text: `${Object.keys(clan.members || {}).length} members · Level ${clanLevel(clan)}` })],
    });
  }

  if (sub === 'leaderboard') {
    const metric = interaction.options.getString('metric') || 'points';
    const size = interaction.options.getInteger('size') || 10;
    const key = metric === 'weekly' ? 'weeklyPoints' : metric === 'xp' ? 'xp' : 'points';
    const members = Object.values(clan.members || {})
      .filter((member) => !member.leftAt)
      .sort((a, b) => (b[key] || 0) - (a[key] || 0))
      .slice(0, size);
    if (!members.length) return interaction.reply({ content: 'No clan activity yet.', flags: MessageFlags.Ephemeral });
    const label = metric === 'weekly' ? 'this week' : metric === 'xp' ? 'clan XP' : 'points';
    const lines = members.map((member, index) => (
      `**${index + 1}.** <@${member.id}> — ${(member[key] || 0).toLocaleString()} ${label}`
    ));
    return interaction.reply({
      embeds: [baseEmbed('warn').setTitle(`🏆 Clan leaderboard · ${label}`).setDescription(lines.join('\n'))],
    });
  }

  if (sub === 'medals') {
    const medals = clan.medals || [];
    if (!medals.length) return interaction.reply({ content: 'No medals configured yet. Add some from the dashboard.', flags: MessageFlags.Ephemeral });
    const lines = medals.map((medal) => {
      const rule = medal.autoRule ? ` · auto at ${medal.autoRule.threshold.toLocaleString()} ${medal.autoRule.type}` : '';
      const role = medal.roleId ? ` · <@&${medal.roleId}>` : '';
      return `${medal.icon || '🎖️'} **${medal.name}** — ${medal.description || 'No description'}${rule}${role}`;
    });
    return interaction.reply({
      embeds: [baseEmbed('cyan').setTitle('🎖️ Clan medals').setDescription(lines.join('\n'))],
    });
  }

  // stats
  const rank = sortedRanks(clan);
  const memberCount = Object.values(clan.members || {}).filter((member) => !member.leftAt).length;
  const activeWeek = Object.values(clan.members || {}).filter((member) => (member.weeklyPoints || 0) > 0).length;
  const progress = levelProgress(clan.xp || 0, levelFromXp(clan.xp || 0));
  const embed = baseEmbed('cyan')
    .setTitle(`🛡️ ${clanTitle(guild, clan)}`)
    .setDescription(clan.motto || 'No motto set yet — add one from the dashboard.')
    .addFields(
      { name: 'Clan level', value: `**${clanLevel(clan)}**`, inline: true },
      { name: 'Clan XP', value: `${(clan.xp || 0).toLocaleString()} XP`, inline: true },
      { name: 'Total points', value: `${(clan.points || 0).toLocaleString()}`, inline: true },
      { name: 'This week', value: `${(clan.weeklyPoints || 0).toLocaleString()} / ${(settings.weeklyGoal || 0).toLocaleString()}`, inline: true },
      { name: 'Members', value: `${memberCount}`, inline: true },
      { name: 'Active this week', value: `${activeWeek}`, inline: true },
      { name: 'Ranks', value: rank.length ? rank.map((entry) => entry.name).join(' → ') : 'None', inline: false },
    )
    .setFooter({ text: `Next level: ${progress.current}/${progress.needed} XP` });
  if (clan.event) {
    embed.addFields({ name: '⚔️ Active event', value: `**${clan.event.name}** · ${clan.event.points} pts per contribution`, inline: false });
  }
  return interaction.reply({ embeds: [embed] });
}
