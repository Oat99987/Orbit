import { MessageFlags } from 'discord.js';
import { applyPlaceholders } from '@orbit/shared';
import { defineCommand } from '../core/commands.js';
import { card, v2Message } from '../core/components.js';
import { createCase } from '../utils/moderation.js';
import { getChannel } from '../utils/discord.js';
import {
  applyDetentionOverwrites,
  assignDetentionRole,
  resolveDetentionRole,
} from '../utils/detention.js';
import { replyError } from '../utils/responses.js';

const joinWindows = new Map();
const MAX_GUILDS = 2000;

function pruneJoinWindows(now = Date.now()) {
  for (const [guildId, entry] of joinWindows) {
    const windowMs = entry.windowMs || 60000;
    const fresh = entry.hits.filter((time) => now - time < windowMs);
    if (fresh.length) joinWindows.set(guildId, { hits: fresh, windowMs: entry.windowMs });
    else joinWindows.delete(guildId);
  }
  if (joinWindows.size > MAX_GUILDS) {
    const excess = joinWindows.size - MAX_GUILDS;
    let removed = 0;
    for (const key of joinWindows.keys()) {
      joinWindows.delete(key);
      if (++removed >= excess) break;
    }
  }
}

function recordJoin(guildId, now, windowMs) {
  const existing = joinWindows.get(guildId);
  const hits = (existing?.hits || []).filter((time) => now - time < windowMs);
  hits.push(now);
  joinWindows.set(guildId, { hits, windowMs });
  return hits.length;
}

async function alert(ctx, guild, settings, title, body, accent = '#EF4444') {
  const roleId = settings.alertRoleId;
  const ping = roleId && guild.roles.cache.has(roleId) ? `<@&${roleId}>` : '';
  for (const channelId of new Set([settings.alertChannelId, settings.logChannelId].filter(Boolean))) {
    const channel = await getChannel(guild, channelId);
    if (!channel?.isTextBased?.()) continue;
    const payload = v2Message(card({
      title,
      body: [ping || null, body].filter(Boolean).join('\n'),
      footer: `${guild.name} · raid protection`,
      accent,
    }));
    if (ping) payload.allowedMentions = { roles: [roleId] };
    await channel.send(payload).catch(() => {});
  }
}

async function lockdown(guild) {
  const channels = [...guild.channels.cache.values()].filter((channel) => channel.isTextBased?.() && channel.type !== 4);
  const locked = [];
  for (let index = 0; index < channels.length; index += 5) {
    const batch = channels.slice(index, index + 5);
    await Promise.allSettled(batch.map(async (channel) => {
      const ok = await channel.permissionOverwrites
        .edit(guild.roles.everyone, { SendMessages: false })
        .then(() => true)
        .catch(() => false);
      if (ok) locked.push(channel.id);
    }));
  }
  return locked;
}

async function unlock(guild, channelIds = []) {
  for (let index = 0; index < channelIds.length; index += 5) {
    const batch = channelIds.slice(index, index + 5);
    await Promise.allSettled(batch.map(async (channelId) => {
      const channel = guild.channels.cache.get(channelId) || (await guild.channels.fetch(channelId).catch(() => null));
      if (!channel?.permissionOverwrites) return;
      await channel.permissionOverwrites.edit(guild.roles.everyone, { SendMessages: null }).catch(() => {});
    }));
  }
}

export async function endRaid(ctx, guild, { moderator = null, reason = 'Raid ended' } = {}) {
  const data = ctx.store.ensure(guild.id);
  const settings = data.settings.raidProtection;
  const channels = data.data.raidProtection.lockdownChannels || [];
  if (channels.length) await unlock(guild, channels);
  const wasActive = data.data.raidProtection.active;
  await ctx.store.mutate(guild.id, (d) => {
    d.data.raidProtection.active = false;
    d.data.raidProtection.activeUntil = null;
    d.data.raidProtection.lockdownChannels = [];
  });
  if (wasActive) {
    await alert(ctx, guild, settings, '✅ Raid protection stood down', [
      `**Moderator:** ${moderator ? `${moderator}` : 'System'}`,
      `**Reason:** ${reason}`,
      `**Unlocked channels:** ${channels.length}`,
    ].join('\n'), '#10B981');
  }
  return { wasActive, unlocked: channels.length };
}

