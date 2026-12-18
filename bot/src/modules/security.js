import { AuditLogEvent, MessageFlags } from 'discord.js';
import { defineCommand } from '../core/commands.js';
import { baseEmbed } from '../core/embeds.js';
import { createCase } from '../utils/moderation.js';
import { getChannel } from '../utils/discord.js';
import { replyError, replySuccess } from '../utils/responses.js';
import { pruneOlderThan, pruneWindows } from '../utils/memory.js';

const joinWindows = new Map();
const nukeWindows = new Map();
const raidCooldowns = new Map();

async function alert(ctx, guild, title, description) {
  const settings = ctx.store.ensure(guild.id).settings.security;
  const channel = await getChannel(guild, settings.alertChannelId);
  if (channel?.isTextBased?.()) {
    await channel.send({ embeds: [baseEmbed('error').setTitle(`🚨 ${title}`).setDescription(description)] }).catch(() => {});
  }
  ctx.logger.warn(`${title} in ${guild.id}: ${description}`);
}

export async function setLockdown(ctx, guild, enabled) {
  const channels = [...guild.channels.cache.values()].filter((c) => c.isTextBased?.() && c.type !== 4);
  const changed = [];
  for (const channel of channels) {
    const ok = await channel.permissionOverwrites
      .edit(guild.roles.everyone, { SendMessages: enabled ? false : null })
      .then(() => true)
      .catch(() => false);
    if (ok) changed.push(channel.id);
  }
  await ctx.store.mutate(guild.id, (data) => {
    data.data.security.lockdown = enabled;
    data.data.security.lockedChannels = enabled ? changed : [];
  });
  return changed.length;
}

async function punishRaid(ctx, guild, member, settings) {
  const action = settings.raidAction || 'lockdown';
  if (action === 'kick') await member.kick('Anti-raid: join rate exceeded').catch(() => {});
  else if (action === 'ban') await guild.members.ban(member.id, { reason: 'Anti-raid: join rate exceeded' }).catch(() => {});
  else await setLockdown(ctx, guild, true);
}

