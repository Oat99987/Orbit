import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } from 'discord.js';
import { newId } from '@orbit/shared';
import { defineCommand } from '../core/commands.js';
import { baseEmbed } from '../core/embeds.js';
import { getChannel } from '../utils/discord.js';
import { replyError } from '../utils/responses.js';

function suggestionEmbed(suggestion) {
  const statusEmoji = suggestion.status === 'approved' ? '✅' : suggestion.status === 'denied' ? '❌' : '💡';
  const embed = baseEmbed(suggestion.status === 'denied' ? 'error' : suggestion.status === 'approved' ? 'success' : 'cyan')
    .setTitle(`${statusEmoji} Suggestion ${suggestion.id}`)
    .setDescription(String(suggestion.content).slice(0, 3800))
    .addFields(
      { name: '👍 Upvotes', value: String(suggestion.up.length), inline: true },
      { name: '👎 Downvotes', value: String(suggestion.down.length), inline: true },
      { name: 'Status', value: suggestion.status, inline: true },
    )
    .setFooter({ text: `Submitted by ${suggestion.userId}` })
    .setTimestamp(suggestion.createdAt);
  if (suggestion.reviewNote) embed.addFields({ name: 'Staff note', value: String(suggestion.reviewNote).slice(0, 1024) });
  return embed;
}

function voteRow(suggestion, disabled = false) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`suggest:vote:${suggestion.id}:up`).setLabel('Upvote').setEmoji('👍').setStyle(ButtonStyle.Success).setDisabled(disabled),
    new ButtonBuilder().setCustomId(`suggest:vote:${suggestion.id}:down`).setLabel('Downvote').setEmoji('👎').setStyle(ButtonStyle.Danger).setDisabled(disabled),
  );
}

export default {
  key: 'suggestions',
  interactions: {
    async 'suggest:vote'(ctx, interaction) {
      const [, , suggestionId, direction] = interaction.customId.split(':');
      const result = await ctx.store.mutate(interaction.guildId, (data) => {
        const suggestion = data.data.suggestions[suggestionId];
        if (!suggestion || suggestion.status !== 'open') return { missing: true };
        const up = new Set(suggestion.up);
        const down = new Set(suggestion.down);
        up.delete(interaction.user.id);
        down.delete(interaction.user.id);
        if (direction === 'up') up.add(interaction.user.id);
        else down.add(interaction.user.id);
        suggestion.up = [...up];
        suggestion.down = [...down];
        return { suggestion: structuredClone(suggestion) };
      });
      if (result.missing) return replyError(interaction, 'This suggestion is closed.');
      const channel = await getChannel(interaction.guild, result.suggestion.channelId);
      const message = await channel?.messages.fetch(result.suggestion.messageId).catch(() => null);
      await message?.edit({ embeds: [suggestionEmbed(result.suggestion)], components: [voteRow(result.suggestion)] }).catch(() => {});
      return interaction.reply({ content: `Vote recorded: 👍 ${result.suggestion.up.length} · 👎 ${result.suggestion.down.length}`, flags: MessageFlags.Ephemeral });
    },
  },
  commands: [
    defineCommand({
      name: 'suggest',
      description: 'Submit a suggestion to the suggestions channel',
      category: 'Engagement',
      feature: 'suggestions',
      cooldown: 30,
      options: (b) => b.addStringOption((o) => o.setName('idea').setDescription('Your suggestion').setRequired(true).setMaxLength(1500)),
      async run(ctx, interaction) {
        const settings = ctx.store.ensure(interaction.guildId).settings.suggestions;
        const channel = await getChannel(interaction.guild, settings.channelId);
        if (!channel?.isTextBased?.()) return replyError(interaction, 'The suggestions channel is not configured. Ask a server manager to set it in the dashboard.');
        const suggestion = {
          id: newId('sug'),
          userId: interaction.user.id,
          content: interaction.options.getString('idea', true),
          status: 'open',
          up: [],
          down: [],
          channelId: channel.id,
          messageId: null,
          createdAt: Date.now(),
        };
        const message = await channel.send({ embeds: [suggestionEmbed(suggestion)], components: [voteRow(suggestion)] });
        suggestion.messageId = message.id;
        await ctx.store.mutate(interaction.guildId, (d) => {
          d.data.suggestions[suggestion.id] = suggestion;
          d.counters.suggestions = (d.counters.suggestions || 0) + 1;
        });
        return interaction.reply({ content: `💡 Suggestion posted in ${channel} (\`${suggestion.id}\`).`, flags: MessageFlags.Ephemeral });
      },
    }),
    defineCommand({
      name: 'suggestion',
      description: 'Approve or deny a suggestion (staff)',
      category: 'Engagement',
      feature: 'suggestions',
      permission: 'staff',
      options: (b) => b
        .addSubcommand((s) => s.setName('approve').setDescription('Approve a suggestion')
          .addStringOption((o) => o.setName('id').setDescription('Suggestion ID').setRequired(true))
          .addStringOption((o) => o.setName('note').setDescription('Staff note').setMaxLength(500)))
        .addSubcommand((s) => s.setName('deny').setDescription('Deny a suggestion')
          .addStringOption((o) => o.setName('id').setDescription('Suggestion ID').setRequired(true))
          .addStringOption((o) => o.setName('note').setDescription('Staff note').setMaxLength(500)))
        .addSubcommand((s) => s.setName('list').setDescription('List open suggestions')),
      async run(ctx, interaction) {
        const sub = interaction.options.getSubcommand();
        const data = ctx.store.ensure(interaction.guildId);
        const settings = data.settings.suggestions;

        if (sub === 'list') {
          const open = Object.values(data.data.suggestions).filter((s) => s.status === 'open');
          return interaction.reply({ content: open.length ? open.map((s) => `\`${s.id}\` 👍 ${s.up.length} 👎 ${s.down.length} — ${String(s.content).slice(0, 80)}`).join('\n') : 'No open suggestions.', flags: MessageFlags.Ephemeral });
        }

        const id = interaction.options.getString('id', true);
        const status = sub === 'approve' ? 'approved' : 'denied';
        const note = interaction.options.getString('note') || '';
        const suggestion = data.data.suggestions[id];
        if (!suggestion) return replyError(interaction, 'Suggestion not found.');

        await ctx.store.mutate(interaction.guildId, (d) => {
          const live = d.data.suggestions[id];
          if (live) {
            live.status = status;
            live.reviewNote = note;
            live.decidedBy = interaction.user.id;
            live.decidedAt = Date.now();
          }
        });
        const updated = { ...suggestion, status, reviewNote: note };
        const channel = await getChannel(interaction.guild, suggestion.channelId);
        const message = await channel?.messages.fetch(suggestion.messageId).catch(() => null);
        await message?.edit({ embeds: [suggestionEmbed(updated)], components: [voteRow(updated, true)] }).catch(() => {});

        if (status === 'approved' && settings.approvedChannelId) {
          const approvedChannel = await getChannel(interaction.guild, settings.approvedChannelId);
          await approvedChannel?.send({ embeds: [suggestionEmbed(updated)] }).catch(() => {});
        }
        return interaction.reply({ content: `${status === 'approved' ? '✅ Approved' : '❌ Denied'} suggestion \`${id}\`.`, flags: MessageFlags.Ephemeral });
      },
    }),
  ],
};
