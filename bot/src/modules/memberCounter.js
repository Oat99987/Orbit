import { defineCommand } from '../core/commands.js';
import { baseEmbed } from '../core/embeds.js';
import { getChannel } from '../utils/discord.js';
import { replyError, replySuccess } from '../utils/responses.js';

const VOICE_TYPES = new Set([2, 13]);
const MAX_NAME = 100;

function counterData(data) {
  if (!data.memberCounter || typeof data.memberCounter !== 'object') data.memberCounter = {};
  return data.memberCounter;
}

function counts(guild, settings) {
  const cache = guild.members.cache;
  const total = guild.memberCount || cache.size;
  const bots = cache.filter((member) => member.user.bot).size;
  const humans = settings.includeBots ? total : Math.max(0, total - bots);
  const online = cache.filter((member) => (
    !member.user.bot && member.presence && member.presence.status !== 'offline'
  )).size;
  return { count: humans, online, members: total, bots };
}

function render(template, guild, numbers, settings) {
  const online = settings.showOnline === false || !numbers.online ? numbers.count : numbers.online;
  return String(template || '👥 Members: {count}')
    .replace(/\{count\}/gi, String(numbers.count))
    .replace(/\{online\}/gi, String(online))
    .replace(/\{members\}/gi, String(numbers.members))
    .replace(/\{bots\}/gi, String(numbers.bots))
    .replace(/\{server\}/gi, guild.name)
    .slice(0, MAX_NAME);
}

async function applyCounter(ctx, guild, { dryRun = false } = {}) {
  const record = ctx.store.ensure(guild.id);
  const settings = record.settings.memberCounter || {};
  if (!settings.channelId) return { error: 'Choose a counter channel in the dashboard first.' };
  const channel = await getChannel(guild, settings.channelId);
  if (!channel) return { error: 'That counter channel no longer exists.' };
  if (channel.type !== undefined && !VOICE_TYPES.has(Number(channel.type))) {
    return { error: 'The counter channel must be a voice channel.' };
  }
  const numbers = counts(guild, settings);
  const name = render(settings.template, guild, numbers, settings) || `👥 Members: ${numbers.count}`;
  if (dryRun) return { name, numbers, channel };
  if (channel.name === name) {
    await ctx.store.mutate(guild.id, (data) => { counterData(data.data).lastAt = Date.now(); }).catch(() => {});
    return { name, numbers, channel, unchanged: true };
  }
  const changed = await channel.setName(name, 'Member counter update').then(() => true).catch(() => false);
  if (!changed) return { error: 'I could not rename that channel. Check that Orbit has Manage Channels and that its role is above the channel.' };
  await ctx.store.mutate(guild.id, (data) => {
    counterData(data.data).lastAt = Date.now();
    counterData(data.data).lastName = name;
  }).catch(() => {});
  return { name, numbers, channel };
}

export default {
  key: 'memberCounter',
  crons: [
    {
      name: 'member-counter-sync',
      schedule: '* * * * *',
      async handler(ctx, guild) {
        const record = ctx.store.ensure(guild.id);
        const settings = record.settings.memberCounter || {};
        if (!settings.channelId) return;
        const everyMs = Math.max(5, Number(settings.updateMinutes) || 10) * 60000;
        const lastAt = Number(counterData(record.data).lastAt) || 0;
        if (Date.now() - lastAt < everyMs) return;
        await applyCounter(ctx, guild).catch((error) => {
          ctx.logger.debug(`memberCounter: update failed for ${guild.id}: ${error?.message || error}`);
        });
      },
    },
  ],

  commands: [
    defineCommand({
      name: 'membercounter',
      description: 'Update or preview the member count channel',
      category: 'Automation',
      feature: 'memberCounter',
      permission: 'admin',
      cooldown: 5,
      options: (b) => b
        .addSubcommand((s) => s.setName('update').setDescription('Rename the counter channel now'))
        .addSubcommand((s) => s.setName('preview').setDescription('Show what the counter channel would be called')),
      async run(ctx, interaction) {
        const sub = interaction.options.getSubcommand();
        const result = await applyCounter(ctx, interaction.guild, { dryRun: sub === 'preview' });
        if (result?.error) return replyError(interaction, result.error);
        if (sub === 'preview') {
          return interaction.reply({
            embeds: [baseEmbed('cyan')
              .setTitle('🔢 Member counter preview')
              .addFields(
                { name: 'Current name', value: result.channel.name || '—', inline: true },
                { name: 'New name', value: result.name, inline: true },
                { name: 'Members', value: `${result.numbers.count} (online ${result.numbers.online})`, inline: true },
              )],
          });
        }
        return replySuccess(interaction, `Counter updated to **${result.name}**.`);
      },
    }),
  ],
};
