import { MessageFlags, PermissionFlagsBits } from 'discord.js';
import { applyPlaceholders } from '@orbit/shared';
import { defineCommand } from '../core/commands.js';
import { actionRow, button, ButtonStyle, card, v2Message } from '../core/components.js';
import { getChannel } from '../utils/discord.js';
import { replyError } from '../utils/responses.js';

const MAX_QUESTIONS = 10;
const COLLECTING_TTL_MS = 24 * 3600 * 1000;
const DECIDED_RETENTION_MS = 30 * 24 * 3600 * 1000;

/** A question per line (up to 10); blank lines are ignored. */
export function parseBorderQuestions(raw) {
  const value = Array.isArray(raw) ? raw.join('\n') : raw;
  return String(value || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, MAX_QUESTIONS);
}

export function borderQuestionChannel(settings, index) {
  const list = Array.isArray(settings?.questionChannelIds) ? settings.questionChannelIds : [];
  return list[index] || settings?.channelId || null;
}

function borderState(record) {
  const data = record.data;
  if (!data.border || typeof data.border !== 'object') {
    data.border = { counter: 0, applications: {}, cooldowns: {}, active: {} };
  }
  const border = data.border;
  if (typeof border.counter !== 'number') border.counter = 0;
  if (!border.applications || typeof border.applications !== 'object') border.applications = {};
  if (!border.cooldowns || typeof border.cooldowns !== 'object') border.cooldowns = {};
  if (!border.active || typeof border.active !== 'object') border.active = {};
  return border;
}

function memberLabel(user) {
  return user?.tag || user?.username || 'member';
}

function applicationBody(guild, app) {
  const answers = (app.answers || [])
    .map((entry, index) => `**${index + 1}. ${String(entry.question || '').slice(0, 300)}**\n${String(entry.answer || '').slice(0, 1000)}`)
    .join('\n\n');
  return [
    `**Applicant:** <@${app.userId}> \`${app.userId}\``,
    `**Started:** <t:${Math.floor((app.createdAt || Date.now()) / 1000)}:R>`,
    answers ? `\n${answers}` : '\n*No answers recorded.*',
  ].join('\n').slice(0, 4000);
}

function buildReviewPayload(guild, app) {
  return v2Message(card({
    title: `🛂 Border application ${app.id}`,
    body: applicationBody(guild, app),
    footer: `${guild.name} · border staff review`,
    accent: '#22D3EE',
    rows: [
      actionRow([
        button(`border:decide:${app.id}:approve`, 'Approve', ButtonStyle.Success, { emoji: '✅' }),
        button(`border:decide:${app.id}:deny`, 'Deny', ButtonStyle.Danger, { emoji: '❌' }),
      ]),
    ],
  }));
}

function buildDecidedPayload(guild, app) {
  const approved = app.status === 'approved';
  return v2Message(card({
    title: `${approved ? '✅' : '❌'} Border application ${app.id} ${approved ? 'approved' : 'denied'}`,
    body: [
      `**Applicant:** <@${app.userId}> \`${app.userId}\``,
      `**Decided by:** ${app.decidedBy ? `<@${app.decidedBy}>` : 'System'}`,
      `**When:** <t:${Math.floor((app.decidedAt || Date.now()) / 1000)}:F>`,
      app.decidedBy ? '' : '**Auto-approved** (approval not required).',
    ].filter(Boolean).join('\n'),
    footer: `${guild.name} · border review`,
    accent: approved ? '#10B981' : '#EF4444',
  }));
}

async function deleteOldPanel(ctx, guild, panel) {
  if (!panel?.channelId || !panel?.messageId) return;
  const channel = await getChannel(guild, panel.channelId);
  if (!channel?.isTextBased?.()) return;
  const old = await channel.messages.fetch(panel.messageId).catch(() => null);
  await old?.delete().catch(() => {});
}

