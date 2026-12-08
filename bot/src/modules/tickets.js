import { ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, ChannelType, PermissionFlagsBits, MessageFlags } from 'discord.js';
import { newId } from '@orbit/shared';
import { defineCommand } from '../core/commands.js';
import { baseEmbed } from '../core/embeds.js';
import { getChannel } from '../utils/discord.js';
import { hasPermission } from '../core/permissions.js';
import { replyError, replySuccess } from '../utils/responses.js';

const ALLOW_USER = [
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.SendMessages,
  PermissionFlagsBits.ReadMessageHistory,
  PermissionFlagsBits.AttachFiles,
  PermissionFlagsBits.AddReactions,
];

function panelEmbed(settings) {
  return baseEmbed('cyan')
    .setTitle(settings.panelTitle || 'Need help?')
    .setDescription(settings.panelDescription || 'Open a ticket and a member of staff will be with you shortly.');
}

function panelRows() {
  return [new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('ticket:open').setLabel('Open a ticket').setEmoji('🎫').setStyle(ButtonStyle.Primary),
  )];
}

function ticketRows(ticket) {
  return [new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`ticket:close:${ticket.id}`).setLabel('Close').setEmoji('🔒').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(`ticket:claim:${ticket.id}`).setLabel('Claim').setEmoji('🙋').setStyle(ButtonStyle.Secondary),
  )];
}

async function postPanel(ctx, guild) {
  const settings = ctx.store.ensure(guild.id).settings.tickets;
  const channel = await getChannel(guild, settings.panelChannelId);
  if (!channel?.isTextBased?.()) throw new Error('Ticket panel channel is not configured or is not text based.');
  const sent = await channel.send({ embeds: [panelEmbed(settings)], components: panelRows() });
  await ctx.store.mutate(guild.id, (d) => {
    d.data.tickets = d.data.tickets || {};
    d.data.ticketsPanel = { channelId: channel.id, messageId: sent.id, updatedAt: Date.now() };
  });
  return sent;
}

async function openTicket(ctx, interaction) {
  const guild = interaction.guild;
  const data = ctx.store.ensure(guild.id);
  const settings = data.settings.tickets;
  const me = guild.members.me;

  const open = Object.values(data.data.tickets).filter((t) => t.userId === interaction.user.id && t.status === 'open');
  if (open.length >= (settings.maxOpenPerUser || 1)) {
    return replyError(interaction, `You already have an open ticket: <#${open[0].channelId}>.`);
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral }).catch(() => {});
  const number = (data.counters.tickets || 0) + 1;

  const overwrites = [
    { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
    { id: interaction.user.id, allow: ALLOW_USER },
    {
      id: ctx.client.user.id,
      allow: [...ALLOW_USER, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageMessages],
    },
  ];
  for (const roleId of settings.staffRoleIds || []) {
    if (guild.roles.cache.has(roleId)) overwrites.push({ id: roleId, allow: ALLOW_USER });
  }

  let channel;
  try {
    channel = await guild.channels.create({
      name: `ticket-${String(number).padStart(4, '0')}`,
      type: ChannelType.GuildText,
      parent: settings.categoryId || undefined,
      topic: `Ticket #${number} · ${interaction.user.tag} (${interaction.user.id})`,
      permissionOverwrites: overwrites,
    });
  } catch (err) {
    ctx.logger.error('Ticket channel creation failed', err);
    return interaction.editReply({ content: '❌ I could not create a ticket channel. Check that I can **Manage Channels** and that the ticket category exists.' }).catch(() => {});
  }

  const ticket = {
    id: newId('ticket'),
    number,
    channelId: channel.id,
    userId: interaction.user.id,
    status: 'open',
    claimedBy: null,
    createdAt: Date.now(),
    closedAt: null,
  };

  await ctx.store.mutate(guild.id, (d) => {
    d.data.tickets[ticket.id] = ticket;
    d.counters.tickets = number;
  });

  const embed = baseEmbed('cyan')
    .setTitle(`Ticket #${number}`)
    .setDescription(`Hello ${interaction.user}, a member of staff will assist you shortly.\n\nUse the buttons below to claim or close this ticket.`)
    .setFooter({ text: ticket.id })
    .setTimestamp(ticket.createdAt);

  const ping = settings.pingStaff && (settings.staffRoleIds || []).length
    ? `${(settings.staffRoleIds || []).filter((id) => guild.roles.cache.has(id)).map((id) => `<@&${id}>`).join(' ')}`
    : undefined;

  await channel.send({
    content: ping,
    embeds: [embed],
    components: ticketRows(ticket),
    allowedMentions: ping ? { roles: settings.staffRoleIds } : { parse: [] },
  }).catch(() => {});

  ctx.client.emit('orbit:ticketOpen', { guildId: guild.id, ticketId: ticket.id, userId: interaction.user.id });

  return interaction.editReply({ content: `🎫 Your ticket is ready: <#${channel.id}>` }).catch(() => {});
}

