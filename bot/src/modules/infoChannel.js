import {
  AttachmentBuilder,
  ContainerBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  MessageFlags,
  SeparatorBuilder,
  TextDisplayBuilder,
} from 'discord.js';
import { renderInfoCard } from '@orbit/shared';
import { baseEmbed } from '../core/embeds.js';
import { defineCommand } from '../core/commands.js';
import { getChannel } from '../utils/discord.js';
import { replyError } from '../utils/responses.js';

async function buildBanner(guild, settings) {
  if (settings.useBannerImage === false) return null;
  try {
    const buffer = await renderInfoCard({
      title: String(settings.title || 'Server Information').slice(0, 120),
      subtitle: String(settings.bannerSubtitle || '').slice(0, 120),
      guildName: guild.name,
      content: String(settings.content || ''),
      accent: settings.bannerAccent || settings.color || '#22D3EE',
      background: settings.bannerBackground || '#0F172A',
    });
    return new AttachmentBuilder(buffer, { name: 'info.png' });
  } catch {
    return null;
  }
}

export async function buildInfoPayload(ctx, guild, settings, { ephemeral = false } = {}) {
  const style = settings.style === 'components' ? 'components' : 'embed';
  const accent = settings.color || '#22D3EE';
  const file = await buildBanner(guild, settings);
  const files = file ? [file] : [];

  if (style === 'components') {
    const box = new ContainerBuilder().setAccentColor(parseInt(String(accent).replace('#', ''), 16) || 0x22d3ee);
    box.addTextDisplayComponents(new TextDisplayBuilder().setContent(`### ${String(settings.title || 'Server Information').slice(0, 256)}`));
    box.addSeparatorComponents(new SeparatorBuilder().setDivider(true));
    box.addTextDisplayComponents(new TextDisplayBuilder().setContent(String(settings.content || '').slice(0, 4000) || '\u200b'));
    if (file) {
      box.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(
        new MediaGalleryItemBuilder().setURL('attachment://info.png'),
      ));
    }
    const payload = {
      flags: MessageFlags.IsComponentsV2 | (ephemeral ? MessageFlags.Ephemeral : 0),
      components: [box],
    };
    if (files.length) payload.files = files;
    return payload;
  }

  const embed = baseEmbed(accent)
    .setTitle(String(settings.title || 'Server Information').slice(0, 256))
    .setDescription(String(settings.content || '').slice(0, 4000) || '\u200b');
  if (file) embed.setImage('attachment://info.png');
  const payload = { embeds: [embed], files };
  if (ephemeral) payload.flags = MessageFlags.Ephemeral;
  return payload;
}

async function upsertInfo(ctx, guild, force = false) {
  const data = ctx.store.ensure(guild.id);
  const settings = data.settings.infoChannel;
  if (!settings.channelId) return null;
  const channel = await getChannel(guild, settings.channelId);
  if (!channel?.isTextBased?.()) return null;

  const info = data.data.info || {};
  const style = settings.style === 'components' ? 'components' : 'embed';
  const payload = await buildInfoPayload(ctx, guild, settings);

  let message = null;
  let messageId = info.messageId;
  if (messageId && !force && info.style === style) {
    message = await channel.messages.fetch(messageId).catch(() => null);
  } else if (messageId) {
    // Style changed (V2 <-> embed): repost cleanly.
    const old = await channel.messages.fetch(messageId).catch(() => null);
    await old?.delete().catch(() => {});
    messageId = null;
  }

  if (message) {
    await message.edit(payload).catch(() => {});
  } else {
    const sent = await channel.send(payload).catch(() => null);
    if (!sent) return null;
    messageId = sent.id;
  }
  await ctx.store.mutate(guild.id, (d) => {
    d.data.info = { channelId: channel.id, messageId, style, updatedAt: Date.now() };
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
        .addSubcommand((s) => s.setName('setup').setDescription('Post the information message')
          .addChannelOption((o) => o.setName('channel').setDescription('Channel to post in')))
        .addSubcommand((s) => s.setName('update').setDescription('Refresh the existing information message'))
        .addSubcommand((s) => s.setName('preview').setDescription('Show the configured information message privately')),
      async run(ctx, interaction) {
        const sub = interaction.options.getSubcommand();
        const settings = ctx.store.ensure(interaction.guildId).settings.infoChannel;
        if (sub === 'preview') {
          await interaction.deferReply({ flags: MessageFlags.Ephemeral });
          const payload = await buildInfoPayload(ctx, interaction.guild, settings, { ephemeral: true });
          return interaction.editReply(payload);
        }
        if (sub === 'setup') {
          const channel = interaction.options.getChannel('channel');
          if (channel) {
            await ctx.store.updateSettings(interaction.guildId, 'infoChannel', { channelId: channel.id });
            settings.channelId = channel.id;
          }
        }
        if (!settings.channelId && !interaction.options.getChannel('channel')) {
          return replyError(interaction, 'Choose a channel first: `/infochannel setup channel:#info`');
        }
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const messageId = await upsertInfo(ctx, interaction.guild, false);
        if (!messageId) return interaction.editReply({ content: '❌ Could not post the information message. Check the channel and my permissions.' });
        return interaction.editReply({ content: '✅ Information message posted/updated with its generated SVG banner.' });
      },
    }),
  ],
};
