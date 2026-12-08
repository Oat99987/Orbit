import { AttachmentBuilder, MessageFlags } from 'discord.js';
import {
  applyPlaceholders, ensureUser, levelFromXp, levelProgress, renderRankCard, xpForLevel, xpToNext,
} from '@orbit/shared';
import { defineCommand } from '../core/commands.js';
import { baseEmbed } from '../core/embeds.js';
import { getChannel } from '../utils/discord.js';
import { grantXp } from '../utils/xp.js';
import { replyError, replySuccess } from '../utils/responses.js';

export default {
  key: 'levels',
  events: {
    async messageCreate(ctx, message) {
      if (!message.inGuild() || message.author.bot) return;
      const guildId = message.guildId;
      const settings = ctx.store.ensure(guildId).settings.levels;
      const now = Date.now();
      const memberRoles = message.member?.roles?.cache;
      const noXpRole = memberRoles && (settings.noXpRoles || []).some((id) => memberRoles.has(id));
      const noXpChannel = (settings.noXpChannels || []).includes(message.channelId);
      const eligible = !noXpRole && !noXpChannel;
      const cooldownMs = (settings.messageCooldownSeconds || 60) * 1000;
      const amount = Math.round((settings.xpPerMessage || 15) * (settings.xpMultiplier || 1));

      const result = await ctx.store.mutate(guildId, (data) => {
        const user = ensureUser(data, message.author.id);
        user.messages += 1;
        const canEarn = eligible && now - (user.lastMessageXp || 0) >= cooldownMs;
        let leveledUp = false;
        let previousLevel = user.level;
        if (canEarn) {
          user.lastMessageXp = now;
          user.xp += amount;
          const level = levelFromXp(user.xp);
          leveledUp = level > user.level;
          previousLevel = user.level;
          user.level = level;
        }
        return { messages: user.messages, leveledUp, level: user.level, previousLevel, xp: user.xp };
      });

      ctx.client.emit('orbit:message', {
        guildId,
        userId: message.author.id,
        channelId: message.channelId,
        messages: result.messages,
      });

      if (result.leveledUp) {
        ctx.client.emit('orbit:levelUp', {
          guildId,
          userId: message.author.id,
          level: result.level,
          previousLevel: result.previousLevel,
          channelId: message.channelId,
        });
      }
    },

    async 'orbit:levelUp'(ctx, payload) {
      const guild = ctx.client.guilds.cache.get(payload.guildId);
      if (!guild) return;
      const member = await guild.members.fetch(payload.userId).catch(() => null);
      if (!member) return;
      const data = ctx.store.ensure(guild.id);
      const settings = data.settings.levels;
      const rewards = [...(data.data.levels.roleRewards || [])].sort((a, b) => a.level - b.level);
      const applicable = settings.stackRewards
        ? rewards.filter((r) => r.level <= payload.level)
        : rewards.filter((r) => r.level === payload.level);

      for (const reward of applicable) {
        const role = guild.roles.cache.get(reward.roleId);
        if (!role) continue;
        if (role.position >= guild.members.me.roles.highest.position) continue;
        await member.roles.add(role.id, `Level ${reward.level} reward`).catch(() => {});
      }

      if (settings.announceMessage) {
        const channel = await getChannel(guild, settings.announceChannelId || payload.channelId);
        if (channel?.isTextBased?.()) {
          const content = applyPlaceholders(settings.announceMessage, {
            user: member.user,
            member,
            guild,
            extra: { level: payload.level },
          });
          await channel.send({ content }).catch(() => {});
        }
      }
    },
  },
  crons: [
    {
      name: 'levels-voice-xp',
      schedule: '* * * * *',
      async handler(ctx, guild) {
        const settings = ctx.store.ensure(guild.id).settings.levels;
        const amount = Math.round((settings.xpPerMinuteVoice || 0) * (settings.xpMultiplier || 1));
        if (amount <= 0) return;
        for (const state of guild.voiceStates.cache.values()) {
          if (!state.channelId || state.selfDeaf) continue;
          const channel = state.channel;
          if (!channel) continue;
          const humans = channel.members.filter((m) => !m.user.bot).size;
          if (humans < 2) continue;
          await grantXp(ctx, guild.id, state.id, amount).catch(() => {});
        }
      },
    },
  ],
  commands: [
    defineCommand({
      name: 'rank',
      description: 'Show a member’s level and rank card',
      category: 'Engagement',
      feature: 'levels',
      cooldown: 5,
      options: (b) => b.addUserOption((o) => o.setName('user').setDescription('Member to look up')),
      async run(ctx, interaction) {
        const user = interaction.options.getUser('user') || interaction.user;
        const data = ctx.store.ensure(interaction.guildId);
        const record = ensureUser(data, user.id);
        const sorted = Object.values(data.data.users).sort((a, b) => b.xp - a.xp);
        const rank = Math.max(1, sorted.findIndex((u) => u.id === user.id) + 1);
        const progress = levelProgress(record.xp, record.level);
        await interaction.deferReply();
        try {
          const buffer = await renderRankCard({
            username: user.username,
            avatarUrl: user.displayAvatarURL({ extension: 'png', size: 256 }),
            level: progress.level,
            rank,
            xp: progress.current,
            needed: progress.needed,
            percent: progress.percent,
            accent: data.settings.levels.cardAccent || '#22D3EE',
          });
          return interaction.editReply({ files: [new AttachmentBuilder(buffer, { name: 'rank.png' })] });
        } catch (err) {
          ctx.logger.debug('Rank card failed', err);
          return interaction.editReply({
            embeds: [baseEmbed('cyan').setTitle(`${user.username} · Level ${progress.level}`).setDescription(`Rank **#${rank}** · ${record.xp} XP\n${progress.current}/${progress.needed} XP to next level`)],
          });
        }
      },
    }),
    defineCommand({
      name: 'leaderboard',
      description: 'Show the XP leaderboard',
      category: 'Engagement',
      feature: 'levels',
      options: (b) => b.addIntegerOption((o) => o.setName('size').setDescription('How many (5-25)').setMinValue(5).setMaxValue(25)),
      async run(ctx, interaction) {
        const data = ctx.store.ensure(interaction.guildId);
        const size = interaction.options.getInteger('size') || 10;
        const top = Object.values(data.data.users).sort((a, b) => b.xp - a.xp).slice(0, size);
        if (!top.length) return interaction.reply({ content: 'No XP earned yet — start chatting!', flags: MessageFlags.Ephemeral });
        const embed = baseEmbed('cyan').setTitle('🏆 XP Leaderboard').setDescription(
          top.map((u, i) => `**${i + 1}.** <@${u.id}> — Level **${u.level}** · ${u.xp} XP`).join('\n'),
        );
        return interaction.reply({ embeds: [embed] });
      },
    }),
    defineCommand({
      name: 'xp',
      description: 'Manage member XP',
      category: 'Engagement',
      feature: 'levels',
      permission: 'admin',
      options: (b) => b
        .addSubcommand((s) => s.setName('add').setDescription('Add XP').addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true)).addIntegerOption((o) => o.setName('amount').setDescription('XP').setRequired(true).setMinValue(1)))
        .addSubcommand((s) => s.setName('remove').setDescription('Remove XP').addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true)).addIntegerOption((o) => o.setName('amount').setDescription('XP').setRequired(true).setMinValue(1)))
        .addSubcommand((s) => s.setName('set').setDescription('Set total XP').addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true)).addIntegerOption((o) => o.setName('amount').setDescription('Total XP').setRequired(true).setMinValue(0))),
      async run(ctx, interaction) {
        const sub = interaction.options.getSubcommand();
        const user = interaction.options.getUser('user', true);
        const amount = interaction.options.getInteger('amount', true);
        const result = await ctx.store.mutate(interaction.guildId, (data) => {
          const record = ensureUser(data, user.id);
          if (sub === 'add') record.xp += amount;
          else if (sub === 'remove') record.xp = Math.max(0, record.xp - amount);
          else record.xp = amount;
          record.level = levelFromXp(record.xp);
          return { xp: record.xp, level: record.level };
        });
        return replySuccess(interaction, `${user.tag} now has **${result.xp} XP** (level ${result.level}).`);
      },
    }),
    defineCommand({
      name: 'levelreward',
      description: 'Manage level role rewards',
      category: 'Engagement',
      feature: 'levels',
      permission: 'admin',
      options: (b) => b
        .addSubcommand((s) => s.setName('add').setDescription('Grant a role at a level')
          .addIntegerOption((o) => o.setName('level').setDescription('Level').setRequired(true).setMinValue(1))
          .addRoleOption((o) => o.setName('role').setDescription('Role').setRequired(true)))
        .addSubcommand((s) => s.setName('remove').setDescription('Remove a level reward')
          .addIntegerOption((o) => o.setName('level').setDescription('Level').setRequired(true).setMinValue(1)))
        .addSubcommand((s) => s.setName('list').setDescription('List level rewards')),
      async run(ctx, interaction) {
        const sub = interaction.options.getSubcommand();
        const data = ctx.store.ensure(interaction.guildId);
        if (sub === 'list') {
          const rewards = data.data.levels.roleRewards || [];
          return interaction.reply({ content: rewards.length ? rewards.map((r) => `Level **${r.level}** → <@&${r.roleId}>`).join('\n') : 'No level rewards configured.', flags: MessageFlags.Ephemeral });
        }
        if (sub === 'add') {
          const level = interaction.options.getInteger('level', true);
          const role = interaction.options.getRole('role', true);
          await ctx.store.mutate(interaction.guildId, (d) => {
            d.data.levels.roleRewards = [...(d.data.levels.roleRewards || []).filter((r) => r.level !== level), { level, roleId: role.id }];
          });
          return replySuccess(interaction, `Members reaching level **${level}** will receive ${role}.`);
        }
        const level = interaction.options.getInteger('level', true);
        await ctx.store.mutate(interaction.guildId, (d) => {
          d.data.levels.roleRewards = (d.data.levels.roleRewards || []).filter((r) => r.level !== level);
        });
        return replySuccess(interaction, `Removed the level ${level} reward.`);
      },
    }),
  ],
};
