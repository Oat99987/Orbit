import {
  AttachmentBuilder,
  ContainerBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  MessageFlags,
  SeparatorBuilder,
  TextDisplayBuilder,
} from 'discord.js';
import { applyPlaceholders, renderWelcomeCard } from '@orbit/shared';
import { defineCommand } from '../core/commands.js';
import { getChannel } from '../utils/discord.js';
import { defer } from '../utils/responses.js';

function plain(text, guild, member) {
  return applyPlaceholders(text, {
    user: member.user,
    member,
    guild,
  }).replace(/<@!?\d+>/g, member.displayName || member.user.username);
}

export async function buildGoodbyeCard(guild, member, settings) {
  const title = plain(settings.cardTitle || 'Farewell, {username}', guild, member);
  const subtitle = plain(settings.cardSubtitle || 'We now have {membercount} members', guild, member);
  const buffer = await renderWelcomeCard({
    username: member.displayName || member.user.username,
    avatarUrl: member.displayAvatarURL({ extension: 'png', size: 256 }),
    guildName: guild.name,
    memberCount: guild.memberCount,
    title,
    subtitle,
    background: settings.cardBg || '#170F1B',
    accent: settings.cardAccent || '#F472B6',
    footer: `Member since ${member.joinedAt ? member.joinedAt.toLocaleDateString('en-US') : '—'}`,
  });
  return new AttachmentBuilder(buffer, { name: 'goodbye.png' });
}

export async function buildGoodbyePayload(ctx, guild, member, settings, { test = false } = {}) {
  const style = settings.style || 'text';
  const text = applyPlaceholders(settings.message || '**{username}** left {server}. We now have {membercount} members.', {
    user: member.user,
    member,
    guild,
  });
  const content = [test ? '*(test)*' : null, text].filter(Boolean).join(' ');

  let file = null;
  if (settings.card) {
    try {
      file = await buildGoodbyeCard(guild, member, settings);
    } catch (err) {
      ctx?.logger?.debug?.('Goodbye card generation failed', err);
    }
  }
  const files = file ? [file] : [];
  const accent = settings.color || '#EF4444';

  if (style === 'embed') {
    const embed = {
      color: parseInt(String(accent).replace('#', ''), 16) || 0xef4444,
      title: plain(settings.title || 'Goodbye, {username}', guild, member).slice(0, 256),
      description: text.slice(0, 4000),
    };
    if (file) embed.image = { url: 'attachment://goodbye.png' };
    return { embeds: [embed], files };
  }

  if (style === 'components') {
    const box = new ContainerBuilder().setAccentColor(parseInt(String(accent).replace('#', ''), 16) || 0xef4444);
    box.addTextDisplayComponents(new TextDisplayBuilder().setContent(`### ${plain(settings.title || 'Goodbye, {username}', guild, member)}`.slice(0, 4000)));
    box.addSeparatorComponents(new SeparatorBuilder().setDivider(true));
    box.addTextDisplayComponents(new TextDisplayBuilder().setContent(text.slice(0, 4000)));
    if (file) {
      box.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(
        new MediaGalleryItemBuilder().setURL('attachment://goodbye.png'),
      ));
    }
    const payload = {
      flags: MessageFlags.IsComponentsV2 | (test ? MessageFlags.Ephemeral : 0),
      components: [box],
    };
    if (files.length) payload.files = files;
    return payload;
  }

  const payload = { content };
  if (files.length) payload.files = files;
  return payload;
}

export default {
  key: 'goodbye',
  events: {
    async guildMemberRemove(ctx, member) {
      const guild = member.guild;
      const settings = ctx.store.ensure(guild.id).settings.goodbye;
      if (settings.enabled === false) return;
      const channel = await getChannel(guild, settings.channelId);
      if (channel?.isTextBased?.()) {
        try {
          const payload = await buildGoodbyePayload(ctx, guild, member, settings);
          const sent = await channel.send(payload).catch(() => null);
          const autoDelete = Number(settings.autoDeleteSeconds) || 0;
          if (sent && autoDelete > 0) {
            setTimeout(() => sent.delete().catch(() => {}), Math.min(autoDelete, 86400) * 1000).unref?.();
          }
        } catch (err) {
          ctx.logger.debug('Goodbye message failed', err);
        }
      }
      if (settings.dm) {
        const dm = applyPlaceholders(settings.dmMessage || 'Goodbye {username}, thanks for being part of {server}!', {
          user: member.user,
          member,
          guild,
        });
        await member.user.send(dm).catch(() => {});
      }
    },
  },
  commands: [
    defineCommand({
      name: 'goodbye',
      description: 'Preview or test the goodbye message',
      category: 'Welcome & Community',
      feature: 'goodbye',
      permission: 'admin',
      options: (b) => b
        .addSubcommand((s) => s.setName('test').setDescription('Send a sample goodbye in a channel')
          .addChannelOption((o) => o.setName('channel').setDescription('Where to send it')))
        .addSubcommand((s) => s.setName('preview').setDescription('Show a private preview of the goodbye message')),
      async run(ctx, interaction) {
        await defer(interaction, true);
        const sub = interaction.options.getSubcommand();
        const settings = ctx.store.ensure(interaction.guildId).settings.goodbye;
        const me = await interaction.guild.members.fetch(interaction.user.id);

        if (sub === 'preview') {
          const payload = await buildGoodbyePayload(ctx, interaction.guild, me, settings, { test: true });
          return interaction.editReply(payload).catch(() => {});
        }

        const channel = interaction.options.getChannel('channel') || interaction.channel;
        const target = await getChannel(interaction.guild, channel.id);
        if (!target?.isTextBased?.()) return interaction.editReply({ content: '❌ That channel cannot receive messages.' });
        const payload = await buildGoodbyePayload(ctx, interaction.guild, me, settings, { test: true });
        delete payload.flags;
        if (payload.components) payload.flags = MessageFlags.IsComponentsV2;
        const sent = await target.send(payload).catch(() => null);
        return interaction.editReply({ content: sent ? `✅ Test goodbye sent to ${target}.` : '❌ Could not send the test goodbye.' });
      },
    }),
  ],
};
