import { ChannelType, PermissionFlagsBits } from 'discord.js';
import { applyPlaceholders } from '@orbit/shared';
import { defineCommand } from '../core/commands.js';
import { getChannel } from '../utils/discord.js';
import { replyError, replySuccess } from '../utils/responses.js';

function nameFor(ctx, guild, member, settings) {
  const raw = settings.namingTemplate || "🔊 {username}'s channel";
  return applyPlaceholders(raw, { user: member.user, member, guild })
    .replace(/[^\p{L}\p{N}\s'’_🔊-]/gu, '')
    .slice(0, 90) || `${member.displayName}'s channel`;
}

async function createTempChannel(ctx, guild, state, settings) {
  const member = state.member;
  if (!member) return null;
  let channel;
  try {
    channel = await guild.channels.create({
      name: nameFor(ctx, guild, member, settings),
      type: ChannelType.GuildVoice,
      parent: settings.categoryId || state.channel?.parentId || undefined,
      userLimit: settings.defaultLimit || 0,
      permissionOverwrites: [
        { id: guild.roles.everyone.id, allow: [PermissionFlagsBits.ViewChannel] },
        {
          id: member.id,
          allow: [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.Connect,
            PermissionFlagsBits.Speak,
            PermissionFlagsBits.MoveMembers,
            PermissionFlagsBits.MuteMembers,
            PermissionFlagsBits.DeafenMembers,
          ],
        },
        {
          id: ctx.client.user.id,
          allow: [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.Connect,
            PermissionFlagsBits.ManageChannels,
            PermissionFlagsBits.MoveMembers,
          ],
        },
      ],
    });
  } catch (err) {
    ctx.logger.error('Temp voice channel creation failed', err);
    return null;
  }

  await ctx.store.mutate(guild.id, (d) => {
    d.data.tempVoice[channel.id] = { channelId: channel.id, ownerId: member.id, createdAt: Date.now() };
  });

  await member.voice.setChannel(channel, 'Joined the temporary voice generator').catch(() => {});
  return channel;
}

async function cleanupTempChannel(ctx, guild, channel) {
  if (!channel) return;
  const data = ctx.store.ensure(guild.id);
  const record = data.data.tempVoice[channel.id];
  if (!record) return;
  let live = channel;
  if (!live.members) live = await guild.channels.fetch(channel.id).catch(() => null);
  if (!live) {
    await ctx.store.mutate(guild.id, (d) => { delete d.data.tempVoice[channel.id]; });
    return;
  }
  const humans = live.members.filter((m) => !m.user.bot).size;
  if (humans > 0) return;
  await live.delete('Temporary voice channel is empty').catch(() => {});
  await ctx.store.mutate(guild.id, (d) => {
    delete d.data.tempVoice[channel.id];
    d.data.voiceGeneration = {
      ...(d.data.voiceGeneration || {}),
      lastDeleted: { channelId: channel.id, at: Date.now() },
    };
  });
}

function currentTempChannel(ctx, interaction) {
  const data = ctx.store.ensure(interaction.guildId);
  const channelId = interaction.member?.voice?.channelId;
  if (!channelId) return null;
  const record = data.data.tempVoice[channelId];
  if (!record) return null;
  return { record, channel: interaction.member.voice.channel };
}

export default {
  key: 'tempVoice',
  events: {
    async voiceStateUpdate(ctx, oldState, newState) {
      const guild = newState.guild || oldState.guild;
      if (!guild) return;
      const settings = ctx.store.ensure(guild.id).settings.tempVoice;

      if (
        newState.channelId
        && newState.channelId === settings.generatorChannelId
        && oldState.channelId !== newState.channelId
      ) {
        await createTempChannel(ctx, guild, newState, settings);
        return;
      }

      if (oldState.channelId && oldState.channelId !== newState.channelId) {
        const data = ctx.store.ensure(guild.id);
        if (data.data.tempVoice[oldState.channelId] && (settings.deleteWhenEmpty !== false)) {
          const channel = oldState.channel || await guild.channels.fetch(oldState.channelId).catch(() => null);
          if (channel) {
            // Let Discord update the member list before checking emptiness.
            const timer = setTimeout(() => {
              cleanupTempChannel(ctx, guild, channel).catch((err) => ctx.logger.debug('Temp voice cleanup failed', err));
            }, 750);
            timer.unref?.();
            ctx.timers.push(timer);
          }
        }
      }
    },
  },
  commands: [
    defineCommand({
      name: 'voice',
      description: 'Control your temporary voice channel',
      category: 'Support',
      feature: 'tempVoice',
      permission: 'user',
      options: (b) => b
        .addSubcommand((s) => s.setName('rename').setDescription('Rename your channel')
          .addStringOption((o) => o.setName('name').setDescription('New channel name').setRequired(true).setMaxLength(90)))
        .addSubcommand((s) => s.setName('limit').setDescription('Set the user limit')
          .addIntegerOption((o) => o.setName('limit').setDescription('0 for unlimited').setRequired(true).setMinValue(0).setMaxValue(99)))
        .addSubcommand((s) => s.setName('lock').setDescription('Prevent others from joining'))
        .addSubcommand((s) => s.setName('unlock').setDescription('Allow others to join'))
        .addSubcommand((s) => s.setName('claim').setDescription('Claim ownership if the owner left'))
        .addSubcommand((s) => s.setName('transfer').setDescription('Transfer ownership to another member')
          .addUserOption((o) => o.setName('user').setDescription('New owner').setRequired(true))),
      async run(ctx, interaction) {
        const sub = interaction.options.getSubcommand();
        const found = currentTempChannel(ctx, interaction);
        if (!found) return replyError(interaction, 'Join your temporary voice channel first (or it is not a generated channel).');
        const { record, channel } = found;
        const isOwner = record.ownerId === interaction.user.id;

        if (sub === 'claim') {
          if (isOwner) return replyError(interaction, 'You already own this channel.');
          const ownerPresent = interaction.guild.members.cache.get(record.ownerId)?.voice?.channelId === channel.id;
          if (ownerPresent) return replyError(interaction, 'The owner is still in the channel.');
          await ctx.store.mutate(interaction.guildId, (d) => {
            if (d.data.tempVoice[channel.id]) d.data.tempVoice[channel.id].ownerId = interaction.user.id;
          });
          await channel.permissionOverwrites.edit(interaction.user.id, {
            ManageChannels: true,
            MoveMembers: true,
            MuteMembers: true,
            DeafenMembers: true,
          }).catch(() => {});
          return replySuccess(interaction, 'You now own this channel.');
        }

        if (!isOwner) return replyError(interaction, 'Only the channel owner can do that.');

        if (sub === 'rename') {
          const name = interaction.options.getString('name', true);
          await channel.setName(name, `Renamed by ${interaction.user.tag}`);
          return replySuccess(interaction, `Renamed to **${name}**.`);
        }

        if (sub === 'limit') {
          const limit = interaction.options.getInteger('limit', true);
          await channel.setUserLimit(limit);
          return replySuccess(interaction, limit ? `User limit set to **${limit}**.` : 'User limit removed.');
        }

        if (sub === 'lock') {
          await channel.permissionOverwrites.edit(interaction.guild.roles.everyone, { Connect: false });
          return replySuccess(interaction, '🔒 Channel locked.');
        }

        if (sub === 'unlock') {
          await channel.permissionOverwrites.edit(interaction.guild.roles.everyone, { Connect: null });
          return replySuccess(interaction, '🔓 Channel unlocked.');
        }

        const user = interaction.options.getUser('user', true);
        const member = await interaction.guild.members.fetch(user.id).catch(() => null);
        if (!member?.voice?.channelId || member.voice.channelId !== channel.id) {
          return replyError(interaction, 'That member is not in your channel.');
        }
        await ctx.store.mutate(interaction.guildId, (d) => {
          if (d.data.tempVoice[channel.id]) d.data.tempVoice[channel.id].ownerId = user.id;
        });
        await channel.permissionOverwrites.edit(user.id, {
          ManageChannels: true,
          MoveMembers: true,
          MuteMembers: true,
          DeafenMembers: true,
        }).catch(() => {});
        return replySuccess(interaction, `Transferred ownership to ${user}.`);
      },
    }),
  ],
};
