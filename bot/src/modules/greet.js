import { MessageFlags } from 'discord.js';
import { applyPlaceholders } from '@orbit/shared';
import { defineCommand } from '../core/commands.js';
import { getChannel } from '../utils/discord.js';

async function greetMember(ctx, member) {
  const guild = member.guild;
  const settings = ctx.store.ensure(guild.id).settings.greet;
  if (!settings.channelId) return;
  const channel = await getChannel(guild, settings.channelId);
  if (!channel?.isTextBased?.()) return;

  let target = null;
  if (settings.mode === 'random') {
    const candidates = [...guild.members.cache.values()].filter((m) => !m.user.bot && m.id !== member.id);
    target = candidates.length ? candidates[Math.floor(Math.random() * candidates.length)] : null;
  } else if (settings.userId) {
    target = await guild.members.fetch(settings.userId).catch(() => null);
  }

  const content = applyPlaceholders(settings.message || 'Hey {target}, say hi to {user}!', {
    user: member.user,
    member,
    guild,
    target: target?.user || null,
  });
  await channel.send({ content, allowedMentions: target ? { users: [target.id] } : { parse: [] } }).catch(() => {});
}

export default {
  key: 'greet',
  events: {
    async guildMemberAdd(ctx, member) {
      if (!member.user.bot) await greetMember(ctx, member);
    },
  },
  commands: [
    defineCommand({
      name: 'greet',
      description: 'Send a test greet message',
      category: 'Welcome & Community',
      feature: 'greet',
      permission: 'admin',
      options: (b) => b.addSubcommand((s) => s.setName('test').setDescription('Send a sample greet message')),
      async run(ctx, interaction) {
        const me = await interaction.guild.members.fetch(interaction.user.id);
        await greetMember(ctx, me);
        return interaction.reply({ content: '✅ Greet message sent.', flags: MessageFlags.Ephemeral });
      },
    }),
  ],
};