export async function postBorderPanel(ctx, guild, settings, { channelId = null } = {}) {
  const targetId = channelId || settings.channelId;
  const channel = await getChannel(guild, targetId);
  if (!channel?.isTextBased?.()) throw new Error('Border channel is not configured or is not text based.');

  const payload = v2Message(card({
    title: settings.panelTitle || 'Border entry',
    body: [
      settings.panelMessage || 'Click the button below to apply for entry. Border staff will review your answers.',
      settings.rules ? `\n**Rules**\n${settings.rules}` : '',
    ].filter(Boolean).join('\n').slice(0, 4000),
    footer: 'Applications are reviewed privately by border staff.',
    accent: '#0EA5E9',
    rows: [actionRow([
      button('border:apply', 'Apply for entry', ButtonStyle.Primary, { emoji: '🛂' }),
    ])],
  }));

  const previous = ctx.store.ensure(guild.id).data.border?.panel;
  await deleteOldPanel(ctx, guild, previous);
  const sent = await channel.send(payload);
  await ctx.store.mutate(guild.id, (record) => {
    borderState(record).panel = { channelId: channel.id, messageId: sent.id, updatedAt: Date.now() };
  });
  return sent;
}

async function resolveQuestionChannel(guild, settings, index) {
  const primary = borderQuestionChannel(settings, index);
  let channel = await getChannel(guild, primary);
  if (!channel?.isTextBased?.() && primary !== settings.channelId) {
    channel = await getChannel(guild, settings.channelId);
  }
  return channel?.isTextBased?.() ? channel : null;
}

async function cancelApplication(ctx, guild, appId, { reason = 'Cancelled', notify = false } = {}) {
  const record = ctx.store.ensure(guild.id);
  const settings = record.settings.border;
  let app = null;
  await ctx.store.mutate(guild.id, (d) => {
    const state = borderState(d);
    app = state.applications[appId];
    if (!app || !['collecting', 'pending'].includes(app.status)) return;
    app.status = 'cancelled';
    app.cancelReason = reason;
    app.updatedAt = Date.now();
    if (state.active[app.userId] === appId) delete state.active[app.userId];
  });
  if (!app) return null;

  if (settings.pendingRoleId) {
    const member = await guild.members.fetch(app.userId).catch(() => null);
    if (member?.roles?.cache?.has(settings.pendingRoleId)) {
      await member.roles.remove(settings.pendingRoleId, `Border application ${reason}`).catch(() => {});
    }
  }
  if (notify && settings.dmDecision) {
    const user = await ctx.client.users.fetch(app.userId).catch(() => null);
    await user?.send({ content: `Your border application in **${guild.name}** was cancelled (${reason}).` }).catch(() => {});
  }
  return app;
}

async function sendQuestion(ctx, guild, appId) {
  const record = ctx.store.ensure(guild.id);
  const settings = record.settings.border;
  const state = borderState(record);
  const app = state.applications[appId];
  if (!app || app.status !== 'collecting') return null;

  const questions = parseBorderQuestions(settings.questions);
  const index = app.currentQuestionIndex || 0;
  const question = questions[index];
  if (!question) return null;

  const channel = await resolveQuestionChannel(guild, settings, index);
  if (!channel) return null;

  const total = questions.length;
  const payload = v2Message(card({
    title: `🛂 Border question ${index + 1}/${total}`,
    body: `<@${app.userId}>\n${question}`,
    footer: 'Reply in this channel to answer. Type `cancel` to cancel your application.',
    accent: '#22D3EE',
  }));
  payload.allowedMentions = { users: [app.userId] };
  const sent = await channel.send(payload).catch(() => null);
  if (!sent) return null;

  await ctx.store.mutate(guild.id, (d) => {
    const live = borderState(d).applications[appId];
    if (!live || live.status !== 'collecting') return;
    live.questions ||= [];
    live.questions[index] = {
      index,
      question,
      channelId: channel.id,
      messageId: sent.id,
      askedAt: Date.now(),
    };
    live.updatedAt = Date.now();
  });
  return { channel, question, index, total, message: sent };
}

async function completeCollecting(ctx, guild, appId) {
  const record = ctx.store.ensure(guild.id);
  const settings = record.settings.border;

  if (settings.requireApproval !== false) {
    let app = null;
    await ctx.store.mutate(guild.id, (d) => {
      const state = borderState(d);
      app = state.applications[appId];
      if (!app || app.status !== 'collecting') return;
      app.status = 'pending';
      app.submittedAt = Date.now();
      app.updatedAt = Date.now();
      delete state.active[app.userId];
    });
    if (!app) return null;

    const reviewChannel = await getChannel(guild, settings.reviewChannelId || settings.logChannelId || settings.channelId);
    if (reviewChannel?.isTextBased?.()) {
      const sent = await reviewChannel.send(buildReviewPayload(guild, app)).catch(() => null);
      if (sent) {
        await ctx.store.mutate(guild.id, (d) => {
          const live = borderState(d).applications[appId];
          if (!live) return;
          live.reviewChannelId = reviewChannel.id;
          live.reviewMessageId = sent.id;
        });
      }
    }

    if (settings.dmDecision) {
      const user = await ctx.client.users.fetch(app.userId).catch(() => null);
      await user?.send({
        content: `Your border application in **${guild.name}** was submitted and is waiting for staff review.`,
      }).catch(() => {});
    }
    return app;
  }

  return finalizeApplication(ctx, guild, appId, 'approved', { moderator: null });
}

