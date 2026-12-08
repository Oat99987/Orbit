import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } from 'discord.js';
import { newId } from '@orbit/shared';
import { defineCommand } from '../core/commands.js';
import { baseEmbed } from '../core/embeds.js';
import { getChannel } from '../utils/discord.js';
import { hasPermission } from '../core/permissions.js';
import { replyError } from '../utils/responses.js';

function tally(poll, index) {
  return Object.values(poll.votes || {}).filter((choices) => choices.includes(index)).length;
}

function pollEmbed(poll, ended = false) {
  const voters = Object.keys(poll.votes || {}).length;
  const lines = poll.options.map((option, index) => {
    const count = tally(poll, index);
    const percent = voters ? Math.round((count / voters) * 100) : 0;
    return `**${index + 1}.** ${option}\n> ${count} vote${count === 1 ? '' : 's'} · ${percent}%`;
  });
  const embed = baseEmbed(ended ? 'neutral' : 'cyan')
    .setTitle(`${ended ? '📊 Final results · ' : '📊 '}${poll.question}`)
    .setDescription(lines.join('\n\n'))
    .setFooter({ text: `${voters} voter(s) · ${poll.multi ? 'multi-choice' : 'single-choice'} · ${poll.id}` });
  if (poll.endsAt && !ended) embed.addFields({ name: 'Ends', value: `<t:${Math.floor(poll.endsAt / 1000)}:R>`, inline: true });
  if (ended) embed.addFields({ name: 'Status', value: 'Closed', inline: true });
  return embed;
}

function voteRows(poll, disabled = false) {
  const rows = [];
  let row = new ActionRowBuilder();
  poll.options.forEach((option, index) => {
    if (index >= 25) return;
    row.addComponents(new ButtonBuilder()
      .setCustomId(`poll:vote:${poll.id}:${index}`)
      .setLabel(option.slice(0, 80))
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(disabled));
    if ((index + 1) % 5 === 0) {
      rows.push(row);
      row = new ActionRowBuilder();
    }
  });
  if (row.components.length) rows.push(row);
  return rows;
}

async function finishPoll(ctx, guild, pollId) {
  const data = ctx.store.ensure(guild.id);
  const poll = data.data.polls[pollId];
  if (!poll || poll.ended) return null;
  await ctx.store.mutate(guild.id, (d) => {
    if (d.data.polls[pollId]) d.data.polls[pollId].ended = true;
  });
  const channel = await getChannel(guild, poll.channelId);
  const message = await channel?.messages.fetch(poll.messageId).catch(() => null);
  await message?.edit({ embeds: [pollEmbed(poll, true)], components: voteRows(poll, true) }).catch(() => {});
  return poll;
}

