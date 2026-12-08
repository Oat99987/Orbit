import { MessageFlags } from 'discord.js';
import { defineCommand } from '../core/commands.js';
import { baseEmbed } from '../core/embeds.js';
import { getChannel } from '../utils/discord.js';
import { replyError, replySuccess } from '../utils/responses.js';

async function postSticky(ctx, guildId, guild, channelId) {
  const data = ctx.store.ensure(guildId);
  const entry = data.data.sticky[channelId];
  if (!entry) return null;
  const channel = await getChannel(guild, channelId);
  if (!channel?.isTextBased?.()) return null;

  if (entry.messageId) {
    const previous = await channel.messages.fetch(entry.messageId).catch(() => null);
    await previous?.delete().catch(() => {});
  }

  const payload = entry.embed
    ? { embeds: [baseEmbed('cyan').setTitle(entry.title || 'Sticky message').setDescription(entry.content)] }
    : { content: entry.content };
  const sent = await channel.send(payload).catch(() => null);
  if (!sent) return null;

  await ctx.store.mutate(guildId, (d) => {
    const live = d.data.sticky[channelId];
    if (live) {
      live.messageId = sent.id;
      live.lastPostedAt = Date.now();
    }
  });
  return sent;
}

export default {
  key: 'sticky',
  init(ctx) {
    ctx.stickyTimers = ctx.stickyTimers || new Map();
  },
  events: {
    async messageCreate(ctx, message) {
      if (!message.inGuild() || message.author.bot || message.system) return;
      const data = ctx.store.ensure(message.guildId);
      if (!data.data.sticky[message.channelId]) return;
      const settings = data.settings.sticky;
      const cooldown = (settings.cooldownSeconds || 5) * 1000;
      const entry = data.data.sticky[message.channelId];
      const elapsed = Date.now() - (entry.lastPostedAt || 0);
      const key = `${message.guildId}:${message.channelId}`;

      if (elapsed >= cooldown) {
        await postSticky(ctx, message.guildId, message.guild, message.channelId);
        return;
      }
      if (ctx.stickyTimers.has(key)) return;
      const timer = setTimeout(async () => {
        ctx.stickyTimers.delete(key);
        const guild = ctx.client.guilds.cache.get(message.guildId);
        if (guild) await postSticky(ctx, message.guildId, guild, message.channelId).catch(() => {});
      }, cooldown - elapsed);
      timer.unref?.();
      ctx.stickyTimers.set(key, timer);
      ctx.timers.push(timer);
    },
  },
  commands: [
    defineCommand({
      name: 'sticky',
      description: 'Keep a message at the bottom of a channel',
      category: 'Automation & Tools',
      feature: 'sticky',
      permission: 'staff',
      options: (b) => b
        .addSubcommand((s) => s.setName('set').setDescription('Set or replace the sticky message')
          .addChannelOption((o) => o.setName('channel').setDescription('Channel for the sticky').setRequired(true))
          .addStringOption((o) => o.setName('message').setDescription('Sticky text').setRequired(true).setMaxLength(2000))
          .addBooleanOption((o) => o.setName('embed').setDescription('Send as an embed'))
          .addStringOption((o) => o.setName('title').setDescription('Embed title')))
        .addSubcommand((s) => s.setName('remove').setDescription('Remove a sticky message')
          .addChannelOption((o) => o.setName('channel').setDescription('Channel to clear').setRequired(true)))
        .addSubcommand((s) => s.setName('list').setDescription('List sticky messages')),
      async run(ctx, interaction) {
        const sub = interaction.options.getSubcommand();
        const data = ctx.store.ensure(interaction.guildId);

        if (sub === 'list') {
          const entries = Object.values(data.data.sticky || {});
          return interaction.reply({
            embeds: [baseEmbed('cyan').setTitle('Sticky messages').setDescription(entries.length
              ? entries.map((e) => `<#${e.channelId}> · ${String(e.content).slice(0, 80)}`).join('\n')
              : 'No sticky messages configured.')],
            flags: MessageFlags.Ephemeral,
          });
        }

        const channel = interaction.options.getChannel('channel', true);
        if (sub === 'remove') {
          const entry = data.data.sticky[channel.id];
          if (!entry) return replyError(interaction, 'That channel has no sticky message.');
          const target = await getChannel(interaction.guild, channel.id);
          const message = entry.messageId ? await target?.messages.fetch(entry.messageId).catch(() => null) : null;
          await message?.delete().catch(() => {});
          await ctx.store.mutate(interaction.guildId, (d) => {
            delete d.data.sticky[channel.id];
          });
          return replySuccess(interaction, `Removed the sticky message in ${channel}.`);
        }

        const target = await getChannel(interaction.guild, channel.id);
        if (!target?.isTextBased?.()) return replyError(interaction, 'That channel cannot hold a sticky message.');

        if (!data.features.sticky) return replyError(interaction, 'Sticky messages are disabled on this server.');

        await ctx.store.mutate(interaction.guildId, (d) => {
          d.data.sticky[channel.id] = {
            channelId: channel.id,
            content: interaction.options.getString('message', true),
            embed: interaction.options.getBoolean('embed') || false,
            title: interaction.options.getString('title') || 'Sticky message',
            messageId: d.data.sticky[channel.id]?.messageId || null,
            lastPostedAt: 0,
            updatedAt: Date.now(),
          };
        });
        const sent = await postSticky(ctx, interaction.guildId, interaction.guild, channel.id);
        if (!sent) return replyError(interaction, 'I could not post the sticky message. Check my permissions.');
        return replySuccess(interaction, `Sticky message set in ${channel}.`);
      },
    }),
  ],
};
