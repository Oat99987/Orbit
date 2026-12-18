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

async function logEvent(ctx, guild, settings, title, body, accent = '#EF4444') {
  const channel = await getChannel(guild, settings.logChannelId);
  if (!channel?.isTextBased?.()) return;
  await channel.send(v2Message(card({ title, body, footer: guild.name, accent }))).catch(() => {});
}

export async function openHardmute(ctx, guild, member, { moderator = null, reason = 'No reason provided', durationMs = null } = {}) {
  const data = ctx.store.ensure(guild.id);
  const settings = data.settings.hardmute;
  if (hasImmuneRole(member, settings.immuneRoleIds)) throw new Error('That member is immune to hardmute.');
  if (member.id === guild.ownerId) throw new Error('The server owner cannot be hardmuted.');
  if (data.data.hardmute.members?.[member.id]) throw new Error('That member is already hardmuted.');

  const role = await resolveDetentionRole(ctx, guild, 'hardmute', {
    roleId: settings.roleId,
    roleName: settings.roleName,
    autoCreateRole: settings.autoCreateRole,
  });
  if (!role) throw new Error('The hardmute role is missing. Set one in the dashboard or enable auto-create.');

  const maxMs = Math.max(1, Number(settings.maxDurationDays) || 30) * 86400000;
  let effectiveDuration = durationMs;
  if (effectiveDuration == null) effectiveDuration = (Number(settings.defaultDurationHours) || 0) * 3600000;
  if (effectiveDuration && effectiveDuration > maxMs) throw new Error(`Maximum hardmute duration is ${settings.maxDurationDays} day(s).`);

  const previousRoleIds = settings.stripRoles ? await stripMemberRoles(guild, member, [role.id]) : [];
  await assignDetentionRole(ctx, guild, member, role, `Hardmuted${moderator ? ` by ${moderator.tag}` : ''}: ${reason}`);
  await applyDetentionOverwrites(ctx, guild, role, {
    visibleChannelIds: [],
    jailChannelId: null,
    blockSeeChannels: false,
    restrictSend: true,
  });

  const record = {
    id: member.id,
    userId: member.id,
    mutedAt: Date.now(),
    expiresAt: effectiveDuration ? Date.now() + effectiveDuration : null,
    previousRoleIds,
    roleId: role.id,
    moderatorId: moderator?.id || null,
    reason,
  };
  await ctx.store.mutate(guild.id, (d) => {
    d.data.hardmute.members[member.id] = record;
  });

  const entry = await createCase(ctx, guild, {
    user: member.user,
    moderator,
    action: 'hardmute',
    reason,
    durationMs: effectiveDuration || null,
    dm: false,
    metadata: { roleId: role.id, expiresAt: record.expiresAt },
  });

  if (settings.dmMember) {
    const dm = applyPlaceholders(settings.dmMessage || 'You have been hardmuted in {server}. **Reason:** {reason}', {
      user: member.user,
      member,
      guild,
      extra: { reason },
    });
    await member.send({ content: dm }).catch(() => {});
  }

  if (record.expiresAt) {
    await ctx.store.addJob(guild.id, {
      type: 'hardmute_release',
      payload: { userId: member.id, expiresAt: record.expiresAt },
      runAt: record.expiresAt,
    }).catch(() => {});
  }

  await logEvent(
    ctx,
    guild,
    settings,
    '🔇 Member hardmuted',
    [
      `**Member:** ${member} \`${member.id}\``,
      `**Moderator:** ${moderator ? `${moderator}` : 'System'}`,
      `**Reason:** ${reason}`,
      `**Expires:** ${record.expiresAt ? `<t:${Math.floor(record.expiresAt / 1000)}:F>` : 'Indefinite'}`,
      `**Case:** #${entry.number}`,
    ].join('\n'),
    '#EF4444',
  );
  ctx.client.emit('orbit:hardmute', { guildId: guild.id, userId: member.id, active: true, caseId: entry.id });
  return { record, entry, role };
}

