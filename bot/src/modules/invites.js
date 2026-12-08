import { MessageFlags } from 'discord.js';
import { defineCommand } from '../core/commands.js';
import { baseEmbed } from '../core/embeds.js';
import { getChannel } from '../utils/discord.js';

async function refreshCache(ctx, guild) {
  const invites = await guild.invites.fetch().catch(() => null);
  if (!invites) return null;
  const map = new Map();
  for (const invite of invites.values()) map.set(invite.code, invite.uses || 0);
  ctx.inviteCache.set(guild.id, map);
  return map;
}

export default {
  key: 'invites',
  init(ctx) {
    ctx.inviteCache = new Map();
  },
  events: {
    async ready(ctx) {
      for (const guild of ctx.client.guilds.cache.values()) {
        await refreshCache(ctx, guild);
      }
      ctx.logger.info(`Cached invites for ${ctx.inviteCache.size} guild(s)`);
    },
    async inviteCreate(ctx, invite) {
      if (!invite.guild) return;
      const map = ctx.inviteCache.get(invite.guild.id) || new Map();
      map.set(invite.code, invite.uses || 0);
      ctx.inviteCache.set(invite.guild.id, map);
    },
    async inviteDelete(ctx, invite) {
      if (!invite.guild) return;
      ctx.inviteCache.get(invite.guild.id)?.delete(invite.code);
    },
    async guildMemberAdd(ctx, member) {
      const guild = member.guild;
      if (member.user.bot) return;
      const before = ctx.inviteCache.get(guild.id) || new Map();
      const invites = await guild.invites.fetch().catch(() => null);
      let inviter = null;
      let code = null;

      if (invites) {
        for (const invite of invites.values()) {
          if ((invite.uses || 0) > (before.get(invite.code) || 0)) {
            inviter = invite.inviter || null;
            code = invite.code;
            break;
          }
        }
        const map = new Map();
        for (const invite of invites.values()) map.set(invite.code, invite.uses || 0);
        ctx.inviteCache.set(guild.id, map);
      }

      if (!inviter) return;
      await ctx.store.mutate(guild.id, (data) => {
        data.data.invites.counts[inviter.id] = (data.data.invites.counts[inviter.id] || 0) + 1;
        data.data.invites.joined.unshift({ userId: member.id, inviterId: inviter.id, code, at: Date.now() });
        data.data.invites.joined = data.data.invites.joined.slice(0, 250);
      });

      ctx.client.emit('orbit:invite', { guildId: guild.id, userId: member.id, inviterId: inviter.id, count: 1 });

      const settings = ctx.store.ensure(guild.id).settings.invites;
      if (settings.announceJoins) {
        const channel = await getChannel(guild, settings.logChannelId);
        if (channel?.isTextBased?.()) {
          await channel.send({
            embeds: [baseEmbed('success')
              .setTitle('New member')
              .setDescription(`${member} joined, invited by ${inviter}.`)
              .setFooter({ text: `Invite ${code} · total ${ctx.store.ensure(guild.id).data.invites.counts[inviter.id]}` })],
          }).catch(() => {});
        }
      }
    },
  },
  commands: [
    defineCommand({
      name: 'invites',
      description: 'Show invite counts and the invite leaderboard',
      category: 'Welcome & Community',
      feature: 'invites',
      permission: 'user',
      options: (b) => b
        .addSubcommand((s) => s.setName('user').setDescription('Invite stats for a member')
          .addUserOption((o) => o.setName('user').setDescription('Defaults to you')))
        .addSubcommand((s) => s.setName('leaderboard').setDescription('Top inviters')),
      async run(ctx, interaction) {
        const data = ctx.store.ensure(interaction.guildId);
        const counts = data.data.invites.counts || {};
        const sub = interaction.options.getSubcommand();

        if (sub === 'leaderboard') {
          const size = data.settings.invites.leaderboardSize || 10;
          const top = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, size);
          if (!top.length) return interaction.reply({ content: 'No invites tracked yet.', flags: MessageFlags.Ephemeral });
          return interaction.reply({
            embeds: [baseEmbed('cyan').setTitle('🏆 Invite leaderboard').setDescription(top.map(([id, n], i) => `**${i + 1}.** <@${id}> — **${n}** invite${n === 1 ? '' : 's'}`).join('\n'))],
          });
        }

        const user = interaction.options.getUser('user') || interaction.user;
        const count = counts[user.id] || 0;
        const recent = (data.data.invites.joined || []).filter((j) => j.inviterId === user.id).slice(0, 10);
        const embed = baseEmbed('cyan')
          .setTitle(`Invites · ${user.tag}`)
          .setThumbnail(user.displayAvatarURL({ size: 128 }))
          .addFields({ name: 'Total', value: `**${count}**`, inline: true })
          .setDescription(recent.length ? recent.map((j) => `• <@${j.userId}> · <t:${Math.floor(j.at / 1000)}:R>`).join('\n') : 'No recent joins.');
        return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      },
    }),
  ],
};