async function transcribe(channel) {
  const all = [];
  let before;
  for (let page = 0; page < 15; page++) {
    const batch = await channel.messages.fetch({ limit: 100, before }).catch(() => null);
    if (!batch || batch.size === 0) break;
    all.push(...batch.values());
    before = batch.last().id;
    if (batch.size < 100) break;
  }
  all.sort((a, b) => a.createdTimestamp - b.createdTimestamp);
  return all.map((m) => {
    const attachments = [...m.attachments.values()].map((a) => a.url);
    return `[${new Date(m.createdTimestamp).toISOString()}] ${m.author.tag}: ${m.content}${attachments.length ? ` [attachments: ${attachments.join(', ')}]` : ''}`;
  }).join('\n');
}

async function closeTicket(ctx, interaction, ticket, reason = 'No reason provided') {
  const guild = interaction.guild;
  const settings = ctx.store.ensure(guild.id).settings.tickets;

  await interaction.deferReply({ flags: MessageFlags.Ephemeral }).catch(() => {});
  const text = await transcribe(interaction.channel);
  const transcriptChannel = await getChannel(guild, settings.transcriptChannelId);
  if (text && transcriptChannel?.isTextBased?.()) {
    const file = new AttachmentBuilder(Buffer.from(text, 'utf8'), { name: `ticket-${ticket.number}.txt` });
    await transcriptChannel.send({
      embeds: [baseEmbed('neutral')
        .setTitle(`Ticket #${ticket.number} closed`)
        .addFields(
          { name: 'Opened by', value: `<@${ticket.userId}>`, inline: true },
          { name: 'Closed by', value: `${interaction.user}`, inline: true },
          { name: 'Reason', value: String(reason).slice(0, 1000) },
        )],
      files: [file],
    }).catch(() => {});
  }

  await ctx.store.mutate(guild.id, (d) => {
    const live = d.data.tickets[ticket.id];
    if (live) {
      live.status = 'closed';
      live.closedAt = Date.now();
      live.closedBy = interaction.user.id;
      live.closeReason = reason;
      live.transcriptLength = text.length;
    }
  });
  ctx.client.emit('orbit:ticketClose', { guildId: guild.id, ticketId: ticket.id, userId: ticket.userId });

  await interaction.editReply({ content: '🔒 Ticket closed. This channel will be removed in a few seconds.' }).catch(() => {});
  const timer = setTimeout(() => {
    interaction.channel?.delete(`Ticket closed by ${interaction.user.tag}`).catch(() => {});
  }, 5000);
  timer.unref?.();
  ctx.timers.push(timer);
  return null;
}

function findOpenTicket(ctx, guildId, channelId) {
  return Object.values(ctx.store.ensure(guildId).data.tickets)
    .find((t) => t.channelId === channelId && t.status === 'open') || null;
}