async function triggerRaid(ctx, guild, settings, currentMember, joinCount) {
  const now = Date.now();
  const minutes = Number(settings.lockdownMinutes) || 0;
  const activeUntil = minutes > 0 ? now + minutes * 60000 : null;
  const action = settings.action || 'lockdown';
  let locked = [];
  if (action === 'lockdown') locked = await lockdown(guild);

  await ctx.store.mutate(guild.id, (d) => {
    const state = d.data.raidProtection;
    state.active = true;
    state.activeUntil = activeUntil;
    state.triggeredAt = now;
    state.totalRaids = (state.totalRaids || 0) + 1;
    state.lockdownChannels = locked;
  });

  await alert(ctx, guild, settings, '🚨 Raid detected', [
    `**Joins:** ${joinCount} in ${settings.joinWindowSeconds || 30}s`,
    `**Action:** ${action}`,
    `**Auto-lift:** ${activeUntil ? `<t:${Math.floor(activeUntil / 1000)}:R>` : 'manual (/raid end)'}`,
    `**Locked channels:** ${locked.length}`,
  ].join('\n'), '#EF4444');

  if (currentMember) {
    await createCase(ctx, guild, {
      user: currentMember.user,
      moderator: ctx.client.user,
      action: 'security-raid',
      reason: `Join rate threshold exceeded (${joinCount} joins in ${settings.joinWindowSeconds || 30}s)`,
      dm: false,
      metadata: { action, lockedChannels: locked.length },
    });
    await punishJoin(ctx, guild, currentMember, settings, action, 'Raid protection');
  }
  ctx.client.emit('orbit:raid', { guildId: guild.id, active: true, action });
}

async function quarantineRaidJoin(ctx, guild, member, reason) {
  const data = ctx.store.ensure(guild.id);
  const settings = data.settings.quarantine;
  const role = await resolveDetentionRole(ctx, guild, 'quarantine', {
    roleId: settings.roleId,
    roleName: settings.roleName,
    autoCreateRole: settings.autoCreateRole,
  });
  if (!role) return false;
  await assignDetentionRole(ctx, guild, member, role, reason);
  await applyDetentionOverwrites(ctx, guild, role, {
    visibleChannelIds: settings.visibleChannelIds || [],
    blockSeeChannels: settings.blockSeeChannels !== false,
    restrictSend: settings.restrictSend !== false,
  });
  await ctx.store.mutate(guild.id, (d) => {
    d.data.quarantine.members[member.id] = {
      id: member.id,
      userId: member.id,
      quarantinedAt: Date.now(),
      expiresAt: null,
      previousRoleIds: [],
      roleId: role.id,
      moderatorId: null,
      reason,
    };
  });
  return true;
}

async function punishJoin(ctx, guild, member, settings, action, reason) {
  if (settings.dmBlocked) {
    const message = applyPlaceholders(settings.dmMessage || 'You cannot join {server} right now. Please try again later.', {
      user: member.user,
      member,
      guild,
    });
    await member.send({ content: message }).catch(() => {});
  }
  if (action === 'ban') {
    await guild.members.ban(member.id, { reason }).catch(() => {});
  } else if (action === 'quarantine') {
    const ok = await quarantineRaidJoin(ctx, guild, member, reason).catch(() => false);
    if (!ok) await member.kick(reason).catch(() => {});
  } else if (action === 'kick') {
    await member.kick(reason).catch(() => {});
  }
}

async function recordBlock(ctx, guild, member, reason, action) {
  await ctx.store.mutate(guild.id, (d) => {
    d.data.raidProtection.recentBlocks = [
      { userId: member.id, reason, action, at: Date.now() },
      ...(d.data.raidProtection.recentBlocks || []),
    ].slice(0, 50);
  });
  await createCase(ctx, guild, {
    user: member.user,
    moderator: ctx.client.user,
    action: 'raidprotection-block',
    reason,
    dm: false,
    metadata: { action },
  });
}

