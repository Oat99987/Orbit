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
import { replyError, replySuccess } from '../utils/responses.js';

async function logEvent(ctx, guild, settings, title, body, accent = '#F59E0B') {
  const channel = await getChannel(guild, settings.logChannelId);
  if (!channel?.isTextBased?.()) return;
  const payload = v2Message(card({ title, body, footer: guild.name, accent }));
  await channel.send(payload).catch(() => {});
}

export async function openQuarantine(ctx, guild, member, { moderator = null, reason = 'No reason provided', durationMs = null } = {}) {
  const data = ctx.store.ensure(guild.id);
  const settings = data.settings.quarantine;
  if (hasImmuneRole(member, settings.immuneRoleIds)) {
    throw new Error('That member is immune to quarantine.');
  }
  if (member.id === guild.ownerId) throw new Error('The server owner cannot be quarantined.');
  const existing = data.data.quarantine.members?.[member.id];
  if (existing) throw new Error('That member is already quarantined.');

  const role = await resolveDetentionRole(ctx, guild, 'quarantine', {
    roleId: settings.roleId,
    roleName: settings.roleName,
    autoCreateRole: settings.autoCreateRole,
  });
  if (!role) throw new Error('The quarantine role is missing. Set one in the dashboard or enable auto-create.');

  const previousRoleIds = settings.stripRoles
    ? await stripMemberRoles(guild, member, [role.id])
    : [];
  await assignDetentionRole(ctx, guild, member, role, `Quarantined${moderator ? ` by ${moderator.tag}` : ''}: ${reason}`);
  await applyDetentionOverwrites(ctx, guild, role, {
    visibleChannelIds: settings.visibleChannelIds || [],
    blockSeeChannels: settings.blockSeeChannels !== false,
    restrictSend: settings.restrictSend !== false,
  });

  const effectiveDuration = durationMs ?? ((Number(settings.defaultDurationHours) || 0) * 3600 * 1000 || null);
  const record = {
    id: member.id,
    userId: member.id,
    quarantinedAt: Date.now(),
    expiresAt: effectiveDuration ? Date.now() + effectiveDuration : null,
    previousRoleIds,
    roleId: role.id,
    moderatorId: moderator?.id || null,
    reason,
  };

  await ctx.store.mutate(guild.id, (d) => {
    d.data.quarantine.members[member.id] = record;
  });

  const entry = await createCase(ctx, guild, {
    user: member.user,
    moderator,
    action: 'quarantine',
    reason,
    durationMs: effectiveDuration,
    dm: false,
    metadata: { roleId: role.id, expiresAt: record.expiresAt },
  });

  if (settings.dmMember) {
    const dm = applyPlaceholders(settings.dmMessage || 'You have been quarantined in {server}.', {
      user: member.user,
      member,
      guild,
    });
    await member.send({ content: dm }).catch(() => {});
  }

  if (record.expiresAt) {
    await ctx.store.addJob(guild.id, {
      type: 'quarantine_release',
      payload: { userId: member.id, expiresAt: record.expiresAt },
      runAt: record.expiresAt,
    }).catch(() => {});
  }

  await logEvent(
    ctx,
    guild,
    settings,
    '☣️ Member quarantined',
    [
      `**Member:** ${member} \`${member.id}\``,
      `**Moderator:** ${moderator ? `${moderator}` : 'System'}`,
      `**Reason:** ${reason}`,
      `**Expires:** ${record.expiresAt ? `<t:${Math.floor(record.expiresAt / 1000)}:F>` : 'Until released'}`,
      `**Visible channels:** ${(settings.visibleChannelIds || []).map((id) => `<#${id}>`).join(', ') || (settings.blockSeeChannels !== false ? 'none' : 'all (visibility not blocked)')}`,
      `**Case:** #${entry.number}`,
    ].join('\n'),
    '#F59E0B',
  );
  ctx.client.emit('orbit:quarantine', { guildId: guild.id, userId: member.id, active: true, caseId: entry.id });
  return { record, entry, role };
}

export async function releaseQuarantine(ctx, guild, memberOrId, { moderator = null, reason = 'Quarantine lifted' } = {}) {
  const userId = typeof memberOrId === 'string' ? memberOrId : memberOrId.id;
  const data = ctx.store.ensure(guild.id);
  const settings = data.settings.quarantine;
  const record = data.data.quarantine.members?.[userId];
  if (!record) return null;

  const { remaining } = await ctx.store.mutate(guild.id, (d) => {
    delete d.data.quarantine.members[userId];
    return { remaining: Object.keys(d.data.quarantine.members || {}).length };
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
    action: 'unquarantine',
    reason,
    dm: false,
    metadata: { previousRoleIds: record.previousRoleIds || [] },
  });

  if (settings.dmMember && member) {
    await member.send({ content: `✅ Your quarantine in **${guild.name}** has been lifted.` }).catch(() => {});
  }
  await logEvent(
    ctx,
    guild,
    settings,
    '✅ Quarantine lifted',
    [
      member ? `**Member:** ${member} \`${member.id}\`` : `**Member:** <@${userId}> \`${userId}\``,
      `**Moderator:** ${moderator ? `${moderator}` : 'System'}`,
      `**Reason:** ${reason}`,
      `**Case:** #${entry.number}`,
    ].join('\n'),
    '#10B981',
  );
  ctx.client.emit('orbit:quarantine', { guildId: guild.id, userId, active: false, caseId: entry.id });
  return { record, entry };
}

