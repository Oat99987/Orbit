import { MessageFlags } from 'discord.js';
import { baseEmbed } from '../core/embeds.js';
import { defineCommand } from '../core/commands.js';
import { getChannel } from '../utils/discord.js';
import { replyError } from '../utils/responses.js';

async function upsertInfo(ctx, guild, force = false) {
  const data = ctx.store.ensure(guild.id);
  const settings = data.settings.infoChannel;
  if (!settings.channelId) return null;
  const channel = await getChannel(guild, settings.channelId);
  if (!channel?.isTextBased?.()) return null;

  const embed = baseEmbed(settings.color || '#22D3EE')
    .setTitle(String(settings.title || 'Server Information').slice(0, 256))
    .setDescription(String(settings.content || '').slice(0, 4000));

  let message = null;
  let messageId = data.data.info?.messageId;
  if (messageId && !force) {
    message = await channel.messages.fetch(messageId).catch(() => null);
  }
  if (message) {
    await message.edit({ embeds: [embed] }).catch(() => {});
  } else {
    const sent = await channel.send({ embeds: [embed] }).catch(() => null);
    if (!sent) return null;
    messageId = sent.id;
  }
  await ctx.store.mutate(guild.id, (d) => {
    d.data.info = { channelId: channel.id, messageId, updatedAt: Date.now() };
  });
  return messageId;
}

export default {
  key: 'infoChannel',
  jobs: {
    async info_update(ctx, job, guild) {
      await upsertInfo(ctx, guild, true);
    },
  },
  commands: [
    defineCommand({
      name: 'infochannel',
      description: 'Post or refresh the information message',
      category: 'Welcome & Community',
      feature: 'infoChannel',
      permission: 'admin',
      options: (b) => b
        .addSubcommand((s) => s.setName('setup').setDescription('Post the information embed')
          .addChannelOption((o) => o.setName('channel').setDescription('Channel to post in')))
        .addSubcommand((s) => s.setName('update').setDescription('Refresh the existing information message'))
        .addSubcommand((s) => s.setName('preview').setDescription('Show the configured embed privately')),
      async run(ctx, interaction) {
        const sub = interaction.options.getSubcommand();
        const data = ctx.store.ensure(interaction.guildId);
        const settings = data.settings.infoChannel;
        if (sub === 'preview') {
          return interaction.reply({
            embeds: [baseEmbed(settings.color || '#22D3EE').setTitle(settings.title || 'Server Information').setDescription(settings.content || '*empty*')],
            flags: MessageFlags.Ephemeral,
          });
        }
        if (sub === 'setup') {
          const channel = interaction.options.getChannel('channel');
          if (channel) await ctx.store.updateSettings(interaction.guildId, 'infoChannel', { channelId: channel.id });
        }
        if (!settings.channelId && !interaction.options.getChannel('channel')) {
          return replyError(interaction, 'Choose a channel first: `/infochannel setup channel:#info`');
        }
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const messageId = await upsertInfo(ctx, interaction.guild, false);
        if (!messageId) return interaction.editReply({ content: '❌ Could not post the information message. Check the channel and my permissions.' });
        return interaction.editReply({ content: '✅ Information message posted/updated.' });
      },
    }),
  ],
};
