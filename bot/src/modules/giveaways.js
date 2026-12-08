import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } from 'discord.js';
import { newId, parseWhen, formatDuration } from '@orbit/shared';
import { defineCommand } from '../core/commands.js';
import { baseEmbed } from '../core/embeds.js';
import { getChannel } from '../utils/discord.js';
import { replyError } from '../utils/responses.js';

function giveawayEmbed(giveaway, ended = false, winners = []) {
  const embed = baseEmbed(ended ? 'neutral' : 'cyan')
    .setTitle(`🎁 ${giveaway.prize}`)
    .setDescription(ended
      ? (winners.length ? `Winners: ${winners.map((id) => `<@${id}>`).join(', ')}` : 'No valid entries — no winner.')
      : `Click the button to enter!\n**Winners:** ${giveaway.winners}\n**Hosted by:** <@${giveaway.hostId}>`)
    .setFooter({ text: `${giveaway.entries.length} entrant(s) · ${giveaway.id}` });
  if (!ended && giveaway.endsAt) embed.addFields({ name: 'Ends', value: `<t:${Math.floor(giveaway.endsAt / 1000)}:R>`, inline: true });
  return embed;
}

function joinRow(giveaway, disabled = false) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`giveaway:join:${giveaway.id}`)
      .setLabel(disabled ? 'Ended' : 'Enter giveaway')
      .setEmoji('🎉')
      .setStyle(ButtonStyle.Primary)
      .setDisabled(disabled),
  );
}

async function endGiveaway(ctx, guild, giveawayId, reroll = false) {
  const data = ctx.store.ensure(guild.id);
  const giveaway = data.data.giveaways[giveawayId];
  if (!giveaway) return null;
  if (giveaway.ended && !reroll) return null;

  const pool = [...new Set(giveaway.entries.filter((id) => id !== giveaway.hostId))];
  const winners = [];
  while (winners.length < Math.min(giveaway.winners, pool.length)) {
    const index = Math.floor(Math.random() * pool.length);
    winners.push(pool.splice(index, 1)[0]);
  }

  await ctx.store.mutate(guild.id, (d) => {
    const live = d.data.giveaways[giveawayId];
    if (live) {
      live.ended = true;
      live.winnerIds = winners;
    }
  });

  const channel = await getChannel(guild, giveaway.channelId);
  const message = await channel?.messages.fetch(giveaway.messageId).catch(() => null);
  await message?.edit({ embeds: [giveawayEmbed(giveaway, true, winners)], components: [joinRow(giveaway, true)] }).catch(() => {});
  if (channel?.isTextBased?.()) {
    await channel.send({
      content: winners.length
        ? `🎉 Congratulations ${winners.map((id) => `<@${id}>`).join(', ')} — you won **${giveaway.prize}**!`
        : `No valid entries for **${giveaway.prize}**, so there is no winner.`,
    }).catch(() => {});
  }
  return winners;
}

export default {
  key: 'giveaways',
  interactions: {
    async 'giveaway:join'(ctx, interaction) {
      const [, , giveawayId] = interaction.customId.split(':');
      const result = await ctx.store.mutate(interaction.guildId, (data) => {
        const giveaway = data.data.giveaways[giveawayId];
        if (!giveaway || giveaway.ended) return { missing: true };
        const index = giveaway.entries.indexOf(interaction.user.id);
        if (index >= 0) giveaway.entries.splice(index, 1);
        else giveaway.entries.push(interaction.user.id);
        return { joined: index < 0, count: giveaway.entries.length };
      });
      if (result.missing) return replyError(interaction, 'This giveaway has ended.');
      return interaction.reply({
        content: result.joined ? `🎉 You are in! **${result.count}** entrant(s).` : '👋 You left the giveaway.',
        flags: MessageFlags.Ephemeral,
      });
    },
  },
  jobs: {
    async giveaway_end(ctx, job, guild) {
      await endGiveaway(ctx, guild, job.payload.giveawayId);
    },
  },
  commands: [
    defineCommand({
      name: 'giveaway',
      description: 'Start and manage giveaways',
      category: 'Engagement',
      feature: 'giveaways',
      permission: 'mod',
      options: (b) => b
        .addSubcommand((s) => s.setName('start').setDescription('Start a giveaway')
          .addStringOption((o) => o.setName('prize').setDescription('What are you giving away?').setRequired(true).setMaxLength(200))
          .addStringOption((o) => o.setName('duration').setDescription('e.g. 2h, 3d, 30m').setRequired(true))
          .addIntegerOption((o) => o.setName('winners').setDescription('Number of winners').setMinValue(1).setMaxValue(50)))
        .addSubcommand((s) => s.setName('end').setDescription('End a giveaway now').addStringOption((o) => o.setName('id').setDescription('Giveaway ID').setRequired(true)))
        .addSubcommand((s) => s.setName('reroll').setDescription('Draw new winners').addStringOption((o) => o.setName('id').setDescription('Giveaway ID').setRequired(true))),
      async run(ctx, interaction) {
        const sub = interaction.options.getSubcommand();
        const data = ctx.store.ensure(interaction.guildId);
        const settings = data.settings.giveaways;

        if (sub === 'end' || sub === 'reroll') {
          const id = interaction.options.getString('id', true);
          const winners = await endGiveaway(ctx, interaction.guild, id, sub === 'reroll');
          if (!winners) return replyError(interaction, 'Giveaway not found or already ended.');
          return interaction.reply({ content: winners.length ? `🎉 New winners: ${winners.map((w) => `<@${w}>`).join(', ')}` : 'No valid entries.', flags: MessageFlags.Ephemeral });
        }

        const prize = interaction.options.getString('prize', true);
        const when = parseWhen(interaction.options.getString('duration', true));
        if (!when || when <= Date.now()) return replyError(interaction, 'Use a duration like `2h`, `30m` or `in 3 days`.');
        const winners = interaction.options.getInteger('winners') || settings.defaultWinners || 1;
        const giveaway = {
          id: newId('gw'),
          prize,
          winners,
          entries: [],
          hostId: interaction.user.id,
          channelId: interaction.channelId,
          messageId: null,
          endsAt: when,
          ended: false,
          createdAt: Date.now(),
        };
        const message = await interaction.reply({
          content: settings.pingRoleId ? `<@&${settings.pingRoleId}>` : undefined,
          embeds: [giveawayEmbed(giveaway)],
          components: [joinRow(giveaway)],
          fetchReply: true,
        });
        giveaway.messageId = message.id;
        await ctx.store.mutate(interaction.guildId, (d) => {
          d.data.giveaways[giveaway.id] = giveaway;
          d.counters.giveaways = (d.counters.giveaways || 0) + 1;
        });
        await ctx.store.addJob(interaction.guildId, {
          type: 'giveaway_end',
          payload: { giveawayId: giveaway.id },
          runAt: when,
        });
        return null;
      },
    }),
  ],
};
