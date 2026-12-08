import { MessageFlags } from 'discord.js';
import { defineCommand } from '../core/commands.js';
import { createCase } from '../utils/moderation.js';
import { baseEmbed, addFields } from '../core/embeds.js';
import { replyError, replySuccess } from '../utils/responses.js';

function hierarchyError(interaction, target) {
  if (!target) return 'That member could not be found in this server.';
  if (target.id === interaction.user.id) return 'You cannot action yourself.';
  if (target.id === interaction.guild.ownerId) return 'You cannot action the server owner.';
  const me = interaction.guild.members.me;
  if (target.roles?.highest && me?.roles?.highest && target.roles.highest.position >= me.roles.highest.position) {
    return 'I cannot action that member because their highest role is above mine.';
  }
  return null;
}

async function targetMember(interaction) {
  const user = interaction.options.getUser('user', true);
  const member = await interaction.guild.members.fetch(user.id).catch(() => null);
  return { user, member };
}

const actionEmbed = (title, user, reason, extra = []) => {
  const embed = baseEmbed('success').setTitle(title).setDescription(`**Member:** ${user}\n**Reason:** ${reason}`);
  addFields(embed, extra);
  return embed;
};

export default {
  key: 'moderation',
  commands: [
    defineCommand({
      name: 'warn',
      description: 'Warn a member and record a moderation case',
      category: 'Moderation',
      feature: 'moderation',
      permission: 'mod',
      cooldown: 3,
      usage: '/warn <user> <reason>',
      options: (b) => b
        .addUserOption((o) => o.setName('user').setDescription('Member to warn').setRequired(true))
        .addStringOption((o) => o.setName('reason').setDescription('Why are you warning them?').setRequired(true).setMaxLength(1000)),
      async run(ctx, interaction) {
        const { user, member } = await targetMember(interaction);
        const reason = interaction.options.getString('reason', true);
        const blocked = hierarchyError(interaction, member);
        if (blocked) return replyError(interaction, blocked);
        const entry = await createCase(ctx, interaction.guild, { user, moderator: interaction.user, action: 'warn', reason });
        return interaction.reply({ embeds: [actionEmbed('Member warned', user, reason, [{ name: 'Case', value: `#${entry.number}`, inline: true }])] });
      },
    }),
    defineCommand({
      name: 'timeout',
      description: 'Timeout a member for a number of minutes',
      category: 'Moderation',
      feature: 'moderation',
      permission: 'mod',
      options: (b) => b
        .addUserOption((o) => o.setName('user').setDescription('Member to timeout').setRequired(true))
        .addIntegerOption((o) => o.setName('minutes').setDescription('Duration in minutes (max 40320)').setRequired(true).setMinValue(1).setMaxValue(40320))
        .addStringOption((o) => o.setName('reason').setDescription('Reason').setRequired(true).setMaxLength(1000)),
      async run(ctx, interaction) {
        const { user, member } = await targetMember(interaction);
        const minutes = interaction.options.getInteger('minutes', true);
        const reason = interaction.options.getString('reason', true);
        const blocked = hierarchyError(interaction, member);
        if (blocked) return replyError(interaction, blocked);
        await member.timeout(minutes * 60000, reason).catch((err) => { throw new Error(`Timeout failed: ${err.message}`); });
        const entry = await createCase(ctx, interaction.guild, { user, moderator: interaction.user, action: 'timeout', reason, durationMs: minutes * 60000 });
        return interaction.reply({ embeds: [actionEmbed(`Member timed out for ${minutes} minute(s)`, user, reason, [{ name: 'Case', value: `#${entry.number}`, inline: true }])] });
      },
    }),
    defineCommand({
      name: 'kick',
      description: 'Kick a member from the server',
      category: 'Moderation',
      feature: 'moderation',
      permission: 'mod',
      options: (b) => b
        .addUserOption((o) => o.setName('user').setDescription('Member to kick').setRequired(true))
        .addStringOption((o) => o.setName('reason').setDescription('Reason').setRequired(true).setMaxLength(1000)),
      async run(ctx, interaction) {
        const { user, member } = await targetMember(interaction);
        const reason = interaction.options.getString('reason', true);
        const blocked = hierarchyError(interaction, member);
        if (blocked) return replyError(interaction, blocked);
        await member.kick(reason);
        const entry = await createCase(ctx, interaction.guild, { user, moderator: interaction.user, action: 'kick', reason });
        return interaction.reply({ embeds: [actionEmbed('Member kicked', user, reason, [{ name: 'Case', value: `#${entry.number}`, inline: true }])] });
      },
    }),
    defineCommand({
      name: 'ban',
      description: 'Ban a member from the server',
      category: 'Moderation',
      feature: 'moderation',
      permission: 'mod',
      options: (b) => b
        .addUserOption((o) => o.setName('user').setDescription('Member to ban').setRequired(true))
        .addIntegerOption((o) => o.setName('delete_days').setDescription('Delete this many days of their messages (0-7)').setMinValue(0).setMaxValue(7))
        .addStringOption((o) => o.setName('reason').setDescription('Reason').setMaxLength(1000)),
      async run(ctx, interaction) {
        const { user, member } = await targetMember(interaction);
        const reason = interaction.options.getString('reason') || 'No reason provided';
        const deleteDays = interaction.options.getInteger('delete_days') || 0;
        const blocked = hierarchyError(interaction, member);
        if (blocked) return replyError(interaction, blocked);
        await interaction.guild.members.ban(user.id, { reason, deleteMessageSeconds: deleteDays * 86400 });
        const entry = await createCase(ctx, interaction.guild, { user, moderator: interaction.user, action: 'ban', reason });
        return interaction.reply({ embeds: [actionEmbed('Member banned', user, reason, [{ name: 'Case', value: `#${entry.number}`, inline: true }])] });
      },
    }),
    defineCommand({
      name: 'unban',
      description: 'Remove a ban using the user ID',
      category: 'Moderation',
      feature: 'moderation',
      permission: 'mod',
      options: (b) => b
        .addStringOption((o) => o.setName('user_id').setDescription('User ID to unban').setRequired(true))
        .addStringOption((o) => o.setName('reason').setDescription('Reason').setRequired(true).setMaxLength(1000)),
      async run(ctx, interaction) {
        const userId = interaction.options.getString('user_id', true).trim();
        if (!/^\d{15,25}$/.test(userId)) return replyError(interaction, 'That does not look like a valid user ID.');
        const reason = interaction.options.getString('reason', true);
        const user = await interaction.client.users.fetch(userId).catch(() => null);
        await interaction.guild.members.unban(userId, reason).catch(() => { throw new Error('That user is not banned (or the ID is wrong).'); });
        const entry = await createCase(ctx, interaction.guild, { user, moderator: interaction.user, action: 'unban', reason, dm: false });
        return replySuccess(interaction, `Unbanned **${user?.tag || userId}** (case #${entry.number}).`);
      },
    }),
    defineCommand({
      name: 'purge',
      description: 'Bulk delete recent messages',
      category: 'Moderation',
      feature: 'moderation',
      permission: 'mod',
      options: (b) => b
        .addIntegerOption((o) => o.setName('amount').setDescription('How many messages (1-100)').setRequired(true).setMinValue(1).setMaxValue(100))
        .addUserOption((o) => o.setName('user').setDescription('Only delete this member’s messages'))
        .addStringOption((o) => o.setName('reason').setDescription('Reason').setMaxLength(500)),
      async run(ctx, interaction) {
        const amount = interaction.options.getInteger('amount', true);
        const user = interaction.options.getUser('user');
        const reason = interaction.options.getString('reason') || 'No reason provided';
        const max = ctx.store.setting(interaction.guildId, 'moderation', 'purgeMax', 100);
        const limit = Math.min(amount, max);
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        let messages = await interaction.channel.messages.fetch({ limit: 100 });
        if (user) messages = messages.filter((m) => m.author.id === user.id);
        const toDelete = [...messages.values()].slice(0, limit);
        const deleted = await interaction.channel.bulkDelete(toDelete, true).catch(() => null);
        await createCase(ctx, interaction.guild, {
          user,
          moderator: interaction.user,
          action: 'purge',
          reason,
          dm: false,
          metadata: { channelId: interaction.channelId, count: deleted?.size ?? toDelete.length },
        });
        return interaction.editReply({ content: `🧹 Deleted **${deleted?.size ?? toDelete.length}** message(s).` });
      },
    }),
    defineCommand({
      name: 'slowmode',
      description: 'Set slowmode for a channel',
      category: 'Moderation',
      feature: 'moderation',
      permission: 'mod',
      options: (b) => b
        .addIntegerOption((o) => o.setName('seconds').setDescription('0 to disable, max 21600').setRequired(true).setMinValue(0).setMaxValue(21600))
        .addChannelOption((o) => o.setName('channel').setDescription('Defaults to this channel')),
      async run(ctx, interaction) {
        const seconds = interaction.options.getInteger('seconds', true);
        const channel = interaction.options.getChannel('channel') || interaction.channel;
        await channel.setRateLimitPerUser(seconds, `Slowmode set by ${interaction.user.tag}`);
        await createCase(ctx, interaction.guild, {
          moderator: interaction.user,
          action: 'slowmode',
          reason: `Set slowmode to ${seconds}s in #${channel.name}`,
          dm: false,
          metadata: { channelId: channel.id, seconds },
        });
        return replySuccess(interaction, seconds ? `Slowmode set to **${seconds}s** in ${channel}.` : `Slowmode disabled in ${channel}.`);
      },
    }),
    defineCommand({
      name: 'lock',
      description: 'Lock a channel so members cannot send messages',
      category: 'Moderation',
      feature: 'moderation',
      permission: 'mod',
      options: (b) => b
        .addChannelOption((o) => o.setName('channel').setDescription('Defaults to this channel'))
        .addStringOption((o) => o.setName('reason').setDescription('Reason').setMaxLength(500)),
      async run(ctx, interaction) {
        const channel = interaction.options.getChannel('channel') || interaction.channel;
        const reason = interaction.options.getString('reason') || 'No reason provided';
        await channel.permissionOverwrites.edit(interaction.guild.roles.everyone, { SendMessages: false });
        await createCase(ctx, interaction.guild, { moderator: interaction.user, action: 'lock', reason, dm: false, metadata: { channelId: channel.id } });
        return replySuccess(interaction, `${channel} is now locked.`);
      },
    }),
    defineCommand({
      name: 'unlock',
      description: 'Unlock a channel',
      category: 'Moderation',
      feature: 'moderation',
      permission: 'mod',
      options: (b) => b
        .addChannelOption((o) => o.setName('channel').setDescription('Defaults to this channel')),
      async run(ctx, interaction) {
        const channel = interaction.options.getChannel('channel') || interaction.channel;
        await channel.permissionOverwrites.edit(interaction.guild.roles.everyone, { SendMessages: null });
        await createCase(ctx, interaction.guild, {
          moderator: interaction.user,
          action: 'unlock',
          reason: `Unlocked #${channel.name}`,
          dm: false,
          metadata: { channelId: channel.id },
        });
        return replySuccess(interaction, `${channel} is now unlocked.`);
      },
    }),
  ],
};