export default {
  key: 'security',
  events: {
    async guildMemberAdd(ctx, member) {
      // Raid Protection owns join-rate and account-age screening when enabled.
      if (ctx.store.isEnabled(member.guild.id, 'raidProtection')) return;
      const settings = ctx.store.ensure(member.guild.id).settings.security;
      const now = Date.now();

      if (settings.accountAgeCheck) {
        const ageDays = (now - member.user.createdTimestamp) / 86400000;
        const minDays = settings.minAccountAgeDays || 7;
        if (ageDays < minDays) {
          await member.kick(`Account younger than ${minDays} days`).catch(() => {});
          await createCase(ctx, member.guild, {
            user: member.user,
            moderator: ctx.client.user,
            action: 'security-kick',
            reason: `Account age ${ageDays.toFixed(1)}d is below the ${minDays}d minimum`,
            dm: false,
          });
          await alert(ctx, member.guild, 'Young account blocked', `${member.user.tag} (${member.id}) was kicked — account is ${ageDays.toFixed(1)} days old.`);
          return;
        }
      }

      if (settings.antiRaid) {
        const windowMs = (settings.joinRateWindowSeconds || 60) * 1000;
        const key = member.guild.id;
        if (joinWindows.size > 1000) pruneWindows(joinWindows, now - Math.max(windowMs, 60000));
        const hits = (joinWindows.get(key) || []).filter((t) => now - t < windowMs);
        hits.push(now);
        joinWindows.set(key, hits);
        if (hits.length >= (settings.joinRateCount || 8)) {
          if (raidCooldowns.size > 1000) pruneOlderThan(raidCooldowns, now - 120000);
          if (now - (raidCooldowns.get(key) || 0) > 120000) {
            raidCooldowns.set(key, now);
            await alert(ctx, member.guild, 'Possible raid detected', `**${hits.length}** joins in ${Math.round(windowMs / 1000)}s. Applying **${settings.raidAction}**.`);
            await punishRaid(ctx, member.guild, member, settings);
            await createCase(ctx, member.guild, {
              user: member.user,
              moderator: ctx.client.user,
              action: 'security-raid',
              reason: `Join rate threshold exceeded (${hits.length} joins)`,
              dm: false,
            });
          }
        }
      }
    },

    async guildAuditLogEntryCreate(ctx, entry, guild) {
      const settings = ctx.store.ensure(guild.id).settings.security;
      if (!settings.antiNuke || !entry.executorId) return;
      if (![AuditLogEvent.ChannelDelete, AuditLogEvent.RoleDelete].includes(entry.action)) return;
      if (entry.executorId === ctx.client.user.id || entry.executorId === guild.ownerId) return;

      const key = `${guild.id}:${entry.executorId}`;
      const now = Date.now();
      const windowMs = (settings.nukeWindowSeconds || 60) * 1000;
      if (nukeWindows.size > 1000) pruneWindows(nukeWindows, now - Math.max(windowMs, 60000));
      const hits = (nukeWindows.get(key) || []).filter((t) => now - t < windowMs);
      hits.push(now);
      nukeWindows.set(key, hits);

      if (hits.length >= (settings.nukeThreshold || 3)) {
        nukeWindows.delete(key);
        const member = await guild.members.fetch(entry.executorId).catch(() => null);
        await alert(ctx, guild, 'Anti-nuke triggered', `<@${entry.executorId}> deleted **${hits.length}** channels/roles in ${Math.round(windowMs / 1000)}s. Their roles have been stripped.`);
        if (member && member.manageable) {
          await member.roles.set([], 'Anti-nuke: mass deletion').catch(() => {});
        }
        await createCase(ctx, guild, {
          user: member?.user,
          moderator: ctx.client.user,
          action: 'security-nuke',
          reason: `Mass channel/role deletion (${hits.length} actions)`,
          dm: false,
        });
      }
    },
  },
  commands: [
    defineCommand({
      name: 'lockdown',
      description: 'Enable or disable server-wide lockdown',
      category: 'Moderation',
      feature: 'security',
      permission: 'admin',
      cooldown: 10,
      options: (b) => b.addStringOption((o) => o.setName('state').setDescription('Turn lockdown on or off').setRequired(true)
        .addChoices({ name: 'on', value: 'on' }, { name: 'off', value: 'off' })),
      async run(ctx, interaction) {
        const state = interaction.options.getString('state', true) === 'on';
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const changed = await setLockdown(ctx, interaction.guild, state);
        await createCase(ctx, interaction.guild, {
          moderator: interaction.user,
          action: state ? 'lockdown-on' : 'lockdown-off',
          reason: `Lockdown ${state ? 'enabled' : 'disabled'}`,
          dm: false,
        });
        return interaction.editReply({ content: `🔒 Lockdown **${state ? 'enabled' : 'disabled'}** (${changed} channels updated).` });
      },
    }),
    defineCommand({
      name: 'security',
      description: 'Show the security configuration',
      category: 'Moderation',
      feature: 'security',
      permission: 'mod',
      options: (b) => b.addSubcommand((s) => s.setName('status').setDescription('Show security settings')),
      async run(ctx, interaction) {
        const data = ctx.store.ensure(interaction.guildId);
        const s = data.settings.security;
        const embed = baseEmbed('cyan').setTitle('Security status').addFields(
          { name: 'Lockdown', value: data.data.security.lockdown ? '🔴 ACTIVE' : '🟢 off', inline: true },
          { name: 'Anti-raid', value: s.antiRaid ? `${s.joinRateCount} joins / ${s.joinRateWindowSeconds}s → ${s.raidAction}` : 'off', inline: true },
          { name: 'Account age', value: s.accountAgeCheck ? `≥ ${s.minAccountAgeDays} days` : 'off', inline: true },
          { name: 'Anti-nuke', value: s.antiNuke ? `≥ ${s.nukeThreshold} deletions / ${s.nukeWindowSeconds}s` : 'off', inline: true },
        );
        return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      },
    }),
  ],
};
