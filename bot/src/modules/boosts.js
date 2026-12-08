import { MessageFlags } from 'discord.js';
import { applyPlaceholders } from '@orbit/shared';
import { defineCommand } from '../core/commands.js';
import { getChannel } from '../utils/discord.js';

async function announceBoost(ctx, guild, member) {
  const settings = ctx.store.ensure(guild.id).settings.boosts;
  const channel = await getChannel(guild, settings.channelId);
  if (channel?.isTextBased?.()) {
    const content = applyPlaceholders(settings.message || '🚀 {user} just boosted **{server}**!', {
      user: member.user,
      member,
      guild,
    });
    await channel.send({ content }).catch(() => {});
  }
  if (settings.boosterRoleId) {
    const role = guild.roles.cache.get(settings.boosterRoleId);
    if (role && role.position < guild.members.me.roles.highest.position) {
      await member.roles.add(role, 'Server boost').catch(() => {});
    }
  }
}

export default {
  key: 'boosts',
  events: {
    async guildMemberUpdate(ctx, oldMember, newMember) {
      const before = oldMember?.premiumSinceTimestamp || null;
      const after = newMember?.premiumSinceTimestamp || null;
      if (before || !after) {
        if (before && !after) {
          const settings = ctx.store.ensure(newMember.guild.id).settings.boosts;
          if (settings.removeOnUnboost && settings.boosterRoleId) {
            const member = await newMember.guild.members.fetch(newMember.id).catch(() => null);
            await member?.roles.remove(settings.boosterRoleId, 'Boost ended').catch(() => {});
          }
        }
        return;
      }
      await announceBoost(ctx, newMember.guild, newMember);
    },
  },
  commands: [
    defineCommand({
      name: 'boost',
      description: 'Preview the boost message',
      category: 'Engagement',
      feature: 'boosts',
      permission: 'admin',
      options: (b) => b.addSubcommand((s) => s.setName('test').setDescription('Send a test boost message')),
      async run(ctx, interaction) {
        const me = await interaction.guild.members.fetch(interaction.user.id);
        await announceBoost(ctx, interaction.guild, me);
        return interaction.reply({ content: '🚀 Test boost message sent.', flags: MessageFlags.Ephemeral });
      },
    }),
  ],
};
