import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } from 'discord.js';
import { newId } from '@orbit/shared';
import { defineCommand } from '../core/commands.js';
import { baseEmbed } from '../core/embeds.js';
import { getChannel } from '../utils/discord.js';
import { replyError } from '../utils/responses.js';

function buildRows(panel, guild) {
  const rows = [];
  let row = new ActionRowBuilder();
  panel.options.slice(0, 25).forEach((option, index) => {
    const role = guild.roles.cache.get(option.roleId);
    if (!role) return;
    const button = new ButtonBuilder()
      .setCustomId(`rr:toggle:${panel.id}:${option.roleId}`)
      .setStyle(ButtonStyle.Secondary)
      .setLabel((option.label || role.name).slice(0, 80));
    if (option.emoji) {
      try {
        button.setEmoji(option.emoji);
      } catch {
        /* invalid emoji — leave it off */
      }
    }
    row.addComponents(button);
    if ((index + 1) % 5 === 0) {
      rows.push(row);
      row = new ActionRowBuilder();
    }
  });
  if (row.components.length) rows.push(row);
  return rows;
}

function panelEmbed(panel) {
  const embed = baseEmbed('cyan').setTitle(panel.title || 'Reaction Roles');
  if (panel.description) embed.setDescription(panel.description);
  const lines = panel.options.map((o) => `${o.emoji || '•'} <@&${o.roleId}>`);
  if (lines.length) embed.addFields({ name: 'Roles', value: lines.join('\n').slice(0, 1024) });
  embed.setFooter({ text: panel.mode === 'button' ? 'Click a button to toggle a role' : 'React to toggle a role' });
  return embed;
}