export async function expireQuarantines(ctx, guild) {
  const data = ctx.store.ensure(guild.id);
  const now = Date.now();
  const due = Object.values(data.data.quarantine.members || {}).filter((record) => record.expiresAt && record.expiresAt <= now);
  for (const record of due) {
    await releaseQuarantine(ctx, guild, record.userId, { moderator: ctx.client.user, reason: 'Quarantine expired' }).catch((err) => {
      ctx.logger.warn(`Failed to expire quarantine for ${record.userId} in ${guild.id}`, err);
    });
  }
}

export default {
  key: 'quarantine',
  jobs: {
    async quarantine_release(ctx, job, guild) {
      const userId = job.payload?.userId;
      if (!userId) return;
      const record = ctx.store.ensure(guild.id).data.quarantine.members?.[userId];
      if (!record) return;
      if (record.expiresAt && record.expiresAt > Date.now()) return;
      await releaseQuarantine(ctx, guild, userId, { moderator: ctx.client.user, reason: 'Quarantine expired' });
    },
  },
  crons: [
    {
      name: 'quarantine-expiry',
      schedule: '*/5 * * * *',
      handler: async (ctx, guild) => expireQuarantines(ctx, guild),
    },
  ],
  commands: [
    defineCommand({
      name: 'quarantine',
      description: 'Quarantine, release and inspect quarantined members',
      category: 'Moderation',
      feature: 'quarantine',
      permission: 'mod',
      options: (b) => b
        .addSubcommand((s) => s.setName('add').setDescription('Quarantine a member')
          .addUserOption((o) => o.setName('user').setDescription('Member to quarantine').setRequired(true))
          .addStringOption((o) => o.setName('reason').setDescription('Reason').setRequired(true).setMaxLength(500))
          .addIntegerOption((o) => o.setName('hours').setDescription('Hours (defaults to the dashboard setting, 0 = until released)').setMinValue(0).setMaxValue(8760)))
        .addSubcommand((s) => s.setName('remove').setDescription('Release a member from quarantine')
          .addUserOption((o) => o.setName('user').setDescription('Member to release').setRequired(true))
          .addStringOption((o) => o.setName('reason').setDescription('Reason').setMaxLength(500)))
        .addSubcommand((s) => s.setName('list').setDescription('List quarantined members'))
        .addSubcommand((s) => s.setName('status').setDescription('Show the quarantine setup')),
      async run(ctx, interaction) {
        const sub = interaction.options.getSubcommand();
        const data = ctx.store.ensure(interaction.guildId);
        const settings = data.settings.quarantine;

        if (sub === 'status') {
          const payload = v2Message(card({
            title: '☣️ Quarantine',
            body: [
              `**Role:** ${settings.roleId ? `<@&${settings.roleId}>` : `auto-create \`${settings.roleName || 'Quarantined'}\``}`,
              `**Visible channels:** ${(settings.visibleChannelIds || []).map((id) => `<#${id}>`).join(', ') || 'none'}`,
              `**Hide other channels:** ${settings.blockSeeChannels !== false ? 'yes' : 'no'}`,
              `**Restrict messaging:** ${settings.restrictSend !== false ? 'yes' : 'no'}`,
              `**Strip roles:** ${settings.stripRoles ? 'yes' : 'no'}`,
              `**Quarantined now:** ${Object.keys(data.data.quarantine.members || {}).length}`,
            ].join('\n'),
            footer: 'Configure channels and roles from the dashboard.',
            accent: '#F59E0B',
          }), { ephemeral: true });
          return interaction.reply(payload);
        }

        if (sub === 'list') {
          const members = Object.values(data.data.quarantine.members || {});
          const payload = v2Message(card({
            title: '☣️ Quarantined members',
            body: members.length
              ? members.map((record) => `<@${record.userId}> · ${record.expiresAt ? `ends <t:${Math.floor(record.expiresAt / 1000)}:R>` : 'until released'} · ${String(record.reason || '').slice(0, 120)}`).join('\n')
              : 'Nobody is quarantined right now.',
            accent: '#F59E0B',
          }), { ephemeral: true });
          return interaction.reply(payload);
        }

        const user = interaction.options.getUser('user', true);
        const member = await interaction.guild.members.fetch(user.id).catch(() => null);
        if (!member) return replyError(interaction, 'That member is not in this server.');

        if (sub === 'remove') {
          const reason = interaction.options.getString('reason') || 'Quarantine lifted';
          await interaction.deferReply({ flags: MessageFlags.Ephemeral });
          const result = await releaseQuarantine(ctx, interaction.guild, member, { moderator: interaction.user, reason }).catch(() => null);
          if (!result) return interaction.editReply({ content: '❌ That member is not quarantined.' });
          return interaction.editReply({ content: `✅ Released **${user.tag}** from quarantine (case #${result.entry.number}).` });
        }

        const reason = interaction.options.getString('reason', true);
        const hours = interaction.options.getInteger('hours');
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        try {
          const durationMs = hours == null ? null : (hours ? hours * 3600 * 1000 : 0);
          const { entry } = await openQuarantine(ctx, interaction.guild, member, {
            moderator: interaction.user,
            reason,
            durationMs,
          });
          return interaction.editReply({ content: `✅ Quarantined **${user.tag}** (case #${entry.number}).` });
        } catch (error) {
          return interaction.editReply({ content: `❌ ${error.message}` });
        }
      },
    }),
  ],
};