export default {
  key: 'polls',
  interactions: {
    async 'poll:vote'(ctx, interaction) {
      const [, , pollId, indexRaw] = interaction.customId.split(':');
      const index = Number(indexRaw);
      const result = await ctx.store.mutate(interaction.guildId, (data) => {
        const poll = data.data.polls[pollId];
        if (!poll || poll.ended) return { missing: true };
        const choices = poll.votes[interaction.user.id] || [];
        if (poll.multi) {
          poll.votes[interaction.user.id] = choices.includes(index)
            ? choices.filter((i) => i !== index)
            : [...choices, index];
        } else {
          poll.votes[interaction.user.id] = choices.includes(index) ? [] : [index];
        }
        return { poll: structuredClone(poll), myVotes: poll.votes[interaction.user.id] };
      });
      if (result.missing) return replyError(interaction, 'This poll has ended or no longer exists.');
      const channel = await getChannel(interaction.guild, result.poll.channelId);
      const message = await channel?.messages.fetch(result.poll.messageId).catch(() => null);
      await message?.edit({ embeds: [pollEmbed(result.poll)], components: voteRows(result.poll) }).catch(() => {});
      return interaction.reply({
        content: `🗳️ Your vote: ${result.myVotes.length ? result.myVotes.map((i) => `**${result.poll.options[i]}**`).join(', ') : 'none'}`,
        flags: MessageFlags.Ephemeral,
      });
    },
  },
  jobs: {
    async poll_end(ctx, job, guild) {
      await finishPoll(ctx, guild, job.payload.pollId);
    },
  },
  commands: [
    defineCommand({
      name: 'poll',
      description: 'Create, end or inspect polls',
      category: 'Engagement',
      feature: 'polls',
      cooldown: 10,
      options: (b) => b
        .addSubcommand((s) => s.setName('create').setDescription('Start a poll')
          .addStringOption((o) => o.setName('question').setDescription('The question').setRequired(true).setMaxLength(250))
          .addStringOption((o) => o.setName('options').setDescription('Separate options with | or , (2-10)').setRequired(true).setMaxLength(900))
          .addBooleanOption((o) => o.setName('multi').setDescription('Allow multiple choices'))
          .addIntegerOption((o) => o.setName('duration').setDescription('Minutes (0 = no limit)').setMinValue(0).setMaxValue(10080)))
        .addSubcommand((s) => s.setName('end').setDescription('End a poll early')
          .addStringOption((o) => o.setName('id').setDescription('Poll ID').setRequired(true)))
        .addSubcommand((s) => s.setName('results').setDescription('Show the current results')
          .addStringOption((o) => o.setName('id').setDescription('Poll ID').setRequired(true))),
      async run(ctx, interaction) {
        const sub = interaction.options.getSubcommand();
        const data = ctx.store.ensure(interaction.guildId);
        const settings = data.settings.polls;

        if (sub === 'end') {
          if (!hasPermission(ctx, interaction, 'mod')) return replyError(interaction, 'You need Moderator permission to end polls.');
          const poll = await finishPoll(ctx, interaction.guild, interaction.options.getString('id', true));
          if (!poll) return replyError(interaction, 'Poll not found or already ended.');
          return interaction.reply({ content: `📊 Poll **${poll.question}** ended.`, embeds: [pollEmbed({ ...poll, ended: true }, true)] });
        }

        if (sub === 'results') {
          const poll = data.data.polls[interaction.options.getString('id', true)];
          if (!poll) return replyError(interaction, 'Poll not found.');
          return interaction.reply({ embeds: [pollEmbed(poll, poll.ended)], flags: MessageFlags.Ephemeral });
        }

        const question = interaction.options.getString('question', true);
        const raw = interaction.options.getString('options', true);
        const options = raw.split(raw.includes('|') ? '|' : ',').map((o) => o.trim()).filter(Boolean).slice(0, 10);
        if (options.length < 2) return replyError(interaction, 'Provide at least two options separated by `|` or `,`.');
        const multi = interaction.options.getBoolean('multi') ?? settings.allowMulti;
        const duration = interaction.options.getInteger('duration') ?? settings.defaultDurationMinutes ?? 0;
        const endsAt = duration > 0 ? Date.now() + duration * 60000 : null;

        const poll = {
          id: newId('poll'),
          question,
          options,
          votes: {},
          multi,
          channelId: interaction.channelId,
          messageId: null,
          endsAt,
          ended: false,
          authorId: interaction.user.id,
          createdAt: Date.now(),
        };
        const message = await interaction.reply({ embeds: [pollEmbed(poll)], components: voteRows(poll), fetchReply: true });
        poll.messageId = message.id;
        await ctx.store.mutate(interaction.guildId, (d) => {
          d.data.polls[poll.id] = poll;
          d.counters.polls = (d.counters.polls || 0) + 1;
        });
        if (endsAt) {
          await ctx.store.addJob(interaction.guildId, {
            type: 'poll_end',
            payload: { pollId: poll.id, userId: interaction.user.id },
            runAt: endsAt,
          });
        }
        return null;
      },
    }),
  ],
};
