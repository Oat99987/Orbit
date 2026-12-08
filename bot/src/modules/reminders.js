import { MessageFlags } from 'discord.js';
import { newId, parseWhen, discordRelative, formatDuration } from '@orbit/shared';
import { defineCommand } from '../core/commands.js';
import { baseEmbed } from '../core/embeds.js';
import { getChannel } from '../utils/discord.js';
import { replyError, replySuccess } from '../utils/responses.js';

function userReminders(ctx, guildId, userId) {
  return (ctx.store.ensure(guildId).data.reminders || []).filter((r) => r.userId === userId);
}

export default {
  key: 'reminders',
  jobs: {
    async reminder_deliver(ctx, job, guild) {
      const reminderId = job.payload?.reminderId;
      const data = ctx.store.ensure(guild.id);
      const reminder = (data.data.reminders || []).find((r) => r.id === reminderId);
      if (!reminder || reminder.status !== 'pending') return;

      const settings = data.settings.reminders;
      const embed = baseEmbed('cyan')
        .setTitle('⏰ Reminder')
        .setDescription(String(reminder.message).slice(0, 4000))
        .setFooter({ text: `Set ${discordRelative(reminder.createdAt)}` });

      let delivered = false;
      if (reminder.dm || settings.dmByDefault) {
        const user = await ctx.client.users.fetch(reminder.userId).catch(() => null);
        if (user) {
          delivered = Boolean(await user.send({ embeds: [embed] }).catch(() => null));
        }
      }
      if (!delivered) {
        const channel = await getChannel(guild, reminder.channelId);
        if (channel?.isTextBased?.()) {
          delivered = Boolean(await channel.send({
            content: `<@${reminder.userId}>`,
            embeds: [embed],
            allowedMentions: { users: [reminder.userId] },
          }).catch(() => null));
        }
      }

      await ctx.store.mutate(guild.id, (d) => {
        const live = (d.data.reminders || []).find((r) => r.id === reminderId);
        if (live) {
          live.status = delivered ? 'sent' : 'failed';
          live.sentAt = Date.now();
        }
      });
      if (!delivered && guild.ownerId) {
        ctx.logger.debug(`Reminder ${reminderId} could not be delivered for guild ${guild.id}`);
      }
    },
  },
  commands: [
    defineCommand({
      name: 'remind',
      description: 'Set personal or channel reminders',
      category: 'Automation & Tools',
      feature: 'reminders',
      permission: 'user',
      cooldown: 3,
      options: (b) => b
        .addSubcommand((s) => s.setName('set').setDescription('Set a reminder')
          .addStringOption((o) => o.setName('when').setDescription('e.g. "in 2 hours", "tomorrow at 9am", "2d4h"').setRequired(true).setMaxLength(120))
          .addStringOption((o) => o.setName('message').setDescription('What to remind you about').setRequired(true).setMaxLength(1000))
          .addBooleanOption((o) => o.setName('private').setDescription('Send this reminder by DM instead of in the channel')))
        .addSubcommand((s) => s.setName('list').setDescription('List your pending reminders'))
        .addSubcommand((s) => s.setName('cancel').setDescription('Cancel a pending reminder')
          .addStringOption((o) => o.setName('id').setDescription('Reminder ID').setRequired(true).setAutocomplete(true)))
        .addSubcommand((s) => s.setName('clear').setDescription('Cancel all of your pending reminders')),
      async autocomplete(ctx, interaction) {
        const query = interaction.options.getFocused().toLowerCase();
        return userReminders(ctx, interaction.guildId, interaction.user.id)
          .filter((r) => r.status === 'pending' && (r.id.includes(query) || r.message.toLowerCase().includes(query)))
          .slice(0, 25)
          .map((r) => ({ name: `${r.id.slice(0, 10)} · ${r.message.slice(0, 60)}`, value: r.id }));
      },
      async run(ctx, interaction) {
        const sub = interaction.options.getSubcommand();
        const data = ctx.store.ensure(interaction.guildId);
        const settings = data.settings.reminders;

        if (sub === 'list') {
          const pending = userReminders(ctx, interaction.guildId, interaction.user.id).filter((r) => r.status === 'pending');
          if (!pending.length) return interaction.reply({ content: 'You have no pending reminders.', flags: MessageFlags.Ephemeral });
          return interaction.reply({
            embeds: [baseEmbed('cyan').setTitle('Your reminders').setDescription(pending
              .sort((a, b) => a.runAt - b.runAt)
              .map((r) => `**${r.id.slice(0, 12)}** · ${discordRelative(r.runAt)}\n> ${String(r.message).slice(0, 150)}${r.dm ? ' *(DM)*' : ''}`)
              .join('\n\n'))],
            flags: MessageFlags.Ephemeral,
          });
        }

        if (sub === 'clear') {
          const pending = userReminders(ctx, interaction.guildId, interaction.user.id).filter((r) => r.status === 'pending');
          for (const reminder of pending) {
            if (reminder.jobId) await ctx.store.removeJob(interaction.guildId, reminder.jobId).catch(() => {});
          }
          await ctx.store.mutate(interaction.guildId, (d) => {
            for (const r of d.data.reminders) {
              if (r.userId === interaction.user.id && r.status === 'pending') r.status = 'cancelled';
            }
          });
          return replySuccess(interaction, `Cancelled ${pending.length} reminder(s).`);
        }

        if (sub === 'cancel') {
          const id = interaction.options.getString('id', true);
          const reminder = userReminders(ctx, interaction.guildId, interaction.user.id)
            .find((r) => r.id === id || r.id.startsWith(id));
          if (!reminder) return replyError(interaction, 'No reminder found with that ID.');
          if (reminder.status !== 'pending') return replyError(interaction, 'That reminder is not pending.');
          if (reminder.jobId) await ctx.store.removeJob(interaction.guildId, reminder.jobId).catch(() => {});
          await ctx.store.mutate(interaction.guildId, (d) => {
            const live = d.data.reminders.find((r) => r.id === reminder.id);
            if (live) live.status = 'cancelled';
          });
          return replySuccess(interaction, 'Reminder cancelled.');
        }

        const pending = userReminders(ctx, interaction.guildId, interaction.user.id).filter((r) => r.status === 'pending');
        if (pending.length >= (settings.maxPerUser || 25)) {
          return replyError(interaction, `You already have ${pending.length} pending reminders (max ${settings.maxPerUser || 25}).`);
        }

        const runAt = parseWhen(interaction.options.getString('when', true));
        if (!runAt || runAt <= Date.now()) {
          return replyError(interaction, 'I could not understand that time. Try `in 2 hours`, `tomorrow at 9am` or `2d4h`.');
        }
        if (runAt - Date.now() > 366 * 86400000) return replyError(interaction, 'Reminders can be at most one year away.');

        const reminder = {
          id: newId('rem'),
          userId: interaction.user.id,
          channelId: interaction.channelId,
          guildId: interaction.guildId,
          message: interaction.options.getString('message', true),
          runAt,
          dm: interaction.options.getBoolean('private') ?? settings.dmByDefault,
          status: 'pending',
          createdAt: Date.now(),
          sentAt: null,
          jobId: null,
        };
        const job = await ctx.store.addJob(interaction.guildId, {
          type: 'reminder_deliver',
          payload: { reminderId: reminder.id, userId: interaction.user.id },
          runAt,
        });
        reminder.jobId = job.id;
        await ctx.store.mutate(interaction.guildId, (d) => {
          d.data.reminders.push(reminder);
          d.counters.reminders = (d.counters.reminders || 0) + 1;
          d.data.reminders = d.data.reminders.slice(-500);
        });
        return replySuccess(interaction, `Reminder set for ${discordRelative(runAt)} (${formatDuration(runAt - Date.now())} from now).`);
      },
    }),
  ],
};
