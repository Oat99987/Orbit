import { MessageFlags } from 'discord.js';
import { applyPlaceholders } from '@orbit/shared';
import { defineCommand } from '../core/commands.js';
import { card, v2Message } from '../core/components.js';
import { createCase } from '../utils/moderation.js';
import { getChannel } from '../utils/discord.js';
import {
  applyDetentionOverwrites,
  assignDetentionRole,
  clearDetentionOverwrites,
  hasImmuneRole,
  resolveDetentionRole,
  restoreMemberRoles,
  stripMemberRoles,
} from '../utils/detention.js';
import { replyError } from '../utils/responses.js';

async function logEvent(ctx, guild, settings, title, body, accent = '#3B82F6') {
  const channel = await getChannel(guild, settings.logChannelId);
  if (!channel?.isTextBased?.()) return;
  await channel.send(v2Message(card({ title, body, footer: guild.name, accent }))).catch(() => {});
}

export async function openArrest(ctx, guild, member, { moderator = null, reason = 'No reason provided', durationMs = null } = {}) {
  const data = ctx.store.ensure(guild.id);
  const settings = data.settings.arrest;
  if (hasImmuneRole(member, settings.immuneRoleIds)) throw new Error('That member is immune to arrest.');
  if (member.id === guild.ownerId) throw new Error('The server owner cannot be arrested.');
  if (data.data.arrest.members?.[member.id]) throw new Error('That member is already arrested.');

  const role = await resolveDetentionRole(ctx, guild, 'arrest', {
    roleId: settings.roleId,
    roleName: settings.roleName,
    autoCreateRole: settings.autoCreateRole,
  });
  if (!role) throw new Error('The arrest role is missing. Set one in the dashboard or enable auto-create.');

  const previousRoleIds = settings.stripRoles ? await stripMemberRoles(guild, member, [role.id]) : [];
  await assignDetentionRole(ctx, guild, member, role, `Arrested${moderator ? ` by ${moderator.tag}` : ''}: ${reason}`);
  await applyDetentionOverwrites(ctx, guild, role, {
    visibleChannelIds: settings.visibleChannelIds || [],
    jailChannelId: settings.jailChannelId || null,
    blockSeeChannels: Boolean(settings.blockSeeChannels),
    restrictSend: settings.restrictSend !== false,
  });

  const effectiveDuration = durationMs ?? ((Number(settings.defaultDurationHours) || 0) * 3600 * 1000 || null);
  const record = {
    id: member.id,
    userId: member.id,
    arrestedAt: Date.now(),
    expiresAt: effectiveDuration ? Date.now() + effectiveDuration : null,
    previousRoleIds,
    roleId: role.id,
    moderatorId: moderator?.id || null,
    reason,
  };
  await ctx.store.mutate(guild.id, (d) => {
    d.data.arrest.members[member.id] = record;
  });

  const entry = await createCase(ctx, guild, {
    user: member.user,
    moderator,
    action: 'arrest',
    reason,
    durationMs: effectiveDuration,
    dm: false,
    metadata: { roleId: role.id, expiresAt: record.expiresAt, jailChannelId: settings.jailChannelId || null },
  });

  if (settings.dmMember) {
    const dm = applyPlaceholders(settings.dmMessage || 'You have been arrested in {server}. You can talk in the jail channel until staff release you.', {
      user: member.user,
      member,
      guild,
    });
    if (settings.jailChannelId) {
      const channel = await getChannel(guild, settings.jailChannelId);
      await member.send({ content: settings.jailChannelId && channel ? `${dm}\nJail channel: <#${settings.jailChannelId}>` : dm }).catch(() => {});
    } else {
      await member.send({ content: dm }).catch(() => {});
    }
  }

  if (record.expiresAt) {
    await ctx.store.addJob(guild.id, {
      type: 'arrest_release',
      payload: { userId: member.id, expiresAt: record.expiresAt },
      runAt: record.expiresAt,
    }).catch(() => {});
  }

  await logEvent(
    ctx,
    guild,
    settings,
    '🚔 Member arrested',
    [
      `**Member:** ${member} \`${member.id}\``,
      `**Moderator:** ${moderator ? `${moderator}` : 'System'}`,
      `**Reason:** ${reason}`,
      `**Jail channel:** ${settings.jailChannelId ? `<#${settings.jailChannelId}>` : 'not set'}`,
      `**Expires:** ${record.expiresAt ? `<t:${Math.floor(record.expiresAt / 1000)}:F>` : 'Until released'}`,
      `**Case:** #${entry.number}`,
    ].join('\n'),
    '#3B82F6',
  );
  ctx.client.emit('orbit:arrest', { guildId: guild.id, userId: member.id, active: true, caseId: entry.id });
  return { record, entry, role };
}

