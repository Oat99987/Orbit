import { defineCommand } from '../core/commands.js';
import { hasPermission } from '../core/permissions.js';
import { baseEmbed } from '../core/embeds.js';
import { replyError, replySuccess } from '../utils/responses.js';

const MAX_ASSIGNMENTS = 2000;

function assignmentsOf(data) {
  if (!Array.isArray(data.tempRoles)) data.tempRoles = [];
  return data.tempRoles;
}

function durationText(ms) {
  const hours = Math.max(1, Math.round(ms / 3600000));
  if (hours < 48) return `${hours} hour${hours === 1 ? '' : 's'}`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? '' : 's'}`;
}

async function removeExpired(ctx, guild, entry) {
  const member = await guild.members.fetch(entry.userId).catch(() => null);
  const role = guild.roles.cache.get(entry.roleId)
    || await guild.roles.fetch(entry.roleId).catch(() => null);
  if (member && role) {
    await member.roles.remove(role, `Temporary role expired`).catch(() => {});
  }
  return { member, role };
}

export default {
  key: 'tempRoles',
  crons: [
    {
      name: 'temp-roles-expiry',
      schedule: '* * * * *',
      async handler(ctx, guild) {
        const settings = ctx.store.ensure(guild.id).settings.tempRoles || {};
        const now = Date.now();
        const current = ctx.store.ensure(guild.id).data.tempRoles;
        if (!Array.isArray(current) || !current.some((entry) => entry.expiresAt && entry.expiresAt <= now)) return;
        const due = await ctx.store.mutate(guild.id, (data) => {
          const list = assignmentsOf(data.data);
          const expired = list.filter((entry) => entry.expiresAt && entry.expiresAt <= now);
          if (!expired.length) return [];
          data.data.tempRoles = list.filter((entry) => !expired.includes(entry));
          return expired;
        }).catch(() => []);
        if (!due?.length) return;

        for (const entry of due) {
          const { member, role } = await removeExpired(ctx, guild, entry);
          if (settings.dmOnExpire === false) continue;
          const user = member?.user || await ctx.client.users.fetch(entry.userId).catch(() => null);
          if (!user?.send) continue;
          await user.send({
            embeds: [baseEmbed('neutral')
              .setTitle('Temporary role expired')
              .setDescription(`Your **@${role?.name || 'temporary'}** role in **${guild.name}** has expired.`)],
          }).catch(() => {});
        }
      },
    },
  ],

  commands: [
    defineCommand({
      name: 'temprole',
      description: 'Give a member a role for a limited time, or manage active temporary roles',
      category: 'Automation',
      feature: 'tempRoles',
      cooldown: 3,
      options: (b) => b
        .addSubcommand((s) => s.setName('add').setDescription('Give a role for a number of hours (staff)')
          .addUserOption((o) => o.setName('member').setDescription('Member').setRequired(true))
          .addRoleOption((o) => o.setName('role').setDescription('Role to give').setRequired(true))
          .addIntegerOption((o) => o.setName('hours').setDescription('Hours until the role is removed (defaults to the server setting)').setMinValue(1).setMaxValue(8760))
          .addStringOption((o) => o.setName('reason').setDescription('Why they are getting the role').setMaxLength(300)))
        .addSubcommand((s) => s.setName('remove').setDescription('Remove a temporary role early (staff)')
          .addUserOption((o) => o.setName('member').setDescription('Member').setRequired(true))
          .addRoleOption((o) => o.setName('role').setDescription('Role').setRequired(true)))
        .addSubcommand((s) => s.setName('list').setDescription('Show active temporary roles')
          .addUserOption((o) => o.setName('member').setDescription('Only show this member (staff)'))),
      async run(ctx, interaction) {
        const sub = interaction.options.getSubcommand();
        const guildId = interaction.guildId;
        const data = ctx.store.ensure(guildId);
        const settings = data.settings.tempRoles || {};

        if (sub === 'list') {
          const requested = interaction.options.getUser('member');
          const staff = hasPermission(ctx, interaction, 'staff');
          if (requested && !staff) return replyError(interaction, 'Only staff can list another member’s temporary roles.');
          const userId = requested?.id || (staff && !requested ? null : interaction.user.id);
          const list = assignmentsOf(data.data)
            .filter((entry) => !userId || entry.userId === userId)
            .sort((a, b) => a.expiresAt - b.expiresAt)
            .slice(0, 25);
          if (!list.length) return replySuccess(interaction, userId ? 'No active temporary roles.' : 'No active temporary roles on this server.');
          const embed = baseEmbed('cyan')
            .setTitle('⏳ Active temporary roles')
            .setDescription(list.map((entry) => (
              `**<@${entry.userId}>** · <@&${entry.roleId}> · expires <t:${Math.floor(entry.expiresAt / 1000)}:R>`
            )).join('\n'))
            .setFooter({ text: `${list.length} shown` });
          return interaction.reply({ embeds: [embed] });
        }

        if (!hasPermission(ctx, interaction, 'staff')) {
          return replyError(interaction, 'You need staff permissions to change temporary roles.');
        }

        const member = await interaction.guild.members.fetch(interaction.options.getUser('member', true).id).catch(() => null);
        const role = interaction.options.getRole('role', true);
        if (!member) return replyError(interaction, 'That member is not in the server.');
        if (!role) return replyError(interaction, 'Pick a valid role.');
        if (role.managed || role.position >= interaction.guild.members.me.roles.highest.position) {
          return replyError(interaction, 'I cannot manage that role — it is above my highest role or managed by an integration.');
        }

        if (sub === 'remove') {
          const removed = await member.roles.remove(role, `Temporary role removed by ${interaction.user.username}`).then(() => true).catch(() => false);
          const outcome = await ctx.store.mutate(guildId, (record) => {
            const list = assignmentsOf(record.data);
            const before = list.length;
            record.data.tempRoles = list.filter((entry) => !(entry.userId === member.id && entry.roleId === role.id));
            return { count: before - record.data.tempRoles.length };
          });
          if (!removed && !outcome.count) return replyError(interaction, 'That member does not have the role and has no active temporary assignment.');
          return replySuccess(interaction, `Removed **@${role.name}** from ${member} (${outcome.count} temporary assignment cleared).`);
        }

        const maxDays = Math.max(1, Number(settings.maxDurationDays) || 30);
        const defaultHours = Math.max(1, Number(settings.defaultDurationHours) || 24);
        const hours = Math.max(1, Number(interaction.options.getInteger('hours')) || defaultHours);
        if (hours > maxDays * 24) {
          return replyError(interaction, `The maximum temporary role duration is **${maxDays} day(s)**.`);
        }

        const added = await member.roles.add(role, `Temporary role from ${interaction.user.username}`).then(() => true).catch(() => false);
        if (!added) return replyError(interaction, 'I could not give that role. Check my role position and permissions.');

        const expiresAt = Date.now() + hours * 3600000;
        const reason = interaction.options.getString('reason') || '';
        await ctx.store.mutate(guildId, (record) => {
          const list = assignmentsOf(record.data);
          const existing = list.find((entry) => entry.userId === member.id && entry.roleId === role.id);
          if (existing) {
            existing.expiresAt = expiresAt;
            existing.reason = reason.slice(0, 300);
          } else {
            list.push({
              id: `tr_${crypto.randomUUID().slice(0, 8)}`,
              userId: member.id,
              roleId: role.id,
              assignedBy: interaction.user.id,
              assignedAt: Date.now(),
              expiresAt,
              reason: reason.slice(0, 300),
            });
          }
          record.data.tempRoles = list.slice(-MAX_ASSIGNMENTS);
        });

        return replySuccess(
          interaction,
          `Gave **@${role.name}** to ${member} for **${durationText(hours * 3600000)}** (until <t:${Math.floor(expiresAt / 1000)}:f>).`,
        );
      },
    }),
  ],
};
