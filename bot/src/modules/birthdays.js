import { MessageFlags } from 'discord.js';
import { applyPlaceholders, ensureUser } from '@orbit/shared';
import { defineCommand } from '../core/commands.js';
import { baseEmbed } from '../core/embeds.js';
import { getChannel } from '../utils/discord.js';
import { replyError, replySuccess } from '../utils/responses.js';

function localParts(timezone) {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone || 'UTC',
    year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', hour12: false,
  });
  const parts = Object.fromEntries(formatter.formatToParts(new Date()).filter((p) => p.type !== 'literal').map((p) => [p.type, p.value]));
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour) % 24,
  };
}

function daysUntil(month, day) {
  const now = new Date();
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  let next = Date.UTC(now.getUTCFullYear(), month - 1, day);
  if (next < today) next = Date.UTC(now.getUTCFullYear() + 1, month - 1, day);
  return Math.round((next - today) / 86400000);
}

function validDate(month, day) {
  return month >= 1 && month <= 12 && day >= 1 && day <= new Date(Date.UTC(2024, month, 0)).getUTCDate();
}

export default {
  key: 'birthdays',
  crons: [
    {
      name: 'birthdays-announce',
      schedule: '5 * * * *',
      async handler(ctx, guild) {
        const data = ctx.store.ensure(guild.id);
        const settings = data.settings.birthdays;
        const now = localParts(settings.timezone);
        if (now.hour !== 9) return;
        const todayKey = `${now.year}-${now.month}-${now.day}`;
        if (data.data.birthdays.lastRunDay === todayKey) return;

        const birthdayUsers = Object.values(data.data.users).filter((u) => u.birthday?.month === now.month && u.birthday?.day === now.day);
        const ids = birthdayUsers.map((u) => u.id);

        if (settings.roleId) {
          const role = guild.roles.cache.get(settings.roleId);
          if (role) {
            const previous = data.data.birthdays.roleMembers || [];
            for (const userId of previous) {
              if (ids.includes(userId)) continue;
              const member = await guild.members.fetch(userId).catch(() => null);
              await member?.roles.remove(role, 'Birthday over').catch(() => {});
            }
            for (const userId of ids) {
              const member = await guild.members.fetch(userId).catch(() => null);
              await member?.roles.add(role, 'Birthday!').catch(() => {});
            }
          }
        }

        const channel = await getChannel(guild, settings.announceChannelId);
        if (channel?.isTextBased?.()) {
          for (const user of birthdayUsers) {
            const member = await guild.members.fetch(user.id).catch(() => null);
            const content = applyPlaceholders(settings.message || '🎂 Happy birthday {user}!', {
              user: member?.user || { id: user.id, username: 'member' },
              member,
              guild,
            });
            await channel.send({ content }).catch(() => {});
          }
        }

        await ctx.store.mutate(guild.id, (d) => {
          d.data.birthdays.lastRunDay = todayKey;
          d.data.birthdays.roleMembers = ids;
        });
      },
    },
  ],
  commands: [
    defineCommand({
      name: 'birthday',
      description: 'Save or remove your birthday',
      category: 'Engagement',
      feature: 'birthdays',
      cooldown: 3,
      options: (b) => b
        .addSubcommand((s) => s.setName('set').setDescription('Save your birthday')
          .addIntegerOption((o) => o.setName('month').setDescription('Month (1-12)').setRequired(true).setMinValue(1).setMaxValue(12))
          .addIntegerOption((o) => o.setName('day').setDescription('Day (1-31)').setRequired(true).setMinValue(1).setMaxValue(31)))
        .addSubcommand((s) => s.setName('remove').setDescription('Remove your birthday'))
        .addSubcommand((s) => s.setName('next').setDescription('Upcoming birthdays'))
        .addSubcommand((s) => s.setName('show').setDescription('Show your saved birthday')),
      async run(ctx, interaction) {
        const sub = interaction.options.getSubcommand();
        const data = ctx.store.ensure(interaction.guildId);

        if (sub === 'set') {
          const month = interaction.options.getInteger('month', true);
          const day = interaction.options.getInteger('day', true);
          if (!validDate(month, day)) return replyError(interaction, 'That is not a valid month/day combination.');
          await ctx.store.mutate(interaction.guildId, (d) => {
            ensureUser(d, interaction.user.id).birthday = { month, day };
          });
          return replySuccess(interaction, `Birthday saved: **${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}** 🎂`);
        }

        if (sub === 'remove') {
          await ctx.store.mutate(interaction.guildId, (d) => {
            ensureUser(d, interaction.user.id).birthday = null;
          });
          return replySuccess(interaction, 'Your birthday has been removed.');
        }

        if (sub === 'show') {
          const user = ensureUser(data, interaction.user.id);
          return interaction.reply({
            content: user.birthday ? `🎂 Your birthday is **${String(user.birthday.day).padStart(2, '0')}/${String(user.birthday.month).padStart(2, '0')}**.` : 'You have not saved a birthday yet.',
            flags: MessageFlags.Ephemeral,
          });
        }

        const upcoming = Object.values(data.data.users)
          .filter((u) => u.birthday)
          .map((u) => ({ id: u.id, ...u.birthday, days: daysUntil(u.birthday.month, u.birthday.day) }))
          .sort((a, b) => a.days - b.days)
          .slice(0, 10);
        if (!upcoming.length) return interaction.reply({ content: 'No birthdays saved yet.', flags: MessageFlags.Ephemeral });
        return interaction.reply({
          embeds: [baseEmbed('cyan').setTitle('🎂 Upcoming birthdays').setDescription(upcoming.map((b) => `**${String(b.day).padStart(2, '0')}/${String(b.month).padStart(2, '0')}** — <@${b.id}> ${b.days === 0 ? '**(today!)**' : `in ${b.days} day(s)`}`).join('\n'))],
        });
      },
    }),
  ],
};