export default {
  key: 'raidProtection',
  events: {
    async guildMemberAdd(ctx, member) {
      const guild = member.guild;
      const data = ctx.store.ensure(guild.id);
      const settings = data.settings.raidProtection;
      const now = Date.now();
      const state = data.data.raidProtection;

      // Screen suspicious accounts before they count towards the join rate.
      const minAgeDays = Number(settings.accountAgeDays) || 0;
      if (minAgeDays > 0 && settings.kickYoungAccounts) {
        const ageDays = (now - member.user.createdTimestamp) / 86400000;
        if (ageDays < minAgeDays) {
          const reason = `Account age ${ageDays.toFixed(1)}d is below the ${minAgeDays}d minimum`;
          await punishJoin(ctx, guild, member, settings, 'kick', reason);
          await recordBlock(ctx, guild, member, reason, 'kick');
          await alert(ctx, guild, settings, '🛡️ Young account blocked', [
            `**Member:** ${member.user.tag} (\`${member.id}\`)`,
            `**Account age:** ${ageDays.toFixed(1)} day(s)`,
            `**Minimum:** ${minAgeDays} day(s)`,
          ].join('\n'), '#F59E0B');
          return;
        }
      }
      if (settings.blockNoAvatar && !member.user.avatar) {
        const reason = 'Account has no avatar';
        await punishJoin(ctx, guild, member, settings, 'kick', reason);
        await recordBlock(ctx, guild, member, reason, 'kick');
        return;
      }

      const action = settings.action || 'lockdown';
      const active = state.active && (!state.activeUntil || state.activeUntil > now);
      if (active) {
        if (settings.holdNewJoins && action !== 'lockdown') {
          await punishJoin(ctx, guild, member, settings, action, 'Server is under raid protection');
          await recordBlock(ctx, guild, member, 'Joined during an active raid', action);
        }
        return;
      }
      if (state.active && state.activeUntil && state.activeUntil <= now) {
        await endRaid(ctx, guild, { reason: 'Raid protection expired' });
      }

      const windowSeconds = Math.max(5, Number(settings.joinWindowSeconds) || 30);
      const count = recordJoin(guild.id, now, windowSeconds * 1000);
      if (count >= Math.max(2, Number(settings.joinThreshold) || 10)) {
        joinWindows.delete(guild.id);
        await triggerRaid(ctx, guild, settings, member, count);
      }
    },
  },
  crons: [
    {
      name: 'raid-protection-expiry',
      schedule: '* * * * *',
      handler: async (ctx, guild) => {
        pruneJoinWindows();
        const state = ctx.store.ensure(guild.id).data.raidProtection;
        if (state.active && state.activeUntil && state.activeUntil <= Date.now()) {
          await endRaid(ctx, guild, { reason: 'Raid protection expired' });
        }
      },
    },
  ],
  commands: [
    defineCommand({
      name: 'raid',
      description: 'Inspect, start or end raid protection',
      category: 'Moderation',
      feature: 'raidProtection',
      permission: 'mod',
      options: (b) => b
        .addSubcommand((s) => s.setName('status').setDescription('Show the raid protection status'))
        .addSubcommand((s) => s.setName('start').setDescription('Manually activate raid protection')
          .addStringOption((o) => o.setName('action').setDescription('Action to apply').addChoices(
            { name: 'Lockdown', value: 'lockdown' },
            { name: 'Quarantine', value: 'quarantine' },
            { name: 'Kick', value: 'kick' },
            { name: 'Ban', value: 'ban' },
          )))
        .addSubcommand((s) => s.setName('end').setDescription('Stand down and unlock channels')),
      async run(ctx, interaction) {
        const sub = interaction.options.getSubcommand();
        const data = ctx.store.ensure(interaction.guildId);
        const settings = data.settings.raidProtection;

        if (sub === 'status') {
          const state = data.data.raidProtection;
          const active = state.active && (!state.activeUntil || state.activeUntil > Date.now());
          return interaction.reply(v2Message(card({
            title: active ? '🚨 Raid protection ACTIVE' : '🛡️ Raid protection idle',
            body: [
              `**Threshold:** ${settings.joinThreshold} joins / ${settings.joinWindowSeconds}s`,
              `**Action:** ${settings.action}`,
              `**Auto-lift:** ${settings.lockdownMinutes ? `${settings.lockdownMinutes} minute(s)` : 'manual'}`,
              `**Minimum account age:** ${settings.accountAgeDays || 0} day(s)`,
              `**Active since:** ${state.triggeredAt ? `<t:${Math.floor(state.triggeredAt / 1000)}:R>` : '—'}`,
              `**Ends:** ${state.activeUntil ? `<t:${Math.floor(state.activeUntil / 1000)}:R>` : active ? 'until /raid end' : '—'}`,
              `**Total raids:** ${state.totalRaids || 0}`,
            ].join('\n'),
            accent: active ? '#EF4444' : '#22D3EE',
          }), { ephemeral: true }));
        }

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        if (sub === 'end') {
          const result = await endRaid(ctx, interaction.guild, { moderator: interaction.user, reason: 'Manually stood down' });
          return interaction.editReply({ content: result.wasActive ? `✅ Raid protection stood down (${result.unlocked} channels unlocked).` : 'Raid protection was not active.' });
        }

        const action = interaction.options.getString('action') || settings.action || 'lockdown';
        let locked = [];
        if (action === 'lockdown') locked = await lockdown(interaction.guild);
        const minutes = Number(settings.lockdownMinutes) || 0;
        await ctx.store.mutate(interaction.guildId, (d) => {
          const state = d.data.raidProtection;
          state.active = true;
          state.activeUntil = minutes > 0 ? Date.now() + minutes * 60000 : null;
          state.triggeredAt = Date.now();
          state.totalRaids = (state.totalRaids || 0) + 1;
          state.lockdownChannels = locked;
        });
        await alert(ctx, interaction.guild, settings, '🚨 Raid protection activated', [
          `**Moderator:** ${interaction.user}`,
          `**Action:** ${action}`,
          `**Locked channels:** ${locked.length}`,
        ].join('\n'), '#EF4444');
        return interaction.editReply({ content: `🚨 Raid protection active (${action}${locked.length ? `, ${locked.length} channels locked` : ''}).` });
      },
    }),
  ],
};