export default {
  key: 'reactionRoles',
  events: {
    async messageReactionAdd(ctx, reaction, user) {
      if (user.bot || !reaction.message.guild) return;
      const guild = reaction.message.guild;
      const data = ctx.store.ensure(guild.id);
      const panel = data.data.reactionRoles.find((p) => p.messageId === reaction.message.id && p.mode === 'reaction');
      if (!panel) return;
      const option = panel.options.find((o) => o.emoji === String(reaction.emoji) || o.emoji === reaction.emoji.name);
      if (!option) return;
      const member = await guild.members.fetch(user.id).catch(() => null);
      if (!member) return;
      const settings = data.settings.reactionRoles;
      if (!settings.allowMultiple) {
        const others = panel.options.filter((o) => o.roleId !== option.roleId).map((o) => o.roleId);
        await member.roles.remove(others, 'Reaction role switch').catch(() => {});
      }
      await member.roles.add(option.roleId, 'Reaction role').catch(() => {});
    },
    async messageReactionRemove(ctx, reaction, user) {
      if (user.bot || !reaction.message.guild) return;
      const guild = reaction.message.guild;
      if (!ctx.store.setting(guild.id, 'reactionRoles', 'removeOnUnreact', true)) return;
      const data = ctx.store.ensure(guild.id);
      const panel = data.data.reactionRoles.find((p) => p.messageId === reaction.message.id && p.mode === 'reaction');
      if (!panel) return;
      const option = panel.options.find((o) => o.emoji === String(reaction.emoji) || o.emoji === reaction.emoji.name);
      if (!option) return;
      const member = await guild.members.fetch(user.id).catch(() => null);
      await member?.roles.remove(option.roleId, 'Reaction removed').catch(() => {});
    },
  },
  interactions: {
    async 'rr:toggle'(ctx, interaction) {
      const [, , panelId, roleId] = interaction.customId.split(':');
      const data = ctx.store.ensure(interaction.guildId);
      const panel = data.data.reactionRoles.find((p) => p.id === panelId);
      if (!panel) return replyError(interaction, 'This reaction-role panel no longer exists.');
      if (!panel.options.some((o) => o.roleId === roleId)) return replyError(interaction, 'That role is not part of this panel.');
      const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
      if (!member) return replyError(interaction, 'Could not find your membership.');
      const role = interaction.guild.roles.cache.get(roleId);
      if (!role) return replyError(interaction, 'That role no longer exists.');
      if (role.position >= interaction.guild.members.me.roles.highest.position) {
        return replyError(interaction, 'I cannot manage that role because it is above my highest role.');
      }
      const has = member.roles.cache.has(roleId);
      if (has) {
        await member.roles.remove(roleId, 'Reaction role');
        return interaction.reply({ content: `➖ Removed **${role.name}**.`, flags: MessageFlags.Ephemeral });
      }
      if (!data.settings.reactionRoles.allowMultiple) {
        const others = panel.options.filter((o) => o.roleId !== roleId).map((o) => o.roleId);
        await member.roles.remove(others, 'Reaction role switch').catch(() => {});
      }
      await member.roles.add(roleId, 'Reaction role');
      return interaction.reply({ content: `➕ Added **${role.name}**.`, flags: MessageFlags.Ephemeral });
    },
  },
  commands: [
    defineCommand({
      name: 'reactionrole',
      description: 'Build self-assignable reaction role panels',
      category: 'Welcome & Community',
      feature: 'reactionRoles',
      permission: 'admin',
      options: (b) => b
        .addSubcommand((s) => s.setName('panel').setDescription('Create a reaction role panel')
          .addChannelOption((o) => o.setName('channel').setDescription('Where to post the panel').setRequired(true))
          .addStringOption((o) => o.setName('title').setDescription('Panel title').setRequired(true))
          .addStringOption((o) => o.setName('mode').setDescription('Reaction or buttons').setRequired(true)
            .addChoices({ name: 'Buttons', value: 'button' }, { name: 'Reactions', value: 'reaction' }))
          .addStringOption((o) => o.setName('description').setDescription('Panel description')))
        .addSubcommand((s) => s.setName('add').setDescription('Add a role option to a panel')
          .addStringOption((o) => o.setName('message_id').setDescription('Panel message ID').setRequired(true))
          .addRoleOption((o) => o.setName('role').setDescription('Role to grant').setRequired(true))
          .addStringOption((o) => o.setName('emoji').setDescription('Emoji/button emoji').setRequired(true))
          .addStringOption((o) => o.setName('label').setDescription('Button label')))
        .addSubcommand((s) => s.setName('remove').setDescription('Remove a role option')
          .addStringOption((o) => o.setName('message_id').setDescription('Panel message ID').setRequired(true))
          .addRoleOption((o) => o.setName('role').setDescription('Role option to remove').setRequired(true)))
        .addSubcommand((s) => s.setName('delete').setDescription('Delete a panel')
          .addStringOption((o) => o.setName('message_id').setDescription('Panel message ID').setRequired(true)))
        .addSubcommand((s) => s.setName('list').setDescription('List panels in this server')),
      async run(ctx, interaction) {
        const sub = interaction.options.getSubcommand();
        const data = ctx.store.ensure(interaction.guildId);

        if (sub === 'list') {
          if (!data.data.reactionRoles.length) return interaction.reply({ content: 'No reaction role panels yet.', flags: MessageFlags.Ephemeral });
          return interaction.reply({
            embeds: [baseEmbed('cyan').setTitle('Reaction role panels').setDescription(data.data.reactionRoles.map((p) => `**${p.title}** · ${p.mode} · ${p.options.length} role(s)\n<#${p.channelId}> \`${p.messageId}\``).join('\n\n'))],
            flags: MessageFlags.Ephemeral,
          });
        }

        if (sub === 'panel') {
          const channel = interaction.options.getChannel('channel', true);
          const target = await getChannel(interaction.guild, channel.id);
          if (!target?.isTextBased?.()) return replyError(interaction, 'That channel cannot hold a panel.');
          const panel = {
            id: newId('rr'),
            channelId: channel.id,
            messageId: null,
            title: interaction.options.getString('title', true),
            description: interaction.options.getString('description') || '',
            mode: interaction.options.getString('mode', true),
            options: [],
            createdAt: Date.now(),
          };
          const message = await target.send({ embeds: [panelEmbed(panel)] });
          panel.messageId = message.id;
          await ctx.store.mutate(interaction.guildId, (d) => {
            d.data.reactionRoles.push(panel);
          });
          return interaction.reply({ content: `✅ Panel created in ${target}. Add roles with \`/reactionrole add message_id:${message.id}\`.`, flags: MessageFlags.Ephemeral });
        }

        const messageId = interaction.options.getString('message_id', true).trim();
        const panel = data.data.reactionRoles.find((p) => p.messageId === messageId);
        if (!panel) return replyError(interaction, 'No panel found with that message ID.');
        const channel = await getChannel(interaction.guild, panel.channelId);
        const message = await channel?.messages.fetch(messageId).catch(() => null);
        if (!message) return replyError(interaction, 'The panel message no longer exists.');

        if (sub === 'delete') {
          await message.delete().catch(() => {});
          await ctx.store.mutate(interaction.guildId, (d) => {
            d.data.reactionRoles = d.data.reactionRoles.filter((p) => p.id !== panel.id);
          });
          return interaction.reply({ content: '🗑️ Panel deleted.', flags: MessageFlags.Ephemeral });
        }

        if (sub === 'add') {
          const role = interaction.options.getRole('role', true);
          if (role.position >= interaction.guild.members.me.roles.highest.position) {
            return replyError(interaction, 'I cannot grant a role that is above my highest role.');
          }
          const option = {
            roleId: role.id,
            emoji: interaction.options.getString('emoji', true),
            label: interaction.options.getString('label') || role.name,
          };
          panel.options.push(option);
          await ctx.store.mutate(interaction.guildId, (d) => {
            const live = d.data.reactionRoles.find((p) => p.id === panel.id);
            if (live) live.options = panel.options;
          });
          if (panel.mode === 'button') {
            await message.edit({ embeds: [panelEmbed(panel)], components: buildRows(panel, interaction.guild) });
          } else {
            await message.react(option.emoji).catch(() => {});
            await message.edit({ embeds: [panelEmbed(panel)] });
          }
          return interaction.reply({ content: `✅ Added ${option.emoji} → **${role.name}**.`, flags: MessageFlags.Ephemeral });
        }

        if (sub === 'remove') {
          const role = interaction.options.getRole('role', true);
          panel.options = panel.options.filter((o) => o.roleId !== role.id);
          await ctx.store.mutate(interaction.guildId, (d) => {
            const live = d.data.reactionRoles.find((p) => p.id === panel.id);
            if (live) live.options = panel.options;
          });
          await message.edit({ embeds: [panelEmbed(panel)], components: panel.mode === 'button' ? buildRows(panel, interaction.guild) : [] }).catch(() => {});
          return interaction.reply({ content: `✅ Removed **${role.name}** from the panel.`, flags: MessageFlags.Ephemeral });
        }
      },
    }),
  ],
};
