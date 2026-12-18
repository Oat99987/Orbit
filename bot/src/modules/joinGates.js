import { MessageFlags } from 'discord.js';
import { applyPlaceholders } from '@orbit/shared';
import { defineCommand } from '../core/commands.js';
import { actionRow, button, ButtonStyle, card, v2Message } from '../core/components.js';
import { getChannel } from '../utils/discord.js';

const PENDING_RETENTION_MS = 30 * 24 * 3600 * 1000;
const MAX_PENDING = 5000;

/** Ensure the join gate pending state exists on a guild record. */
export function gateState(record) {
  const data = record.data;
  if (!data.joinGates || typeof data.joinGates !== 'object') {
    data.joinGates = { pending: {} };
  }
  if (!data.joinGates.pending || typeof data.joinGates.pending !== 'object') {
    data.joinGates.pending = {};
  }
  return data.joinGates;
}

export function gatePanelComponents(guild, settings) {
  const mode = ['button', 'rules', 'quiz'].includes(settings.mode) ? settings.mode : 'rules';
  const body = [];
  if (settings.rules) body.push(String(settings.rules));
  if (mode === 'quiz') {
    body.push(`**Question:** ${settings.quizQuestion || 'What is 2 + 2?'}`);
    body.push('Type your answer in this channel to pass the gate.');
  } else if (mode === 'button' || mode === 'rules') {
    body.push('Click the button below once you agree.');
  }
  const rows = [];
  if (mode !== 'quiz') {
    rows.push(actionRow([
      button('joinGates:agree', settings.buttonLabel || 'I agree', ButtonStyle.Success, { emoji: '✅' }),
    ]));
  }
  return card({
    title: settings.title || 'Welcome — please read the rules',
    body: body.join('\n\n') || 'Read the rules and confirm to get access.',
    footer: `${guild.name} · join gate`,
    accent: '#22D3EE',
    rows,
  });
}

async function deleteOldPanel(guild, panel) {
  if (!panel?.channelId || !panel?.messageId) return;
  const channel = await getChannel(guild, panel.channelId);
  if (!channel?.isTextBased?.()) return;
  const old = await channel.messages.fetch(panel.messageId).catch(() => null);
  await old?.delete().catch(() => {});
}

export async function postGatePanel(ctx, guild, settings, { channelId = null } = {}) {
  const targetId = channelId || settings.gateChannelId;
  const channel = await getChannel(guild, targetId);
  if (!channel?.isTextBased?.()) throw new Error('Join gate channel is not configured or is not text based.');

  const previous = gateState(ctx.store.ensure(guild.id)).panel;
  await deleteOldPanel(guild, previous);
  const sent = await channel.send(v2Message(gatePanelComponents(guild, settings)));
  await ctx.store.mutate(guild.id, (record) => {
    gateState(record).panel = {
      channelId: channel.id,
      messageId: sent.id,
      mode: settings.mode || 'rules',
      updatedAt: Date.now(),
    };
  });
  return sent;
}

function isBypassed(member, settings) {
  const roles = Array.isArray(settings.bypassRoleIds) ? settings.bypassRoleIds : [];
  return roles.some((id) => member.roles.cache.has(id));
}

function hasMemberRole(member, settings) {
  return Boolean(settings.memberRoleId && member.roles.cache.has(settings.memberRoleId));
}

async function writeGateLog(ctx, guild, settings, { title, body, accent = '#22D3EE' }) {
  if (!settings.logChannelId) return;
  const channel = await getChannel(guild, settings.logChannelId);
  if (!channel?.isTextBased?.()) return;
  await channel.send(v2Message(card({
    title,
    body,
    footer: `${guild.name} · join gate`,
    accent,
  }))).catch(() => {});
}

