import { MessageFlags } from 'discord.js';
import { defineCommand } from '../core/commands.js';
import { caseEmbed } from '../utils/moderation.js';
import { baseEmbed } from '../core/embeds.js';
import { replyError } from '../utils/responses.js';

export default {
  key: 'cases',
  commands: [
    defineCommand({
      name: 'case',
      description: 'View a moderation case by number or ID',
      category: 'Moderation',
      feature: 'cases',
      permission: 'mod',
      options: (b) => b.addStringOption((o) => o.setName('case').setDescription('Case number or ID (e.g. 12)').setRequired(true)),
      async run(ctx, interaction) {
        const query = interaction.options.getString('case', true).replace(/^#/, '').replace(/^case-/, '');
        const data = ctx.store.ensure(interaction.guildId);
        const entry = data.data.cases[`case-${query}`]
          || Object.values(data.data.cases).find((c) => String(c.number) === query);
        if (!entry) return replyError(interaction, `No case found for **${query}**.`);
        return interaction.reply({ embeds: [caseEmbed(entry, interaction.guild)] });
      },
    }),
    defineCommand({
      name: 'cases',
      description: 'List moderation cases for a member',
      category: 'Moderation',
      feature: 'cases',
      permission: 'mod',
      options: (b) => b
        .addUserOption((o) => o.setName('user').setDescription('Member to look up').setRequired(true))
        .addIntegerOption((o) => o.setName('limit').setDescription('How many cases (1-25)').setMinValue(1).setMaxValue(25)),
      async run(ctx, interaction) {
        const user = interaction.options.getUser('user', true);
        const limit = interaction.options.getInteger('limit') || 10;
        const data = ctx.store.ensure(interaction.guildId);
        const cases = Object.values(data.data.cases)
          .filter((c) => c.userId === user.id)
          .sort((a, b) => b.createdAt - a.createdAt)
          .slice(0, limit);
        if (!cases.length) return interaction.reply({ content: `No cases for **${user.tag}**.`, flags: MessageFlags.Ephemeral });
        const embed = baseEmbed('neutral')
          .setTitle(`Cases for ${user.tag}`)
          .setThumbnail(user.displayAvatarURL({ size: 128 }))
          .setDescription(cases.map((c) => `**#${c.number}** · ${c.action} · <t:${Math.floor(c.createdAt / 1000)}:R>\n> ${String(c.reason).slice(0, 120)}`).join('\n\n'))
          .setFooter({ text: `${cases.length} shown` });
        return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      },
    }),
  ],
};
