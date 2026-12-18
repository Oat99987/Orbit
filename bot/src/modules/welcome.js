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
  }).replace(/<@!?\d+>/g, member.displayName);
}

export async function buildWelcomeCard(guild, member, settings) {
  const title = plain(settings.welcomeCardTitle || 'Welcome to {server}', guild, member);
  const subtitle = plain(settings.welcomeCardSubtitle || 'Member #{membercount}', guild, member);
  const buffer = await renderWelcomeCard({
    username: member.displayName || member.user.username,
    avatarUrl: member.displayAvatarURL({ extension: 'png', size: 256 }),
    guildName: guild.name,
    memberCount: guild.memberCount,
    title,
    subtitle,
    background: settings.welcomeCardBg || '#0F172A',
    accent: settings.welcomeCardAccent || '#22D3EE',
  });
  return new AttachmentBuilder(buffer, { name: 'welcome.png' });
}

/**
 * Build the welcome message payload for the configured style.
 * Exported so the dashboard-facing tests and the preview command share it.
 */
export async function buildWelcomePayload(ctx, guild, member, settings, { test = false } = {}) {
  const style = settings.style || 'text';
  const text = applyPlaceholders(settings.welcomeMessage || 'Welcome {user} to **{server}**! You are member #{membercount}.', {
    user: member.user,
    member,
    guild,
  });
  const mention = settings.welcomeMention !== false ? `${member}` : '';
  const content = [test ? '*(test)*' : null, style === 'text' && mention ? mention : null, text].filter(Boolean).join(' ');

  let file = null;
  if (settings.welcomeCard) {
    try {
      file = await buildWelcomeCard(guild, member, settings);
    } catch (err) {
      ctx?.logger?.debug?.('Welcome card generation failed', err);
    }
  }
  const files = file ? [file] : [];
  const accent = settings.welcomeColor || '#22D3EE';

  if (style === 'embed') {
    const embed = {
      color: parseInt(String(accent).replace('#', ''), 16) || 0x22d3ee,
      title: plain(settings.welcomeTitle || 'Welcome to {server}', guild, member).slice(0, 256),
      description: [mention, text].filter(Boolean).join('\n').slice(0, 4000),
    };
    if (file) embed.image = { url: 'attachment://welcome.png' };
    const payload = { embeds: [embed], files };
    if (mention) payload.allowedMentions = { users: [member.id] };
    return payload;
  }

  if (style === 'components') {
    const box = new ContainerBuilder().setAccentColor(parseInt(String(accent).replace('#', ''), 16) || 0x22d3ee);
    box.addTextDisplayComponents(new TextDisplayBuilder().setContent(`### ${plain(settings.welcomeTitle || 'Welcome to {server}', guild, member)}`.slice(0, 4000)));
    box.addSeparatorComponents(new SeparatorBuilder().setDivider(true));
    box.addTextDisplayComponents(new TextDisplayBuilder().setContent(`${mention ? `${mention}\n` : ''}${text}`.slice(0, 4000)));
    if (file) {
      box.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(
        new MediaGalleryItemBuilder().setURL('attachment://welcome.png'),
      ));
    }
    const payload = {
      flags: MessageFlags.IsComponentsV2 | (test ? MessageFlags.Ephemeral : 0),
      components: [box],
    };
    if (files.length) payload.files = files;
    if (mention) payload.allowedMentions = { users: [member.id] };
    return payload;
  }

  const payload = { content };
  if (files.length) payload.files = files;
  if (mention) payload.allowedMentions = { users: [member.id] };
  return payload;
}

export default {
  key: 'welcome',
  events: {
    async guildMemberAdd(ctx, member) {
      const guild = member.guild;
      const settings = ctx.store.ensure(guild.id).settings.welcome;
      if (!settings.welcomeEnabled) return;

      const channel = await getChannel(guild, settings.welcomeChannelId);
      if (channel?.isTextBased?.()) {
        try {
          const payload = await buildWelcomePayload(ctx, guild, member, settings);
          const sent = await channel.send(payload).catch(() => null);
          const autoDelete = Number(settings.autoDeleteSeconds) || 0;
          if (sent && autoDelete > 0) {
            setTimeout(() => sent.delete().catch(() => {}), Math.min(autoDelete, 86400) * 1000).unref?.();
          }
        } catch (err) {
          ctx.logger.debug('Welcome message failed', err);
        }
      }

      if (settings.welcomeDm) {
        const dm = applyPlaceholders(settings.welcomeDmMessage || 'Thanks for joining {server}!', {
          user: member.user,
          member,
          guild,
        });
        await member.send(dm).catch(() => {});
      }
    },
  },
  commands: [
    defineCommand({
      name: 'welcome',
      description: 'Preview or test the welcome message',
      category: 'Welcome & Community',
      feature: 'welcome',
      permission: 'admin',
      options: (b) => b.addSubcommand((s) => s.setName('test').setDescription('Send a sample welcome in a channel')
        .addChannelOption((o) => o.setName('channel').setDescription('Where to send it')))
        .addSubcommand((s) => s.setName('preview').setDescription('Show a private preview of the welcome message')),
      async run(ctx, interaction) {
        await defer(interaction, true);
        const sub = interaction.options.getSubcommand();
        const settings = ctx.store.ensure(interaction.guildId).settings.welcome;
        const me = await interaction.guild.members.fetch(interaction.user.id);

        if (sub === 'preview') {
          const payload = await buildWelcomePayload(ctx, interaction.guild, me, settings, { test: true });
          return interaction.editReply(payload).catch(() => {});
        }

        const channel = interaction.options.getChannel('channel') || interaction.channel;
        const target = await getChannel(interaction.guild, channel.id);
        if (!target?.isTextBased?.()) return interaction.editReply({ content: '❌ That channel cannot receive messages.' });
        const payload = await buildWelcomePayload(ctx, interaction.guild, me, settings, { test: true });
        delete payload.flags;
        if (payload.components) {
          // Keep the test message public rather than ephemeral.
          payload.flags = MessageFlags.IsComponentsV2;
        }
        const sent = await target.send(payload).catch(() => null);
        return interaction.editReply({ content: sent ? `✅ Test welcome sent to ${target}.` : '❌ Could not send the test welcome.' });
      },
    }),
  ],
};