async function passGate(ctx, guild, member, { source = 'Button', settings = null } = {}) {
  const record = ctx.store.ensure(guild.id);
  const activeSettings = settings || record.settings.joinGates || {};
  const state = gateState(record);
  const pending = state.pending?.[member.id];
  if (!pending) {
    if (hasMemberRole(member, activeSettings) || isBypassed(member, activeSettings)) {
      return { ok: true, already: true, settings: activeSettings };
    }
    return { ok: false, error: 'You do not have a pending join gate. Click the gate panel to start.' };
  }

  let removedPendingRole = false;
  if (activeSettings.pendingRoleId && member.roles.cache.has(activeSettings.pendingRoleId)) {
    await member.roles.remove(activeSettings.pendingRoleId, 'Passed join gate').catch(() => {});
    removedPendingRole = true;
  }
  let addedMemberRole = false;
  if (activeSettings.memberRoleId) {
    const role = guild.roles.cache.get(activeSettings.memberRoleId)
      || await guild.roles.fetch(activeSettings.memberRoleId).catch(() => null);
    if (role && !member.roles.cache.has(role.id)) {
      addedMemberRole = await member.roles.add(role, 'Passed join gate').then(() => true).catch(() => false);
    }
  }

  await ctx.store.mutate(guild.id, (d) => {
    const live = gateState(d).pending;
    delete live[member.id];
  });

  await writeGateLog(ctx, guild, activeSettings, {
    title: '✅ Join gate passed',
    body: [
      `**Member:** ${member.user ? `${member.user} \`${member.id}\`` : `<@${member.id}>`}`,
      `**Source:** ${source}`,
      `**Member role granted:** ${addedMemberRole ? 'yes' : (activeSettings.memberRoleId ? 'no / already had it' : 'not configured')}`,
      `**Pending role removed:** ${removedPendingRole ? 'yes' : 'no'}`,
    ].join('\n'),
    accent: '#10B981',
  });

  return { ok: true, addedMemberRole, removedPendingRole, settings: activeSettings };
}

async function kickPending(ctx, guild, userId, { reason = 'Did not pass the join gate in time' } = {}) {
  const record = ctx.store.ensure(guild.id);
  const settings = record.settings.joinGates || {};
  const pending = gateState(record).pending?.[userId];
  if (!pending) return false;

  await ctx.store.mutate(guild.id, (d) => {
    delete gateState(d).pending[userId];
  }).catch(() => {});

  const member = await guild.members.fetch(userId).catch(() => null);
  if (member?.manageable) {
    await member.kick(reason).catch(() => {});
  }
  await writeGateLog(ctx, guild, settings, {
    title: '⏰ Join gate expired',
    body: `**Member:** <@${userId}> \`${userId}\`\n**Action:** ${member?.manageable ? 'Kicked' : 'Removed from pending list'}\n**Reason:** ${reason}`,
    accent: '#EF4444',
  });
  return true;
}

async function dmGate(ctx, guild, member, settings) {
  if (!settings.gateChannelId) return;
  const mode = settings.mode || 'rules';
  const lines = [
    `Welcome to **${guild.name}**!`,
    settings.rules ? `\n${settings.rules}` : '',
    mode === 'quiz'
      ? `\nTo get access, answer this in <#${settings.gateChannelId}>: **${settings.quizQuestion || 'What is 2 + 2?'}**`
      : `\nPlease confirm the rules in <#${settings.gateChannelId}> to unlock the server.`,
  ].filter(Boolean);
  await member.send({ content: lines.join('\n').slice(0, 2000) }).catch(() => {});
}

async function ensurePanelPosted(ctx, guild, settings) {
  if (!settings.postPanel || !settings.gateChannelId) return;
  const record = ctx.store.ensure(guild.id);
  const panel = gateState(record).panel;
  const channel = await getChannel(guild, settings.gateChannelId);
  if (!channel?.isTextBased?.()) return;
  if (panel?.channelId === channel.id && panel?.messageId) {
    const existing = await channel.messages.fetch(panel.messageId).catch(() => null);
    if (existing) return;
  }
  await postGatePanel(ctx, guild, settings, { channelId: channel.id }).catch((err) => {
    ctx.logger.debug(`Could not post join gate panel in ${guild.id}`, err);
  });
}

