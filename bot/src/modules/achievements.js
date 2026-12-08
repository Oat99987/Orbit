import { MessageFlags } from 'discord.js';
import { ensureUser, newId } from '@orbit/shared';
import { defineCommand } from '../core/commands.js';
import { baseEmbed } from '../core/embeds.js';
import { getChannel } from '../utils/discord.js';
import { replyError } from '../utils/responses.js';

const TRIGGERS = ['messages', 'level', 'invites', 'balance'];

async function evaluate(ctx, guildId, userId, trigger, value) {
  const data = ctx.store.ensure(guildId);
  const definitions = data.data.achievements.definitions.filter((d) => d.trigger === trigger);
  if (!definitions.length) return;
  const granted = await ctx.store.mutate(guildId, (guild) => {
    const user = ensureUser(guild, userId);
    const newly = [];
    for (const def of definitions) {
      if (value >= def.threshold && !user.achievements.includes(def.id)) {
        user.achievements.push(def.id);
        newly.push(def);
      }
    }
    return newly;
  });
  if (!granted.length) return;

  const settings = data.settings.achievements;
  if (settings.announce) {
    const channel = await getChannel(ctx.client.guilds.cache.get(guildId), settings.announceChannelId);
    if (channel?.isTextBased?.()) {
      for (const def of granted) {
        await channel.send({
          content: `🏆 <@${userId}> unlocked **${def.emoji || '🏅'} ${def.name}** — ${def.description || `${trigger} reached ${def.threshold}`}`,
        }).catch(() => {});
      }
    }
  }
}

export default {
  key: 'achievements',
  events: {
    'orbit:message': (ctx, payload) => evaluate(ctx, payload.guildId, payload.userId, 'messages', payload.messages),
    'orbit:levelUp': (ctx, payload) => evaluate(ctx, payload.guildId, payload.userId, 'level', payload.level),
    'orbit:invite': async (ctx, payload) => {
      const data = ctx.store.ensure(payload.guildId);
      const count = data.data.invites.counts[payload.inviterId] || 0;
      await evaluate(ctx, payload.guildId, payload.inviterId, 'invites', count);
    },
    'orbit:balance': async (ctx, payload) => evaluate(ctx, payload.guildId, payload.userId, 'balance', payload.balance),
  },
  commands: [
    defineCommand({
      name: 'achievements',
      description: 'Show achievement badges for a member',
      category: 'Engagement',
      feature: 'achievements',
      options: (b) => b.addUserOption((o) => o.setName('user').setDescription('Defaults to you')),
      async run(ctx, interaction) {
        const user = interaction.options.getUser('user') || interaction.user;
        const data = ctx.store.ensure(interaction.guildId);
        const defs = data.data.achievements.definitions;
        const userData = ensureUser(data, user.id);
        if (!defs.length) return interaction.reply({ content: 'No achievements have been created yet.', flags: MessageFlags.Ephemeral });
        const embed = baseEmbed('cyan')
          .setTitle(`Achievements · ${user.tag}`)
          .setDescription(defs.map((d) => `${userData.achievements.includes(d.id) ? '✅' : '🔒'} **${d.emoji || '🏅'} ${d.name}**\n> ${d.description || `${d.trigger} ≥ ${d.threshold}`}`).join('\n\n'))
          .setFooter({ text: `${userData.achievements.length}/${defs.length} unlocked` });
        return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      },
    }),
    defineCommand({
      name: 'achievement',
      description: 'Create or delete achievements',
      category: 'Engagement',
      feature: 'achievements',
      permission: 'admin',
      options: (b) => b
        .addSubcommand((s) => s.setName('create').setDescription('Create an achievement')
          .addStringOption((o) => o.setName('name').setDescription('Achievement name').setRequired(true).setMaxLength(80))
          .addStringOption((o) => o.setName('trigger').setDescription('What unlocks it?').setRequired(true)
            .addChoices(...TRIGGERS.map((t) => ({ name: t, value: t }))))
          .addIntegerOption((o) => o.setName('threshold').setDescription('Required amount').setRequired(true).setMinValue(1))
          .addStringOption((o) => o.setName('description').setDescription('Description').setMaxLength(200))
          .addStringOption((o) => o.setName('emoji').setDescription('Badge emoji')))
        .addSubcommand((s) => s.setName('delete').setDescription('Delete an achievement')
          .addStringOption((o) => o.setName('id').setDescription('Achievement ID').setRequired(true)))
        .addSubcommand((s) => s.setName('list').setDescription('List achievements')),
      async run(ctx, interaction) {
        const sub = interaction.options.getSubcommand();
        const data = ctx.store.ensure(interaction.guildId);
        if (sub === 'list') {
          const defs = data.data.achievements.definitions;
          return interaction.reply({ content: defs.length ? defs.map((d) => `\`${d.id}\` **${d.name}** — ${d.trigger} ≥ ${d.threshold}`).join('\n') : 'None yet.', flags: MessageFlags.Ephemeral });
        }
        if (sub === 'create') {
          const definition = {
            id: newId('ach'),
            name: interaction.options.getString('name', true),
            description: interaction.options.getString('description') || '',
            trigger: interaction.options.getString('trigger', true),
            threshold: interaction.options.getInteger('threshold', true),
            emoji: interaction.options.getString('emoji') || '🏅',
            createdAt: Date.now(),
          };
          await ctx.store.mutate(interaction.guildId, (d) => {
            d.data.achievements.definitions.push(definition);
          });
          return interaction.reply({ content: `🏆 Created **${definition.name}** (\`${definition.id}\`).`, flags: MessageFlags.Ephemeral });
        }
        const id = interaction.options.getString('id', true);
        const exists = data.data.achievements.definitions.some((d) => d.id === id);
        if (!exists) return replyError(interaction, 'No achievement with that ID.');
        await ctx.store.mutate(interaction.guildId, (d) => {
          d.data.achievements.definitions = d.data.achievements.definitions.filter((x) => x.id !== id);
        });
        return interaction.reply({ content: '🗑️ Achievement deleted.', flags: MessageFlags.Ephemeral });
      },
    }),
  ],
};