export async function releaseHardmute(ctx, guild, memberOrId, { moderator = null, reason = 'Hardmute lifted' } = {}) {
  const userId = typeof memberOrId === 'string' ? memberOrId : memberOrId.id;
  const data = ctx.store.ensure(guild.id);
  const settings = data.settings.hardmute;
  const record = data.data.hardmute.members?.[userId];
  if (!record) return null;

  const { remaining } = await ctx.store.mutate(guild.id, (d) => {
    delete d.data.hardmute.members[userId];
    return { remaining: Object.keys(d.data.hardmute.members || {}).length };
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
    action: 'unhardmute',
    reason,
    dm: false,
    metadata: { previousRoleIds: record.previousRoleIds || [] },
  });

  if (settings.dmMember && member) {
    await member.send({ content: `✅ Your hardmute in **${guild.name}** has been lifted.` }).catch(() => {});
  }
  await logEvent(
    ctx,
    guild,
    settings,
    '✅ Hardmute lifted',
    [
      member ? `**Member:** ${member} \`${member.id}\`` : `**Member:** <@${userId}> \`${userId}\``,
      `**Moderator:** ${moderator ? `${moderator}` : 'System'}`,
      `**Reason:** ${reason}`,
      `**Case:** #${entry.number}`,
    ].join('\n'),
    '#10B981',
  );
  ctx.client.emit('orbit:hardmute', { guildId: guild.id, userId, active: false, caseId: entry.id });
  return { record, entry };
}

export async function expireHardmutes(ctx, guild) {
  const data = ctx.store.ensure(guild.id);
  const now = Date.now();
  const due = Object.values(data.data.hardmute.members || {}).filter((record) => record.expiresAt && record.expiresAt <= now);
  for (const record of due) {
    await releaseHardmute(ctx, guild, record.userId, { moderator: ctx.client.user, reason: 'Hardmute expired' }).catch((err) => {
      ctx.logger.warn(`Failed to expire hardmute for ${record.userId} in ${guild.id}`, err);
    });
  }
}