export default {
  key: 'joinGates',
  events: {
    async guildMemberAdd(ctx, member) {
      if (member.user?.bot) return;
      const guild = member.guild;
      const settings = ctx.store.ensure(guild.id).settings.joinGates || {};
      if (!settings.pendingRoleId && !settings.memberRoleId) return;
      if (isBypassed(member, settings)) return;
      if (hasMemberRole(member, settings)) return;

      const now = Date.now();
      const autoKickMinutes = Math.max(0, Number(settings.autoKickMinutes) || 0);
      const expiresAt = autoKickMinutes > 0 ? now + autoKickMinutes * 60000 : null;

      if (settings.pendingRoleId && !member.roles.cache.has(settings.pendingRoleId)) {
        const role = guild.roles.cache.get(settings.pendingRoleId)
          || await guild.roles.fetch(settings.pendingRoleId).catch(() => null);
        if (role) await member.roles.add(role, 'Join gate pending').catch(() => {});
      }

      await ctx.store.mutate(guild.id, (record) => {
        const state = gateState(record);
        state.pending[member.id] = {
          userId: member.id,
          joinedAt: now,
          expiresAt,
          mode: settings.mode || 'rules',
        };
        const entries = Object.entries(state.pending);
        if (entries.length > MAX_PENDING) {
          entries.sort((a, b) => (b[1].joinedAt || 0) - (a[1].joinedAt || 0));
          state.pending = Object.fromEntries(entries.slice(0, MAX_PENDING));
        }
      });

      if (expiresAt) {
        await ctx.store.addJob(guild.id, {
          type: 'joingate_kick',
          payload: { userId: member.id },
          runAt: expiresAt,
        }).catch(() => {});
      }

      if (settings.dmOnJoin) await dmGate(ctx, guild, member, settings);
      await ensurePanelPosted(ctx, guild, settings);

      await writeGateLog(ctx, guild, settings, {
        title: '🚪 Member awaiting join gate',
        body: [
          `**Member:** ${member.user ? `${member.user} \`${member.id}\`` : `<@${member.id}>`}`,
          `**Joined:** <t:${Math.floor(now / 1000)}:R>`,
          `**Gate:** ${settings.mode || 'rules'}`,
          expiresAt ? `**Auto-kick:** <t:${Math.floor(expiresAt / 1000)}:R>` : '**Auto-kick:** off',
        ].join('\n'),
        accent: '#F59E0B',
      });
    },

    async guildMemberRemove(ctx, member) {
      const record = ctx.store.ensure(member.guild.id);
      if (!record.data.joinGates?.pending?.[member.id]) return;
      await ctx.store.mutate(member.guild.id, (d) => {
        delete gateState(d).pending[member.id];
      }).catch(() => {});
    },

    async messageCreate(ctx, message) {
      if (!message.inGuild() || message.author?.bot || message.system) return;
      const guild = message.guild;
      const record = ctx.store.ensure(guild.id);
      const settings = record.settings.joinGates || {};
      if ((settings.mode || 'rules') !== 'quiz') return;
      if (!settings.gateChannelId || message.channelId !== settings.gateChannelId) return;
      const pending = gateState(record).pending?.[message.author.id];
      if (!pending) return;

      const expected = String(settings.quizAnswer || '').trim().toLowerCase();
      const answer = String(message.content || '').trim().toLowerCase();
      if (!expected || answer !== expected) {
        await message.react('❌').catch(() => {});
        return;
      }
      await message.react('✅').catch(() => {});
      const member = await guild.members.fetch(message.author.id).catch(() => null);
      if (!member) return;
      const result = await passGate(ctx, guild, member, { source: 'Quiz', settings });
      if (!result.ok) return;
      const template = settings.passedMessage || 'Thanks {user}, you now have access!';
      const text = applyPlaceholders(template, { user: member.user, member, guild });
      await message.channel.send({
        content: text.slice(0, 2000),
        allowedMentions: { users: [member.id] },
      }).catch(() => {});
    },
  },

  interactions: {
    async 'joinGates:agree'(ctx, interaction) {
      if (!interaction.guild) {
        return interaction.reply({ content: '❌ Join gates only work inside a server.', flags: MessageFlags.Ephemeral }).catch(() => {});
      }
      const settings = ctx.store.ensure(interaction.guild.id).settings.joinGates || {};
      if ((settings.mode || 'rules') === 'quiz') {
        return interaction.reply({
          content: '❌ This gate uses a quiz answer. Type your answer in the gate channel.',
          flags: MessageFlags.Ephemeral,
        }).catch(() => {});
      }
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
      if (!member) return interaction.editReply({ content: '❌ Could not find your membership in this server.' });

      const result = await passGate(ctx, interaction.guild, member, { source: 'Button', settings }).catch((err) => {
        ctx.logger.warn(`Join gate pass failed in ${interaction.guild.id}`, err);
        return { ok: false, error: err.message };
      });
      if (!result.ok) return interaction.editReply({ content: `❌ ${result.error}` });
      const template = settings.passedMessage || 'Thanks {user}, you now have access!';
      const text = applyPlaceholders(template, { user: member.user, member, guild: interaction.guild });
      return interaction.editReply({ content: result.already ? '✅ You already have access.' : text.slice(0, 2000) });
    },
  },

  jobs: {
    async joingate_kick(ctx, job, guild) {
      const userId = job.payload?.userId;
      if (!userId) return;
      await kickPending(ctx, guild, userId, { reason: 'Did not pass the join gate in time' });
    },
  },

  crons: [
    {
      name: 'join-gate-expiry',
      schedule: '*/5 * * * *',
      async handler(ctx, guild) {
        const record = ctx.store.ensure(guild.id);
        const settings = record.settings.joinGates || {};
        if (!settings.pendingRoleId && !settings.memberRoleId) return;
        if (!record.data.joinGates?.pending) return;
        const now = Date.now();
        const due = [];
        const stale = [];
        for (const [userId, entry] of Object.entries(record.data.joinGates.pending)) {
          if (entry.expiresAt && entry.expiresAt <= now) due.push(userId);
          else if ((entry.joinedAt || 0) < now - PENDING_RETENTION_MS) stale.push(userId);
        }
        if (stale.length) {
          await ctx.store.mutate(guild.id, (d) => {
            const pending = gateState(d).pending;
            for (const id of stale) delete pending[id];
          }).catch(() => {});
        }
        for (const userId of due) {
          await kickPending(ctx, guild, userId).catch((err) => {
            ctx.logger.debug(`Join gate expiry failed for ${userId} in ${guild.id}`, err);
          });
        }
      },
    },
  ],

  commands: [
    defineCommand({
      name: 'joingate',
      description: 'Join gate panel, status and pending members',
      category: 'Moderation',
      feature: 'joinGates',
      permission: 'staff',
      options: (b) => b
        .addSubcommand((s) => s.setName('panel').setDescription('Post the join gate panel in the configured gate channel'))
        .addSubcommand((s) => s.setName('status').setDescription('Show the join gate configuration'))
        .addSubcommand((s) => s.setName('pending').setDescription('List members waiting to pass the join gate')),
      async run(ctx, interaction) {
        const sub = interaction.options.getSubcommand();
        const record = ctx.store.ensure(interaction.guildId);
        const settings = record.settings.joinGates || {};
        const state = gateState(record);

        if (sub === 'status') {
          return interaction.reply(v2Message(card({
            title: '🚪 Join gate',
            body: [
              `**Gate channel:** ${settings.gateChannelId ? `<#${settings.gateChannelId}>` : 'not set'}`,
              `**Mode:** ${settings.mode || 'rules'}`,
              `**Pending role:** ${settings.pendingRoleId ? `<@&${settings.pendingRoleId}>` : 'not set'}`,
              `**Member role:** ${settings.memberRoleId ? `<@&${settings.memberRoleId}>` : 'not set'}`,
              `**Bypass roles:** ${(settings.bypassRoleIds || []).map((id) => `<@&${id}>`).join(', ') || 'none'}`,
              `**Auto-kick:** ${Number(settings.autoKickMinutes) > 0 ? `${settings.autoKickMinutes} minute(s)` : 'off'}`,
              `**Pending members:** ${Object.keys(state.pending || {}).length}`,
            ].join('\n'),
            footer: 'Everything is configurable from the dashboard.',
            accent: '#22D3EE',
          }), { ephemeral: true }));
        }

        if (sub === 'pending') {
          const list = Object.entries(state.pending || {})
            .sort((a, b) => (b[1].joinedAt || 0) - (a[1].joinedAt || 0))
            .slice(0, 25);
          return interaction.reply(v2Message(card({
            title: '🚪 Pending join gate members',
            body: list.length
              ? list.map(([userId, entry]) => `<@${userId}> · joined <t:${Math.floor((entry.joinedAt || 0) / 1000)}:R>${entry.expiresAt ? ` · expires <t:${Math.floor(entry.expiresAt / 1000)}:R>` : ''}`).join('\n')
              : 'No members are waiting on the join gate.',
            accent: '#22D3EE',
          }), { ephemeral: true }));
        }

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        try {
          const sent = await postGatePanel(ctx, interaction.guild, settings);
          return interaction.editReply({ content: `✅ Join gate panel posted in <#${sent.channelId}>.` });
        } catch (error) {
          return interaction.editReply({ content: `❌ ${error.message}` });
        }
      },
    }),
  ],
};
