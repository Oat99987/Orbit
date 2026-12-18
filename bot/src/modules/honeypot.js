import { MessageFlags } from 'discord.js';
import { applyPlaceholders } from '@orbit/shared';
import { defineCommand } from '../core/commands.js';
import { card, v2Message } from '../core/components.js';
import { createCase } from '../utils/moderation.js';
import { getChannel } from '../utils/discord.js';

function isExempt(member, settings) {
  if (!member) return true;
  if (member.id === member.guild.ownerId) return true;
  if (member.permissions?.has?.('Administrator') || member.permissions?.has?.('ManageMessages')) return true;
  return (settings.exemptRoleIds || []).some((id) => member.roles.cache.has(id));
}

async function alertStaff(ctx, guild, member, message, settings, action) {
  const channel = await getChannel(guild, settings.logChannelId);
  if (!channel?.isTextBased?.()) return;
  const content = String(message.content || '').slice(0, 800) || '*no text*';
  const ping = settings.alertRoleId && guild.roles.cache.has(settings.alertRoleId)
    ? `<@&${settings.alertRoleId}>`
    : '';
  const body = [
    ping || null,
    `**Member:** ${member} \`${member.id}\``,
    `**Channel:** <#${message.channelId}>`,
    `**Action:** ${action}`,
    `**Message:**\n> ${content.replace(/\n/g, '\n> ')}`,
  ].filter(Boolean).join('\n');
  const payload = v2Message(card({
    title: '🍯 Honeypot triggered',
    body,
    footer: `${guild.name} · case & log generated automatically`,
    accent: '#F59E0B',
  }));
  if (ping) payload.allowedMentions = { roles: [settings.alertRoleId] };
  await channel.send(payload).catch(() => {});
}

export default {
  key: 'honeypot',
  events: {
    async messageCreate(ctx, message) {
      if (!message.inGuild() || message.author?.bot || message.system) return;
      const settings = ctx.store.ensure(message.guild.id).settings.honeypot;
      if (!settings.channelId || settings.channelId !== message.channelId) return;
      if (isExempt(message.member, settings)) return;

      const guild = message.guild;
      const member = message.member;
      const user = message.author;
      const action = settings.action || 'timeout';
      const reason = 'Triggered the honeypot channel';

      if (settings.deleteMessage !== false) await message.delete().catch(() => {});

      if (action === 'timeout') {
        const minutes = Math.max(1, Number(settings.timeoutMinutes) || 60);
        await member.timeout(minutes * 60000, reason).catch(() => {});
      } else if (action === 'kick') {
        await member.kick(reason).catch(() => {});
      } else if (action === 'ban') {
        await guild.members.ban(user.id, { reason }).catch(() => {});
      }

      if (settings.dmMember) {
        const content = applyPlaceholders(settings.dmMessage || 'You triggered a protected honeypot channel in {server}.', {
          user,
          member,
          guild,
        });
        await user.send({ content }).catch(() => {});
      }

      if (settings.warnInChannel) {
        const warning = await (async () => {
          const channel = await getChannel(guild, message.channelId);
          if (!channel?.isTextBased?.()) return null;
          return channel.send({ content: String(settings.warningMessage || 'This is a protected honeypot channel.').slice(0, 2000) }).catch(() => null);
        })();
        if (warning) {
          setTimeout(() => warning.delete().catch(() => {}), 8000).unref?.();
        }
      }

      const entry = await createCase(ctx, guild, {
        user,
        moderator: ctx.client.user,
        action: 'automod-honeypot',
        reason,
        dm: false,
        metadata: { channelId: message.channelId, messageId: message.id, detail: String(message.content || '').slice(0, 500), punishment: action },
      });

      await ctx.store.mutate(guild.id, (data) => {
        data.data.honeypot.triggers = (data.data.honeypot.triggers || 0) + 1;
        data.data.honeypot.recent = [
          { userId: user.id, channelId: message.channelId, action, caseId: entry.id, at: Date.now() },
          ...(data.data.honeypot.recent || []),
        ].slice(0, 50);
      });

      await alertStaff(ctx, guild, member, message, settings, action);
      ctx.client.emit('orbit:honeypotTriggered', { guildId: guild.id, userId: user.id, action, caseId: entry.id });
    },
  },
  commands: [
    defineCommand({
      name: 'honeypot',
      description: 'Show the honeypot channel status',
      category: 'Moderation',
      feature: 'honeypot',
      permission: 'mod',
      options: (b) => b.addSubcommand((s) => s.setName('status').setDescription('Show the honeypot configuration and recent triggers')),
      async run(ctx, interaction) {
        const data = ctx.store.ensure(interaction.guildId);
        const settings = data.settings.honeypot;
        const recent = (data.data.honeypot.recent || []).slice(0, 5)
          .map((entry) => `<@${entry.userId}> · **${entry.action}** · <t:${Math.floor(entry.at / 1000)}:R>`)
          .join('\n') || 'No triggers yet.';
        const payload = v2Message(card({
          title: '🍯 Honeypot channel',
          body: [
            `**Channel:** ${settings.channelId ? `<#${settings.channelId}>` : 'not configured'}`,
            `**Punishment:** ${settings.action || 'timeout'}${settings.action === 'timeout' ? ` for ${settings.timeoutMinutes || 60} minute(s)` : ''}`,
            `**Exempt roles:** ${(settings.exemptRoleIds || []).map((id) => `<@&${id}>`).join(', ') || 'none'}`,
            `**Total triggers:** ${data.data.honeypot.triggers || 0}`,
            `**Recent:**\n${recent}`,
          ].join('\n'),
          footer: 'Configure the honeypot from the dashboard.',
          accent: '#F59E0B',
        }), { ephemeral: true });
        return interaction.reply(payload);
      },
    }),
  ],
};