async function finalizeApplication(ctx, guild, appId, decision, { moderator = null, settings = null } = {}) {
  const record = ctx.store.ensure(guild.id);
  const borderSettings = settings || record.settings.border;
  const state = borderState(record);
  const existing = state.applications[appId];
  if (!existing) return { error: 'That border application no longer exists.' };
  if (existing.status === 'approved' || existing.status === 'denied') {
    return { error: `That application was already ${existing.status}.` };
  }
  if (!['collecting', 'pending'].includes(existing.status)) {
    return { error: `That application is ${existing.status} and cannot be decided.` };
  }

  const now = Date.now();
  const app = await ctx.store.mutate(guild.id, (d) => {
    const liveState = borderState(d);
    const live = liveState.applications[appId];
    if (!live) return null;
    live.status = decision;
    live.decidedAt = now;
    live.decidedBy = moderator?.id || null;
    live.updatedAt = now;
    delete liveState.active[live.userId];
    const cooldownHours = Math.max(0, Number(borderSettings.cooldownHours) || 0);
    if (cooldownHours > 0 && decision === 'denied') {
      liveState.cooldowns[live.userId] = now + cooldownHours * 3600000;
    } else if (decision === 'approved') {
      delete liveState.cooldowns[live.userId];
    }
    return live;
  });
  if (!app) return { error: 'That border application no longer exists.' };

  const member = await guild.members.fetch(app.userId).catch(() => null);
  if (member) {
    if (borderSettings.pendingRoleId && member.roles.cache.has(borderSettings.pendingRoleId)) {
      await member.roles.remove(borderSettings.pendingRoleId, `Border application ${decision}`).catch(() => {});
    }
    if (decision === 'approved' && borderSettings.approvedRoleId && !member.roles.cache.has(borderSettings.approvedRoleId)) {
      await member.roles.add(borderSettings.approvedRoleId, 'Border application approved').catch(() => {});
    }
  }

  const approved = decision === 'approved';
  const template = approved
    ? (borderSettings.approvedMessage || 'Welcome {user}, your border application was approved!')
    : (borderSettings.deniedMessage || 'Sorry {user}, your border application was denied.');
  const user = member?.user || (await ctx.client.users.fetch(app.userId).catch(() => null));
  const text = applyPlaceholders(template, { user, member, guild });

  const publicChannel = await getChannel(guild, borderSettings.channelId);
  if (publicChannel?.isTextBased?.()) {
    const payload = { content: text.slice(0, 2000), allowedMentions: { users: [app.userId] } };
    await publicChannel.send(payload).catch(() => {});
  }

  if (borderSettings.logChannelId) {
    const logChannel = await getChannel(guild, borderSettings.logChannelId);
    if (logChannel?.isTextBased?.()) {
      await logChannel.send(v2Message(card({
        title: `${approved ? '✅' : '❌'} Border application ${approved ? 'approved' : 'denied'}`,
        body: [
          `**Applicant:** ${user ? `${user} (${memberLabel(user)})` : `<@${app.userId}>`} \`${app.userId}\``,
          `**Moderator:** ${moderator ? `${moderator}` : 'System (auto)'}`,
          `**Application:** \`${app.id}\``,
          `**Decided:** <t:${Math.floor(now / 1000)}:F>`,
          `**Answers:** ${(app.answers || []).length}`,
          `\n${applicationBody(guild, app)}`,
        ].join('\n').slice(0, 4000),
        footer: `${guild.name} · border log`,
        accent: approved ? '#10B981' : '#EF4444',
      }))).catch(() => {});
    }
  }

  if (borderSettings.dmDecision && user) {
    await user.send({ content: text }).catch(() => {});
  }

  return { app, text };
}