export async function releaseArrest(ctx, guild, memberOrId, { moderator = null, reason = 'Released from jail' } = {}) {
  const userId = typeof memberOrId === 'string' ? memberOrId : memberOrId.id;
  const data = ctx.store.ensure(guild.id);
  const settings = data.settings.arrest;
  const record = data.data.arrest.members?.[userId];
  if (!record) return null;

  const { remaining } = await ctx.store.mutate(guild.id, (d) => {
    delete d.data.arrest.members[userId];
    return { remaining: Object.keys(d.data.arrest.members || {}).length };
  });

  const member = typeof memberOrId === 'string'
    ? await guild.members.fetch(userId).catch(() => null)
    : memberOrId;
  const roleId = record.roleId || settings.roleId;
  const role = roleId
    ? (guild.roles.cache.get(roleId) || await guild.roles.fetch(roleId).catch(() => null))
    : null;
  if (role && member) await member.roles.remove(role, reason).catch(() => {});
  if (remaining === 0 && role) await clearDetentionOverwrites(ctx, guild, role);
  if (member && record.previousRoleIds?.length) {
    await restoreMemberRoles(guild, member, record.previousRoleIds, [role?.id]);
  }

  const entry = await createCase(ctx, guild, {
    user: member?.user || { id: userId },
    moderator,
    action: 'unarrest',
    reason,
    dm: false,
    metadata: { previousRoleIds: record.previousRoleIds || [] },
  });

  if (member) {
    await member.send({ content: `✅ You have been released in **${guild.name}**.` }).catch(() => {});
  }
  await logEvent(
    ctx,
    guild,
    settings,
    '✅ Member released',
    [
      member ? `**Member:** ${member} \`${member.id}\`` : `**Member:** <@${userId}> \`${userId}\``,
      `**Moderator:** ${moderator ? `${moderator}` : 'System'}`,
      `**Reason:** ${reason}`,
      `**Case:** #${entry.number}`,
    ].join('\n'),
    '#10B981',
  );
  ctx.client.emit('orbit:arrest', { guildId: guild.id, userId, active: false, caseId: entry.id });
  return { record, entry };
}

export async function expireArrests(ctx, guild) {
  const data = ctx.store.ensure(guild.id);
  const now = Date.now();
  const due = Object.values(data.data.arrest.members || {}).filter((record) => record.expiresAt && record.expiresAt <= now);
  for (const record of due) {
    await releaseArrest(ctx, guild, record.userId, { moderator: ctx.client.user, reason: 'Arrest expired' }).catch((err) => {
      ctx.logger.warn(`Failed to expire arrest for ${record.userId} in ${guild.id}`, err);
    });
  }
}