export default {
  key: 'hardmute',
  jobs: {
    async hardmute_release(ctx, job, guild) {
      const userId = job.payload?.userId;
      if (!userId) return;
      const record = ctx.store.ensure(guild.id).data.hardmute.members?.[userId];
      if (!record) return;
      if (record.expiresAt && record.expiresAt > Date.now()) return;
      await releaseHardmute(ctx, guild, userId, { moderator: ctx.client.user, reason: 'Hardmute expired' });
    },
  },
  crons: [
    {
      name: 'hardmute-expiry',
      schedule: '*/5 * * * *',
      handler: async (ctx, guild) => expireHardmutes(ctx, guild),
    },
  ],
  commands: [
    defineCommand({
      name: 'hardmute',
      description: 'Hardmute members by removing their roles and blocking messages',
      category: 'Moderation',
      feature: 'hardmute',
      permission: 'mod',
      options: (b) => b
        .addSubcommand((s) => s.setName('add').setDescription('Hardmute a member')
          .addUserOption((o) => o.setName('user').setDescription('Member to hardmute').setRequired(true))
          .addStringOption((o) => o.setName('reason').setDescription('Reason').setRequired(true).setMaxLength(500))
          .addIntegerOption((o) => o.setName('hours').setDescription('Hours (0 = indefinite; defaults to the dashboard setting)').setMinValue(0).setMaxValue(8760)))
        .addSubcommand((s) => s.setName('remove').setDescription('Lift a hardmute')
          .addUserOption((o) => o.setName('user').setDescription('Member to unmute').setRequired(true))
          .addStringOption((o) => o.setName('reason').setDescription('Reason').setMaxLength(500)))
        .addSubcommand((s) => s.setName('list').setDescription('List hardmuted members'))
        .addSubcommand((s) => s.setName('status').setDescription('Show the hardmute setup')),
      async run(ctx, interaction) {
        const sub = interaction.options.getSubcommand();
        const data = ctx.store.ensure(interaction.guildId);
        const settings = data.settings.hardmute;

        if (sub === 'status') {
          return interaction.reply(v2Message(card({
            title: '🔇 Hardmute',
            body: [
              `**Role:** ${settings.roleId ? `<@&${settings.roleId}>` : `auto-create \`${settings.roleName || 'Hardmuted'}\``}`,
              `**Strip roles:** ${settings.stripRoles ? 'yes' : 'no'}`,
              `**Default duration:** ${Number(settings.defaultDurationHours) || 0} hour(s) (0 = indefinite)`,
              `**Max duration:** ${settings.maxDurationDays || 30} day(s)`,
              `**Hardmuted now:** ${Object.keys(data.data.hardmute.members || {}).length}`,
            ].join('\n'),
            accent: '#EF4444',
          }), { ephemeral: true }));
        }

        if (sub === 'list') {
          const members = Object.values(data.data.hardmute.members || {});
          return interaction.reply(v2Message(card({
            title: '🔇 Hardmuted members',
            body: members.length
              ? members.map((record) => `<@${record.userId}> · ${record.expiresAt ? `ends <t:${Math.floor(record.expiresAt / 1000)}:R>` : 'indefinite'} · ${String(record.reason || '').slice(0, 120)}`).join('\n')
              : 'Nobody is hardmuted right now.',
            accent: '#EF4444',
          }), { ephemeral: true }));
        }

        const user = interaction.options.getUser('user', true);
        const member = await interaction.guild.members.fetch(user.id).catch(() => null);
        if (!member) return replyError(interaction, 'That member is not in this server.');

        if (sub === 'remove') {
          await interaction.deferReply({ flags: MessageFlags.Ephemeral });
          const result = await releaseHardmute(ctx, interaction.guild, member, {
            moderator: interaction.user,
            reason: interaction.options.getString('reason') || 'Hardmute lifted',
          }).catch(() => null);
          if (!result) return interaction.editReply({ content: '❌ That member is not hardmuted.' });
          return interaction.editReply({ content: `✅ Hardmute lifted for **${user.tag}** (case #${result.entry.number}).` });
        }

        const reason = interaction.options.getString('reason', true);
        const hours = interaction.options.getInteger('hours');
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        try {
          const durationMs = hours == null ? null : (hours ? hours * 3600000 : 0);
          const { entry } = await openHardmute(ctx, interaction.guild, member, {
            moderator: interaction.user,
            reason,
            durationMs,
          });
          return interaction.editReply({ content: `✅ Hardmuted **${user.tag}** (case #${entry.number}).` });
        } catch (error) {
          return interaction.editReply({ content: `❌ ${error.message}` });
        }
      },
    }),
    defineCommand({
      name: 'unhardmute',
      description: 'Lift a hardmute and restore the member’s roles',
      category: 'Moderation',
      feature: 'hardmute',
      permission: 'mod',
      options: (b) => b
        .addUserOption((o) => o.setName('user').setDescription('Member to unmute').setRequired(true))
        .addStringOption((o) => o.setName('reason').setDescription('Reason').setMaxLength(500)),
      async run(ctx, interaction) {
        const user = interaction.options.getUser('user', true);
        const member = await interaction.guild.members.fetch(user.id).catch(() => null);
        if (!member) return replyError(interaction, 'That member is not in this server.');
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const result = await releaseHardmute(ctx, interaction.guild, member, {
          moderator: interaction.user,
          reason: interaction.options.getString('reason') || 'Hardmute lifted',
        }).catch(() => null);
        if (!result) return interaction.editReply({ content: '❌ That member is not hardmuted.' });
        return interaction.editReply({ content: `✅ Hardmute lifted for **${user.tag}** (case #${result.entry.number}).` });
      },
    }),
    defineCommand({
      name: 'hardmutes',
      description: 'List hardmuted members',
      category: 'Moderation',
      feature: 'hardmute',
      permission: 'mod',
      async run(ctx, interaction) {
        const members = Object.values(ctx.store.ensure(interaction.guildId).data.hardmute.members || {});
        return interaction.reply(v2Message(card({
          title: '🔇 Hardmuted members',
          body: members.length
            ? members.map((record) => `<@${record.userId}> · ${record.expiresAt ? `ends <t:${Math.floor(record.expiresAt / 1000)}:R>` : 'indefinite'} · ${String(record.reason || '').slice(0, 120)}`).join('\n')
            : 'Nobody is hardmuted right now.',
          accent: '#EF4444',
        }), { ephemeral: true }));
      },
    }),
  ],
};