export default {
  key: 'tickets',
  events: {
    async channelDelete(ctx, channel) {
      if (!channel.guild) return;
      const ticket = Object.values(ctx.store.ensure(channel.guild.id).data.tickets)
        .find((t) => t.channelId === channel.id && t.status === 'open');
      if (!ticket) return;
      await ctx.store.mutate(channel.guild.id, (d) => {
        const live = d.data.tickets[ticket.id];
        if (live) {
          live.status = 'deleted';
          live.closedAt = Date.now();
        }
      });
    },
  },
  interactions: {
    async 'ticket:open'(ctx, interaction) {
      return openTicket(ctx, interaction);
    },
    async 'ticket:claim'(ctx, interaction) {
      const [, , ticketId] = interaction.customId.split(':');
      const data = ctx.store.ensure(interaction.guildId);
      const ticket = data.data.tickets[ticketId];
      if (!ticket || ticket.status !== 'open') return replyError(interaction, 'This ticket is no longer open.');
      if (!hasPermission(ctx, interaction, 'staff')) return replyError(interaction, 'Only staff members can claim tickets.');
      if (ticket.claimedBy && ticket.claimedBy !== interaction.user.id) {
        return replyError(interaction, `This ticket is already claimed by <@${ticket.claimedBy}>.`);
      }
      await ctx.store.mutate(interaction.guildId, (d) => {
        const live = d.data.tickets[ticketId];
        if (live) live.claimedBy = interaction.user.id;
      });
      await interaction.channel?.setTopic(`Ticket #${ticket.number} · ${ticket.userId} · claimed by ${interaction.user.tag}`).catch(() => {});
      return replySuccess(interaction, 'You claimed this ticket.');
    },
    async 'ticket:close'(ctx, interaction) {
      const [, , ticketId] = interaction.customId.split(':');
      const data = ctx.store.ensure(interaction.guildId);
      const ticket = data.data.tickets[ticketId];
      if (!ticket || ticket.status !== 'open') return replyError(interaction, 'This ticket is already closed.');
      if (interaction.user.id !== ticket.userId && !hasPermission(ctx, interaction, 'staff')) {
        return replyError(interaction, 'Only the ticket owner or staff can close this ticket.');
      }
      return closeTicket(ctx, interaction, ticket, 'Closed from the ticket buttons');
    },
  },
  commands: [
    defineCommand({
      name: 'ticket',
      description: 'Set up and manage support tickets',
      category: 'Support',
      feature: 'tickets',
      permission: 'staff',
      options: (b) => b
        .addSubcommand((s) => s.setName('setup').setDescription('Post the ticket panel in a channel (admin)')
          .addChannelOption((o) => o.setName('channel').setDescription('Panel channel').setRequired(true)))
        .addSubcommand((s) => s.setName('close').setDescription('Close the current ticket')
          .addStringOption((o) => o.setName('reason').setDescription('Reason').setMaxLength(500)))
        .addSubcommand((s) => s.setName('claim').setDescription('Claim the current ticket'))
        .addSubcommand((s) => s.setName('add').setDescription('Add a member to the current ticket')
          .addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true)))
        .addSubcommand((s) => s.setName('remove').setDescription('Remove a member from the current ticket')
          .addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true)))
        .addSubcommand((s) => s.setName('list').setDescription('List open tickets')),
      async run(ctx, interaction) {
        const sub = interaction.options.getSubcommand();
        const guild = interaction.guild;
        const data = ctx.store.ensure(guild.id);

        if (sub === 'setup') {
          if (!hasPermission(ctx, interaction, 'admin')) return replyError(interaction, 'You need **Manage Server** to set up tickets.');
          const channel = interaction.options.getChannel('channel', true);
          await ctx.store.updateSettings(guild.id, 'tickets', { panelChannelId: channel.id });
          await interaction.deferReply({ flags: MessageFlags.Ephemeral });
          const sent = await postPanel(ctx, guild).catch((err) => {
            ctx.logger.error('Ticket panel failed', err);
            return null;
          });
          if (!sent) return interaction.editReply({ content: '❌ Could not post the panel. Check my permissions in that channel.' });
          return interaction.editReply({ content: `✅ Ticket panel posted in ${channel}.` });
        }

        if (sub === 'list') {
          const open = Object.values(data.data.tickets).filter((t) => t.status === 'open');
          if (!open.length) return interaction.reply({ content: 'There are no open tickets.', flags: MessageFlags.Ephemeral });
          return interaction.reply({
            embeds: [baseEmbed('cyan').setTitle('Open tickets').setDescription(open.map((t) => `**#${t.number}** · <#${t.channelId}> · <@${t.userId}>${t.claimedBy ? ` · claimed by <@${t.claimedBy}>` : ''}`).join('\n'))],
            flags: MessageFlags.Ephemeral,
          });
        }

        const ticket = findOpenTicket(ctx, guild.id, interaction.channelId);
        if (!ticket) return replyError(interaction, 'Use this inside an open ticket channel.');

        if (sub === 'close') {
          if (interaction.user.id !== ticket.userId && !hasPermission(ctx, interaction, 'staff')) {
            return replyError(interaction, 'Only the ticket owner or staff can close this ticket.');
          }
          return closeTicket(ctx, interaction, ticket, interaction.options.getString('reason') || 'No reason provided');
        }

        if (!hasPermission(ctx, interaction, 'staff')) return replyError(interaction, 'Only staff can manage this ticket.');

        if (sub === 'claim') {
          if (ticket.claimedBy && ticket.claimedBy !== interaction.user.id) {
            return replyError(interaction, `Already claimed by <@${ticket.claimedBy}>.`);
          }
          await ctx.store.mutate(guild.id, (d) => {
            const live = d.data.tickets[ticket.id];
            if (live) live.claimedBy = interaction.user.id;
          });
          await interaction.channel?.setTopic(`Ticket #${ticket.number} · ${ticket.userId} · claimed by ${interaction.user.tag}`).catch(() => {});
          return replySuccess(interaction, 'You claimed this ticket.');
        }

        const user = interaction.options.getUser('user', true);
        const allow = sub === 'add';
        await interaction.channel.permissionOverwrites.edit(user.id, {
          ViewChannel: allow,
          SendMessages: allow,
          ReadMessageHistory: allow,
          AttachFiles: allow,
        }).catch(() => {});
        return replySuccess(interaction, allow ? `Added ${user} to the ticket.` : `Removed ${user} from the ticket.`);
      },
    }),
  ],
};