export default {
  key: 'arrest',
  jobs: {
    async arrest_release(ctx, job, guild) {
      const userId = job.payload?.userId;
      if (!userId) return;
      const record = ctx.store.ensure(guild.id).data.arrest.members?.[userId];
      if (!record) return;
      if (record.expiresAt && record.expiresAt > Date.now()) return;
      await releaseArrest(ctx, guild, userId, { moderator: ctx.client.user, reason: 'Arrest expired' });
    },
  },
  crons: [
    {
      name: 'arrest-expiry',
      schedule: '*/5 * * * *',
      handler: async (ctx, guild) => expireArrests(ctx, guild),
    },
  ],
  commands: [
    defineCommand({
      name: 'arrest',
      description: 'Arrest, release and inspect jailed members',
      category: 'Moderation',
      feature: 'arrest',
      permission: 'mod',
      options: (b) => b
        .addSubcommand((s) => s.setName('add').setDescription('Arrest a member and restrict them to the jail channel')
          .addUserOption((o) => o.setName('user').setDescription('Member to arrest').setRequired(true))
          .addStringOption((o) => o.setName('reason').setDescription('Reason').setRequired(true).setMaxLength(500))
          .addIntegerOption((o) => o.setName('hours').setDescription('Hours (defaults to the dashboard setting, 0 = until released)').setMinValue(0).setMaxValue(8760)))
        .addSubcommand((s) => s.setName('remove').setDescription('Release an arrested member')
          .addUserOption((o) => o.setName('user').setDescription('Member to release').setRequired(true))
          .addStringOption((o) => o.setName('reason').setDescription('Reason').setMaxLength(500)))
        .addSubcommand((s) => s.setName('list').setDescription('List arrested members'))
        .addSubcommand((s) => s.setName('status').setDescription('Show the arrest setup')),
      async run(ctx, interaction) {
        const sub = interaction.options.getSubcommand();
        const data = ctx.store.ensure(interaction.guildId);
        const settings = data.settings.arrest;

        if (sub === 'status') {
          return interaction.reply(v2Message(card({
            title: '🚔 Arrest',
            body: [
              `**Role:** ${settings.roleId ? `<@&${settings.roleId}>` : `auto-create \`${settings.roleName || 'Jailed'}\``}`,
              `**Jail channel:** ${settings.jailChannelId ? `<#${settings.jailChannelId}>` : 'not set'}`,
              `**Hide other channels:** ${settings.blockSeeChannels ? 'yes' : 'no'}`,
              `**Restrict messaging outside jail:** ${settings.restrictSend !== false ? 'yes' : 'no'}`,
              `**Strip roles:** ${settings.stripRoles ? 'yes' : 'no'}`,
              `**Arrested now:** ${Object.keys(data.data.arrest.members || {}).length}`,
            ].join('\n'),
            footer: 'Arrest is the lighter alternative to quarantine.',
            accent: '#3B82F6',
          }), { ephemeral: true }));
        }

        if (sub === 'list') {
          const members = Object.values(data.data.arrest.members || {});
          return interaction.reply(v2Message(card({
            title: '🚔 Arrested members',
            body: members.length
              ? members.map((record) => `<@${record.userId}> · ${record.expiresAt ? `ends <t:${Math.floor(record.expiresAt / 1000)}:R>` : 'until released'} · ${String(record.reason || '').slice(0, 120)}`).join('\n')
              : 'Nobody is arrested right now.',
            accent: '#3B82F6',
          }), { ephemeral: true }));
        }

        const user = interaction.options.getUser('user', true);
        const member = await interaction.guild.members.fetch(user.id).catch(() => null);
        if (!member) return replyError(interaction, 'That member is not in this server.');

        if (sub === 'remove') {
          const reason = interaction.options.getString('reason') || 'Released from jail';
          await interaction.deferReply({ flags: MessageFlags.Ephemeral });
          const result = await releaseArrest(ctx, interaction.guild, member, { moderator: interaction.user, reason }).catch(() => null);
          if (!result) return interaction.editReply({ content: '❌ That member is not arrested.' });
          return interaction.editReply({ content: `✅ Released **${user.tag}** (case #${result.entry.number}).` });
        }

        const reason = interaction.options.getString('reason', true);
        const hours = interaction.options.getInteger('hours');
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        try {
          const durationMs = hours == null ? null : (hours ? hours * 3600 * 1000 : 0);
          const { entry } = await openArrest(ctx, interaction.guild, member, {
            moderator: interaction.user,
            reason,
            durationMs,
          });
          return interaction.editReply({ content: `✅ Arrested **${user.tag}** (case #${entry.number}).` });
        } catch (error) {
          return interaction.editReply({ content: `❌ ${error.message}` });
        }
      },
    }),
    defineCommand({
      name: 'release',
      description: 'Release an arrested member from jail',
      category: 'Moderation',
      feature: 'arrest',
      permission: 'mod',
      options: (b) => b
        .addUserOption((o) => o.setName('user').setDescription('Member to release').setRequired(true))
        .addStringOption((o) => o.setName('reason').setDescription('Reason').setMaxLength(500)),
      async run(ctx, interaction) {
        const user = interaction.options.getUser('user', true);
        const member = await interaction.guild.members.fetch(user.id).catch(() => null);
        if (!member) return replyError(interaction, 'That member is not in this server.');
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const result = await releaseArrest(ctx, interaction.guild, member, {
          moderator: interaction.user,
          reason: interaction.options.getString('reason') || 'Released from jail',
        }).catch(() => null);
        if (!result) return interaction.editReply({ content: '❌ That member is not arrested.' });
        return interaction.editReply({ content: `✅ Released **${user.tag}** (case #${result.entry.number}).` });
      },
    }),
  ],
};
