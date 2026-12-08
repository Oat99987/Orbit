import { dayKey, hourKey, ensureUser, formatDuration } from '@orbit/shared';
import { defineCommand } from '../core/commands.js';
import { baseEmbed } from '../core/embeds.js';
import { addFields } from '../core/embeds.js';

function dailyBucket(stats, day) {
  if (!stats.daily[day]) stats.daily[day] = { messages: 0, joins: 0, leaves: 0, voiceMinutes: 0, activeUsers: 0 };
  return stats.daily[day];
}

export default {
  key: 'stats',
  init(ctx) {
    ctx.statsPruneDay = ctx.statsPruneDay || null;
  },
  events: {
    async messageCreate(ctx, message) {
      if (!message.inGuild() || message.author.bot || message.system) return;
      const settings = ctx.store.ensure(message.guildId).settings.stats;
      if (!settings.trackMessages) return;
      const day = dayKey();
      const hour = hourKey();
      await ctx.store.mutate(message.guildId, (data) => {
        const stats = data.data.stats;
        stats.totals.messages += 1;
        dailyBucket(stats, day).messages += 1;
        stats.hours[hour] = (stats.hours[hour] || 0) + 1;
        stats.channels[message.channelId] = (stats.channels[message.channelId] || 0) + 1;
        const prev = stats.users[message.author.id] || { messages: 0, lastDay: null };
        if (prev.lastDay !== day) dailyBucket(stats, day).activeUsers += 1;
        stats.users[message.author.id] = { messages: (prev.messages || 0) + 1, lastDay: day };
      }).catch(() => {});
    },
    async guildMemberAdd(ctx, member) {
      const settings = ctx.store.ensure(member.guild.id).settings.stats;
      if (!settings.trackMembers) return;
      const day = dayKey();
      await ctx.store.mutate(member.guild.id, (data) => {
        data.data.stats.totals.joins += 1;
        dailyBucket(data.data.stats, day).joins += 1;
      }).catch(() => {});
    },
    async guildMemberRemove(ctx, member) {
      const settings = ctx.store.ensure(member.guild.id).settings.stats;
      if (!settings.trackMembers) return;
      const day = dayKey();
      await ctx.store.mutate(member.guild.id, (data) => {
        data.data.stats.totals.leaves += 1;
        dailyBucket(data.data.stats, day).leaves += 1;
      }).catch(() => {});
    },
  },
  crons: [
    {
      name: 'stats-voice-rollup',
      schedule: '* * * * *',
      async handler(ctx, guild) {
        const data = ctx.store.ensure(guild.id);
        const settings = data.settings.stats;
        if (!settings.trackVoice) return;
        const active = [...guild.voiceStates.cache.values()].filter((s) => {
          if (!s.channelId || !s.member || s.member.user.bot) return false;
          if (s.selfDeaf || s.deaf) return false;
          return (s.channel?.members?.filter((m) => !m.user.bot).size || 0) >= 1;
        });
        if (!active.length) return;
        const day = dayKey();
        await ctx.store.mutate(guild.id, (d) => {
          const stats = d.data.stats;
          stats.totals.voiceMinutes += active.length;
          dailyBucket(stats, day).voiceMinutes += active.length;
          for (const state of active) {
            const user = ensureUser(d, state.id);
            user.voiceMinutes = (user.voiceMinutes || 0) + 1;
          }
        }).catch(() => {});
      },
    },
    {
      name: 'stats-retention',
      schedule: '10 0 * * *',
      async handler(ctx, guild) {
        const data = ctx.store.ensure(guild.id);
        const settings = data.settings.stats;
        const retention = Math.max(7, settings.retentionDays || 90);
        const cutoff = dayKey(Date.now() - retention * 86400000);
        if (data.data.stats.daily && Object.keys(data.data.stats.daily).some((d) => d < cutoff)) {
          await ctx.store.mutate(guild.id, (d) => {
            d.data.stats.daily = Object.fromEntries(
              Object.entries(d.data.stats.daily).filter(([day]) => day >= cutoff),
            );
          });
          ctx.logger.debug(`Pruned stats older than ${cutoff} for guild ${guild.id}`);
        }
      },
    },
  ],
  commands: [
    defineCommand({
      name: 'stats',
      description: 'Show server statistics',
      category: 'Insights',
      feature: 'stats',
      permission: 'user',
      cooldown: 5,
      options: (b) => b.addStringOption((o) => o.setName('scope').setDescription('Which stats to show')
        .addChoices({ name: 'Overview', value: 'overview' }, { name: 'Channels', value: 'channels' }, { name: 'Members', value: 'members' })),
      async run(ctx, interaction) {
        const data = ctx.store.ensure(interaction.guildId);
        const stats = data.data.stats;
        const today = dayKey();
        const todayBucket = stats.daily[today] || { messages: 0, joins: 0, leaves: 0, voiceMinutes: 0, activeUsers: 0 };
        const scope = interaction.options.getString('scope') || 'overview';

        if (scope === 'channels') {
          const top = Object.entries(stats.channels || {}).sort((a, b) => b[1] - a[1]).slice(0, 10);
          return interaction.reply({
            embeds: [baseEmbed('cyan').setTitle('Most active channels').setDescription(top.length
              ? top.map(([id, count], i) => `**${i + 1}.** <#${id}> — **${count}** message(s)`).join('\n')
              : 'No messages tracked yet.')],
          });
        }

        if (scope === 'members') {
          const joined = (stats.daily[today] || {}).joins || 0;
          const left = (stats.daily[today] || {}).leaves || 0;
          return interaction.reply({
            embeds: [baseEmbed('cyan').setTitle('Member statistics').addFields(
              { name: 'Members now', value: String(interaction.guild.memberCount), inline: true },
              { name: 'Joined today', value: String(joined), inline: true },
              { name: 'Left today', value: String(left), inline: true },
              { name: 'Total joins', value: String(stats.totals.joins), inline: true },
              { name: 'Total leaves', value: String(stats.totals.leaves), inline: true },
            )],
          });
        }

        const embed = baseEmbed('cyan').setTitle(`📊 ${interaction.guild.name} statistics`);
        addFields(embed, [
          { name: 'Members', value: String(interaction.guild.memberCount), inline: true },
          { name: 'Messages tracked', value: stats.totals.messages.toLocaleString(), inline: true },
          { name: 'Active today', value: String(todayBucket.activeUsers), inline: true },
          { name: 'Messages today', value: String(todayBucket.messages), inline: true },
          { name: 'Joins today', value: String(todayBucket.joins), inline: true },
          { name: 'Voice today', value: `${todayBucket.voiceMinutes} min`, inline: true },
          { name: 'Total voice', value: formatDuration(stats.totals.voiceMinutes * 60000), inline: true },
          { name: 'Commands used', value: stats.totals.commands.toLocaleString(), inline: true },
        ]);
        embed.setFooter({ text: `Stats tracked since ${new Date(data.createdAt).toISOString().slice(0, 10)}` });
        return interaction.reply({ embeds: [embed] });
      },
    }),
  ],
};
