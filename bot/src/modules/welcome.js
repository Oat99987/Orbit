import { AttachmentBuilder } from 'discord.js';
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

async function buildCard(guild, member, settings) {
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

export default {
  key: 'welcome',
  events: {
    async guildMemberAdd(ctx, member) {
      const guild = member.guild;
      const settings = ctx.store.ensure(guild.id).settings.welcome;

      if (settings.welcomeEnabled) {
        const channel = await getChannel(guild, settings.welcomeChannelId);
        if (channel?.isTextBased?.()) {
          const content = applyPlaceholders(settings.welcomeMessage || 'Welcome {user} to **{server}**!', {
            user: member.user,
            member,
            guild,
          });
          const payload = { content };
          if (settings.welcomeCard) {
            try {
              payload.files = [await buildCard(guild, member, settings)];
            } catch (err) {
              ctx.logger.debug('Welcome card generation failed', err);
            }
          }
          await channel.send(payload).catch(() => {});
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

    async guildMemberRemove(ctx, member) {
      const guild = member.guild;
      const settings = ctx.store.ensure(guild.id).settings.welcome;
      if (!settings.goodbyeEnabled) return;
      const channel = await getChannel(guild, settings.goodbyeChannelId);
      if (!channel?.isTextBased?.()) return;
      const content = applyPlaceholders(settings.goodbyeMessage || '**{username}** left **{server}**.', {
        user: member.user,
        member,
        guild,
      });
      await channel.send({ content }).catch(() => {});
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
        .addSubcommand((s) => s.setName('preview').setDescription('Show a private preview of the welcome card')),
      async run(ctx, interaction) {
        // Card rendering and member fetch can exceed Discord's 3s initial
        // response window, so acknowledge first and edit the reply later.
        await defer(interaction, true);
        const sub = interaction.options.getSubcommand();
        const settings = ctx.store.ensure(interaction.guildId).settings.welcome;
        const me = await interaction.guild.members.fetch(interaction.user.id);
        const card = await buildCard(interaction.guild, me, settings).catch(() => null);

        if (sub === 'preview') {
          if (!card) return interaction.editReply({ content: '❌ Could not render the card. Check the card settings in the dashboard.' });
          return interaction.editReply({ content: '🖼️ Welcome card preview:', files: [card] });
        }

        const channel = interaction.options.getChannel('channel') || interaction.channel;
        const content = applyPlaceholders(settings.welcomeMessage || 'Welcome {user} to **{server}**!', {
          user: me.user,
          member: me,
          guild: interaction.guild,
        });
        const payload = { content: `*(test)* ${content}` };
        if (card) payload.files = [card];
        await channel.send(payload);
        return interaction.editReply({ content: `✅ Test welcome sent to ${channel}.` });
      },
    }),
  ],
};
