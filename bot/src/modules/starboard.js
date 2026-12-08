import { MessageFlags } from 'discord.js';
import { defineCommand } from '../core/commands.js';
import { baseEmbed } from '../core/embeds.js';
import { getChannel } from '../utils/discord.js';

async function starCount(reaction, settings) {
  const users = await reaction.users.fetch().catch(() => null);
  if (!users) return reaction.count || 0;
  const message = reaction.message;
  return users.filter((u) => !u.bot && (settings.allowSelfStar || u.id !== message.author?.id)).size;
}

async function removeEntry(ctx, guildId, messageId) {
  const data = ctx.store.ensure(guildId);
  const entry = data.data.starboard.entries[messageId];
  if (!entry) return;
  const channel = await getChannel(ctx.client.guilds.cache.get(guildId), entry.channelId);
  const boardMessage = await channel?.messages.fetch(entry.boardMessageId).catch(() => null);
  await boardMessage?.delete().catch(() => {});
  await ctx.store.mutate(guildId, (d) => {
    delete d.data.starboard.entries[messageId];
  });
}

export default {
  key: 'starboard',
  events: {
    async messageReactionAdd(ctx, reaction, user) {
      if (user.bot || !reaction.message.guild) return;
      if (reaction.message.partial) await reaction.message.fetch().catch(() => {});
      const guild = reaction.message.guild;
      const settings = ctx.store.ensure(guild.id).settings.starboard;
      if (!settings.channelId) return;
      if (reaction.message.channelId === settings.channelId) return;
      if (settings.ignoreBots && reaction.message.author?.bot) return;
      const emoji = String(reaction.emoji);
      if (emoji !== settings.emoji && reaction.emoji.name !== settings.emoji) return;

      const count = await starCount(reaction, settings);
      if (count < (settings.threshold || 3)) return;

      const channel = await getChannel(guild, settings.channelId);
      if (!channel?.isTextBased?.()) return;
      const data = ctx.store.ensure(guild.id);
      const existing = data.data.starboard.entries[reaction.message.id];

      const embed = baseEmbed('warn')
        .setAuthor({ name: reaction.message.author?.tag || 'Unknown', iconURL: reaction.message.author?.displayAvatarURL?.() })
        .setDescription(String(reaction.message.content || '').slice(0, 3500) || '*No text*')
        .addFields({ name: 'Source', value: `[Jump to message](${reaction.message.url})` })
        .setFooter({ text: `${settings.emoji} ${count} · #${reaction.message.channel?.name || 'channel'}` })
        .setTimestamp(reaction.message.createdAt);
      const image = reaction.message.attachments.find((a) => a.contentType?.startsWith('image/'));
      if (image) embed.setImage(image.url);

      if (existing) {
        const boardMessage = await channel.messages.fetch(existing.boardMessageId).catch(() => null);
        if (boardMessage) {
          await boardMessage.edit({ embeds: [embed] }).catch(() => {});
          await ctx.store.mutate(guild.id, (d) => {
            if (d.data.starboard.entries[reaction.message.id]) d.data.starboard.entries[reaction.message.id].count = count;
          });
          return;
        }
      }

      const boardMessage = await channel.send({ content: `${settings.emoji} **${count}** · <#${reaction.message.channelId}>`, embeds: [embed] }).catch(() => null);
      if (!boardMessage) return;
      await ctx.store.mutate(guild.id, (d) => {
        d.data.starboard.entries[reaction.message.id] = {
          boardMessageId: boardMessage.id,
          channelId: channel.id,
          count,
          starredAt: Date.now(),
        };
      });
    },

    async messageReactionRemove(ctx, reaction, user) {
      if (user.bot || !reaction.message.guild) return;
      const guild = reaction.message.guild;
      const settings = ctx.store.ensure(guild.id).settings.starboard;
      if (!settings.channelId) return;
      const emoji = String(reaction.emoji);
      if (emoji !== settings.emoji && reaction.emoji.name !== settings.emoji) return;
      const data = ctx.store.ensure(guild.id);
      if (!data.data.starboard.entries[reaction.message.id]) return;
      const count = await starCount(reaction, settings);
      if (count < (settings.threshold || 3)) {
        await removeEntry(ctx, guild.id, reaction.message.id);
      }
    },
  },
  commands: [
    defineCommand({
      name: 'starboard',
      description: 'Configure the starboard channel and threshold',
      category: 'Engagement',
      feature: 'starboard',
      permission: 'admin',
      options: (b) => b
        .addSubcommand((s) => s.setName('setup').setDescription('Set the starboard channel')
          .addChannelOption((o) => o.setName('channel').setDescription('Starboard channel').setRequired(true))
          .addIntegerOption((o) => o.setName('threshold').setDescription('Stars required (1-50)').setMinValue(1).setMaxValue(50))
          .addStringOption((o) => o.setName('emoji').setDescription('Reaction emoji (default ⭐)')))
        .addSubcommand((s) => s.setName('remove').setDescription('Remove a message from the starboard')
          .addStringOption((o) => o.setName('message_id').setDescription('Original message ID').setRequired(true))),
      async run(ctx, interaction) {
        const sub = interaction.options.getSubcommand();
        if (sub === 'remove') {
          const messageId = interaction.options.getString('message_id', true);
          await removeEntry(ctx, interaction.guildId, messageId);
          return interaction.reply({ content: '🗑️ Removed from the starboard.', flags: MessageFlags.Ephemeral });
        }
        const channel = interaction.options.getChannel('channel', true);
        const patch = { channelId: channel.id };
        const threshold = interaction.options.getInteger('threshold');
        if (threshold) patch.threshold = threshold;
        const emoji = interaction.options.getString('emoji');
        if (emoji) patch.emoji = emoji;
        await ctx.store.updateSettings(interaction.guildId, 'starboard', patch);
        return interaction.reply({ content: `⭐ Starboard set to ${channel} (threshold ${patch.threshold || ctx.store.setting(interaction.guildId, 'starboard', 'threshold')}).`, flags: MessageFlags.Ephemeral });
      },
    }),
  ],
};