async function startApplication(ctx, guild, user) {
  const record = ctx.store.ensure(guild.id);
  const settings = record.settings.border;
  const questions = parseBorderQuestions(settings.questions);
  if (!questions.length) return { error: 'No border questions are configured. Ask a server manager to set them in the dashboard.' };

  const member = await guild.members.fetch(user.id).catch(() => null);
  if (!member) return { error: 'Could not find your membership in this server.' };

  const maxPending = Math.max(1, Number(settings.maxPending) || 1);
  const cooldownHours = Math.max(0, Number(settings.cooldownHours) || 0);
  const now = Date.now();
  let result = null;

  await ctx.store.mutate(guild.id, (d) => {
    const state = borderState(d);
    const until = Number(state.cooldowns[user.id]) || 0;
    if (until > now) {
      result = { error: `You can apply again <t:${Math.floor(until / 1000)}:R>.` };
      return;
    }
    const applications = Object.values(state.applications);
    if (applications.some((app) => app.userId === user.id && app.status === 'collecting')) {
      result = { error: 'You already have a border application in progress. Finish it or type `cancel` in the question channel.' };
      return;
    }
    const open = applications.filter((app) => app.userId === user.id && ['collecting', 'pending'].includes(app.status));
    if (open.length >= maxPending) {
      result = { error: 'You already have the maximum number of open border applications.' };
      return;
    }
    state.counter = (Number(state.counter) || 0) + 1;
    const id = `border_${state.counter}`;
    const app = {
      id,
      userId: user.id,
      status: 'collecting',
      currentQuestionIndex: 0,
      questions: [],
      answers: [],
      createdAt: now,
      updatedAt: now,
      decidedAt: null,
      decidedBy: null,
      reviewChannelId: null,
      reviewMessageId: null,
    };
    state.applications[id] = app;
    state.active[user.id] = id;
    result = { app, settings: { ...d.settings.border } };
  });

  if (result?.error) return result;
  const { app } = result;

  if (settings.pendingRoleId && !member.roles.cache.has(settings.pendingRoleId)) {
    await member.roles.add(settings.pendingRoleId, 'Border application pending').catch((err) => {
      ctx.logger.debug(`Could not assign border pending role in ${guild.id}`, err);
    });
  }

  const asked = await sendQuestion(ctx, guild, app.id);
  if (!asked) {
    await cancelApplication(ctx, guild, app.id, { reason: 'Could not send questions' });
    return { error: 'Could not send the border question. Check that the border/question channels are configured and I can send messages there.' };
  }
  return { app, asked, channelId: asked.channel.id };
}

async function recordAnswer(ctx, guild, appId, answer, message) {
  const record = ctx.store.ensure(guild.id);
  const settings = record.settings.border;
  const questions = parseBorderQuestions(settings.questions);
  let status = null;

  await ctx.store.mutate(guild.id, (d) => {
    const live = borderState(d).applications[appId];
    if (!live || live.status !== 'collecting') return;
    const index = live.currentQuestionIndex || 0;
    const question = questions[index] || 'Question';
    live.answers ||= [];
    live.answers[index] = {
      question,
      answer: String(answer).slice(0, 1500),
      channelId: message.channelId,
      messageId: message.id,
      answeredAt: Date.now(),
    };
    live.updatedAt = Date.now();
    if (index + 1 >= questions.length) {
      status = 'complete';
    } else {
      live.currentQuestionIndex = index + 1;
      status = 'next';
    }
  });

  if (status === 'next') {
    await sendQuestion(ctx, guild, appId).catch((err) => ctx.logger.debug('Next border question failed', err));
  } else if (status === 'complete') {
    await completeCollecting(ctx, guild, appId).catch((err) => ctx.logger.warn(`Border application ${appId} completion failed`, err));
  }
  return status;
}

async function expireBorderApplications(ctx, guild) {
  const record = ctx.store.ensure(guild.id);
  const settings = record.settings.border;
  const now = Date.now();
  const cutoff = now - COLLECTING_TTL_MS;
  const stale = [];
  await ctx.store.mutate(guild.id, (d) => {
    const state = borderState(d);
    for (const app of Object.values(state.applications)) {
      if (app.status === 'collecting' && (app.updatedAt || app.createdAt || 0) < cutoff) {
        app.status = 'cancelled';
        app.cancelReason = 'Expired';
        app.updatedAt = now;
        if (state.active[app.userId] === app.id) delete state.active[app.userId];
        stale.push(app);
      }
    }
    for (const [userId, until] of Object.entries(state.cooldowns)) {
      if (!until || until <= now) delete state.cooldowns[userId];
    }
    for (const [id, app] of Object.entries(state.applications)) {
      if (['approved', 'denied', 'cancelled'].includes(app.status) && app.updatedAt && app.updatedAt < now - DECIDED_RETENTION_MS) {
        delete state.applications[id];
      }
    }
  });
  for (const app of stale) {
    if (!settings.pendingRoleId) continue;
    const member = await guild.members.fetch(app.userId).catch(() => null);
    if (member?.roles?.cache?.has(settings.pendingRoleId)) {
      await member.roles.remove(settings.pendingRoleId, 'Border application expired').catch(() => {});
    }
  }
}

