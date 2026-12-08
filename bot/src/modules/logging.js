import { baseEmbed } from '../core/embeds.js';
import { logEvent } from '../utils/logging.js';

function ignored(ctx, guildId, user) {
  const settings = ctx.store.ensure(guildId).settings.logging;
  return Boolean(settings.ignoreBots !== false && user?.bot);
}

function truncate(value, max = 1024) {
  const str = String(value ?? '');
  return str.length > max ? `${str.slice(0, max - 1)}…` : str;
}

export default {
  key: 'logging',
  events: {
    async messageDelete(ctx, message) {
      if (!message.guild) return;
      if (ignored(ctx, message.guild.id, message.author)) return;
      const embed = baseEmbed('error')
        .setTitle('Message deleted')
        .setDescription(truncate(message.content || '*Content unavailable (uncached message)*', 4000))
        .addFields({ name: 'Author', value: message.author ? `${message.author} \`${message.author.id}\`` : 'Unknown', inline: true })
        .setFooter({ text: `#${message.channel?.name || message.channelId}` });
      if (message.attachments?.size) {
        embed.addFields({ name: 'Attachments', value: [...message.attachments.values()].map((a) => a.name).join(', ').slice(0, 1024) });
      }
      await logEvent(ctx, message.guild, 'messageChannelId', embed);
    },

    async messageUpdate(ctx, oldMessage, newMessage) {
      if (!newMessage.guild || !newMessage.author) return;
      if (ignored(ctx, newMessage.guild.id, newMessage.author)) return;
      if (oldMessage.content === newMessage.content) return;
      const embed = baseEmbed('warn')
        .setTitle('Message edited')
        .addFields(
          { name: 'Before', value: truncate(oldMessage.content || '*Uncached*', 1024) },
          { name: 'After', value: truncate(newMessage.content || '*Empty*', 1024) },
          { name: 'Author', value: `${newMessage.author} \`${newMessage.author.id}\``, inline: true },
        )
        .setURL(newMessage.url)
        .setFooter({ text: `#${newMessage.channel?.name || newMessage.channelId}` });
      await logEvent(ctx, newMessage.guild, 'messageChannelId', embed);
    },

    async guildMemberAdd(ctx, member) {
      if (ignored(ctx, member.guild.id, member.user)) return;
      const embed = baseEmbed('success')
        .setTitle('Member joined')
        .setDescription(`${member} \`${member.id}\``)
        .setThumbnail(member.displayAvatarURL({ size: 128 }))
        .addFields(
          { name: 'Account created', value: `<t:${Math.floor(member.user.createdTimestamp / 1000)}:R>`, inline: true },
          { name: 'Members', value: String(member.guild.memberCount), inline: true },
        );
      await logEvent(ctx, member.guild, 'memberChannelId', embed);
    },

    async guildMemberRemove(ctx, member) {
      if (ignored(ctx, member.guild.id, member.user)) return;
      const roles = member.roles?.cache
        ? member.roles.cache.filter((r) => r.id !== member.guild.id).map((r) => `<@&${r.id}>`).join(', ')
        : '';
      const embed = baseEmbed('error')
        .setTitle('Member left')
        .setDescription(`${member.user} \`${member.id}\``)
        .setThumbnail(member.user.displayAvatarURL({ size: 128 }))
        .addFields(
          { name: 'Joined', value: member.joinedTimestamp ? `<t:${Math.floor(member.joinedTimestamp / 1000)}:R>` : 'Unknown', inline: true },
          { name: 'Members', value: String(member.guild.memberCount), inline: true },
        );
      if (roles) embed.addFields({ name: 'Roles', value: truncate(roles) });
      await logEvent(ctx, member.guild, 'memberChannelId', embed);
    },

    async guildMemberUpdate(ctx, oldMember, newMember) {
      if (ignored(ctx, newMember.guild.id, newMember.user)) return;
      const oldRoles = new Set(oldMember?.roles?.cache?.keys?.() || []);
      const newRoles = new Set(newMember.roles?.cache?.keys?.() || []);
      const added = [...newRoles].filter((r) => !oldRoles.has(r));
      const removed = [...oldRoles].filter((r) => !newRoles.has(r));
      if (!added.length && !removed.length) return;
      const embed = baseEmbed('cyan')
        .setTitle('Member roles updated')
        .setDescription(`${newMember} \`${newMember.id}\``)
        .setFooter({ text: newMember.guild.name });
      if (added.length) embed.addFields({ name: 'Added', value: added.map((id) => `<@&${id}>`).join(', ').slice(0, 1024) });
      if (removed.length) embed.addFields({ name: 'Removed', value: removed.map((id) => `<@&${id}>`).join(', ').slice(0, 1024) });
      await logEvent(ctx, newMember.guild, 'roleChannelId', embed);
    },

    async guildBanAdd(ctx, ban) {
      if (ignored(ctx, ban.guild.id, ban.user)) return;
      const embed = baseEmbed('error')
        .setTitle('Member banned')
        .setDescription(`${ban.user} \`${ban.user.id}\``)
        .addFields({ name: 'Reason', value: truncate(ban.reason || 'No reason provided') });
      await logEvent(ctx, ban.guild, 'modChannelId', embed);
    },

    async guildBanRemove(ctx, ban) {
      const embed = baseEmbed('success')
        .setTitle('Member unbanned')
        .setDescription(`${ban.user} \`${ban.user.id}\``);
      await logEvent(ctx, ban.guild, 'modChannelId', embed);
    },

    async channelCreate(ctx, channel) {
      if (!channel.guild) return;
      await logEvent(ctx, channel.guild, 'serverChannelId', baseEmbed('success')
        .setTitle('Channel created')
        .setDescription(`${channel} \`${channel.id}\` (${channel.type})`));
    },

    async channelDelete(ctx, channel) {
      if (!channel.guild) return;
      await logEvent(ctx, channel.guild, 'serverChannelId', baseEmbed('error')
        .setTitle('Channel deleted')
        .setDescription(`**${channel.name}** \`${channel.id}\` (${channel.type})`));
    },

    async roleCreate(ctx, role) {
      if (!role.guild) return;
      await logEvent(ctx, role.guild, 'roleChannelId', baseEmbed('success')
        .setTitle('Role created')
        .setDescription(`${role} \`${role.id}\``));
    },

    async roleDelete(ctx, role) {
      if (!role.guild) return;
      await logEvent(ctx, role.guild, 'roleChannelId', baseEmbed('error')
        .setTitle('Role deleted')
        .setDescription(`**${role.name}** \`${role.id}\``));
    },

    async voiceStateUpdate(ctx, oldState, newState) {
      const guild = newState.guild || oldState.guild;
      if (!guild || !newState.member || ignored(ctx, guild.id, newState.member.user)) return;
      if (oldState.channelId === newState.channelId) return;
      const embed = baseEmbed('cyan')
        .setTitle('Voice activity')
        .setDescription(`${newState.member} \`${newState.member.id}\``)
        .setFooter({ text: newState.channel?.name || oldState.channel?.name || 'voice' });
      if (!oldState.channelId && newState.channelId) {
        embed.addFields({ name: 'Joined', value: `<#${newState.channelId}>` });
      } else if (oldState.channelId && !newState.channelId) {
        embed.addFields({ name: 'Left', value: `<#${oldState.channelId}>` });
      } else {
        embed.addFields(
          { name: 'From', value: `<#${oldState.channelId}>`, inline: true },
          { name: 'To', value: `<#${newState.channelId}>`, inline: true },
        );
      }
      await logEvent(ctx, guild, 'voiceChannelId', embed);
    },
  },
  commands: [],
};