function isBorderStaff(interaction, member, settings) {
  const perms = interaction.memberPermissions;
  if (perms?.has?.(PermissionFlagsBits.ManageMessages) || perms?.has?.(PermissionFlagsBits.Administrator)) return true;
  return (settings.staffRoleIds || []).some((id) => member?.roles?.cache?.has(id));
}

export default {
  key: 'border',
  events: {
    async messageCreate(ctx, message) {
      if (!message.inGuild() || message.author?.bot || message.system) return;
      const guild = message.guild;
      const record = ctx.store.ensure(guild.id);
      const settings = record.settings.border;
      if (!settings?.channelId) return;
      const state = borderState(record);
      const appId = state.active?.[message.author.id];
      if (!appId) return;
      const app = state.applications?.[appId];
      if (!app || app.status !== 'collecting') return;

      const questions = parseBorderQuestions(settings.questions);
      const index = app.currentQuestionIndex || 0;
      const expectedChannel = borderQuestionChannel(settings, index);
      if (expectedChannel && message.channelId !== expectedChannel) return;

      const answer = String(message.content || '').trim();
      if (!answer) return;

      if (/^(cancel|stop)$/i.test(answer)) {
        await cancelApplication(ctx, guild, appId, { reason: 'Cancelled by applicant', notify: false });
        const channel = message.channel;
        if (channel?.isTextBased?.()) {
          await channel.send({ content: `<@${message.author.id}> your border application was cancelled.`, allowedMentions: { users: [message.author.id] } }).catch(() => {});
        }
        return;
      }

      await message.react('✅').catch(() => {});
      await recordAnswer(ctx, guild, appId, answer, message);
    },
  },
  interactions: {
    async 'border:apply'(ctx, interaction) {
      if (!interaction.guild) return replyError(interaction, 'Border applications only work inside a server.');
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const settings = ctx.store.ensure(interaction.guild.id).settings.border;
      const record = ctx.store.ensure(interaction.guild.id);
      const state = borderState(record);
      const existingId = state.active?.[interaction.user.id];
      if (existingId) {
        return interaction.editReply({ content: '❌ You already have a border application in progress. Answer the current question or type `cancel` in the question channel.' });
      }
      const result = await startApplication(ctx, interaction.guild, interaction.user).catch((err) => ({ error: err.message }));
      if (result.error) return interaction.editReply({ content: `❌ ${result.error}` });
      const settingsNow = ctx.store.ensure(interaction.guild.id).settings.border;
      return interaction.editReply({
        content: `🛂 Border application started. Answer the questions in ${result.channelId ? `<#${result.channelId}>` : 'the border channel'}.${settingsNow.pendingRoleId ? ' You have the pending role until staff decide.' : ''}`,
      });
    },
    async 'border:decide'(ctx, interaction) {
      if (!interaction.guild) return replyError(interaction, 'Border decisions only work inside a server.');
      const parts = String(interaction.customId).split(':');
      const appId = parts[2];
      const decisionRaw = parts[3];
      const record = ctx.store.ensure(interaction.guild.id);
      const settings = record.settings.border;
      const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
      if (!isBorderStaff(interaction, member, settings)) {
        return replyError(interaction, 'Only border staff can approve or deny applications.');
      }
      if (!appId || !['approve', 'deny'].includes(decisionRaw)) {
        return replyError(interaction, 'That border decision is not valid.');
      }
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const decision = decisionRaw === 'approve' ? 'approved' : 'denied';
      const result = await finalizeApplication(ctx, interaction.guild, appId, decision, {
        moderator: interaction.user,
        settings,
      }).catch((err) => ({ error: err.message }));
      if (result.error) return interaction.editReply({ content: `❌ ${result.error}` });

      if (interaction.message) {
        await interaction.message.edit(buildDecidedPayload(interaction.guild, result.app)).catch(() => {});
      }
      return interaction.editReply({ content: `✅ Border application \`${appId}\` ${decision}.` });
    },
  },
  crons: [
    {
      name: 'border-expiry',
      schedule: '*/10 * * * *',
      handler: async (ctx, guild) => expireBorderApplications(ctx, guild),
    },
  ],
  commands: [
    defineCommand({
      name: 'border',
      description: 'Border entry panel, application review and configuration status',
      category: 'Welcome & Community',
      feature: 'border',
      permission: 'mod',
      options: (b) => b
        .addSubcommand((s) => s.setName('panel').setDescription('Post the border entry panel')
          .addChannelOption((o) => o.setName('channel').setDescription('Channel to post the panel in (defaults to the configured border channel)')))
        .addSubcommand((s) => s.setName('status').setDescription('Show the border configuration and open applications'))
        .addSubcommand((s) => s.setName('applications').setDescription('List recent border applications')
          .addStringOption((o) => o.setName('status').setDescription('Filter by status').addChoices(
            { name: 'Collecting', value: 'collecting' },
            { name: 'Pending review', value: 'pending' },
            { name: 'Approved', value: 'approved' },
            { name: 'Denied', value: 'denied' },
            { name: 'Cancelled', value: 'cancelled' },
          )))
        .addSubcommand((s) => s.setName('cancel').setDescription('Cancel your open border application')),
      async run(ctx, interaction) {
        const sub = interaction.options.getSubcommand();
        const record = ctx.store.ensure(interaction.guildId);
        const settings = record.settings.border;
        const state = borderState(record);

        if (sub === 'status') {
          const applications = Object.values(state.applications);
          const count = (status) => applications.filter((app) => app.status === status).length;
          return interaction.reply(v2Message(card({
            title: '🛂 Border entry',
            body: [
              `**Border channel:** ${settings.channelId ? `<#${settings.channelId}>` : 'not set'}`,
              `**Review channel:** ${settings.reviewChannelId ? `<#${settings.reviewChannelId}>` : 'not set'}`,
              `**Question channels:** ${(settings.questionChannelIds || []).map((id) => `<#${id}>`).join(', ') || 'fallback to border channel'}`,
              `**Questions:** ${parseBorderQuestions(settings.questions).length}`,
              `**Staff roles:** ${(settings.staffRoleIds || []).map((id) => `<@&${id}>`).join(', ') || 'Manage Messages'}`,
              `**Approved role:** ${settings.approvedRoleId ? `<@&${settings.approvedRoleId}>` : 'not set'}`,
              `**Require approval:** ${settings.requireApproval !== false ? 'yes' : 'no (auto-approve)'}`,
              `**Open:** ${count('collecting')} collecting · ${count('pending')} pending · ${count('approved')} approved · ${count('denied')} denied`,
            ].join('\n'),
            footer: 'Everything is configurable from the dashboard.',
            accent: '#0EA5E9',
          }), { ephemeral: true }));
        }

        if (sub === 'applications') {
          const filter = interaction.options.getString('status');
          const apps = Object.values(state.applications)
            .filter((app) => !filter || app.status === filter)
            .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
            .slice(0, 15);
          const payload = v2Message(card({
            title: '🛂 Border applications',
            body: apps.length
              ? apps.map((app) => `\`${app.id}\` · <@${app.userId}> · **${app.status}** · ${app.answers?.length || 0} answer(s) · <t:${Math.floor((app.updatedAt || app.createdAt) / 1000)}:R>`).join('\n')
              : 'No border applications match that filter.',
            accent: '#0EA5E9',
          }), { ephemeral: true });
          return interaction.reply(payload);
        }

        if (sub === 'cancel') {
          await interaction.deferReply({ flags: MessageFlags.Ephemeral });
          const appId = state.active?.[interaction.user.id];
          if (!appId) return interaction.editReply({ content: '❌ You have no border application in progress.' });
          const cancelled = await cancelApplication(ctx, interaction.guild, appId, { reason: 'Cancelled by applicant' });
          return interaction.editReply({ content: cancelled ? '✅ Your border application was cancelled.' : '❌ You have no open border application.' });
        }

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        try {
          const channel = interaction.options.getChannel('channel');
          const sent = await postBorderPanel(ctx, interaction.guild, settings, { channelId: channel?.id || null });
          return interaction.editReply({ content: `✅ Border entry panel posted in <#${sent.channelId}>.` });
        } catch (error) {
          return interaction.editReply({ content: `❌ ${error.message}` });
        }
      },
    }),
  ],
};
