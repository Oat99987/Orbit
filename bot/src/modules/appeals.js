import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags,
} from 'discord.js';
import {
  appealActionLabel, appealStatusLabel, appealStatusTone, isOpenAppeal,
} from '@orbit/shared';
import { defineCommand } from '../core/commands.js';
import { baseEmbed, truncate } from '../core/embeds.js';
import { hasPermission } from '../core/permissions.js';
import { getChannel } from '../utils/discord.js';
import { replyError, replySuccess } from '../utils/responses.js';

const MAX_RESPONSE = 1000;

function ensureAppeals(data) {
  if (!data.appeals || typeof data.appeals !== 'object') data.appeals = { items: {}, counter: 0 };
  if (!data.appeals.items || typeof data.appeals.items !== 'object') data.appeals.items = {};
  if (!Number.isFinite(data.appeals.counter)) data.appeals.counter = Object.keys(data.appeals.items).length;
  return data.appeals;
}

function appealNumber(input) {
  return String(input || '').trim().replace(/^#/, '').replace(/^appeal-?/i, '');
}

function findAppeal(guildData, input) {
  const appeals = ensureAppeals(guildData);
  const raw = String(input || '').trim();
  return appeals.items[raw]
    || Object.values(appeals.items).find((appeal) => (
      String(appeal.id) === raw
      || String(appeal.number) === appealNumber(raw)
    ))
    || null;
}

function canReview(ctx, interaction) {
  if (hasPermission(ctx, interaction, 'mod')) return true;
  const roleId = ctx.store.ensure(interaction.guildId).settings.appeals?.reviewRoleId;
  return Boolean(roleId && interaction.member?.roles?.cache?.has?.(roleId));
}

function reviewChannelId(record) {
  return record.settings.appeals?.reviewChannelId
    || record.settings.moderation?.caseLogChannelId
    || record.settings.cases?.caseLogChannelId
    || null;
}

async function sendTo(ctx, guild, channelId, payload) {
  if (!channelId) return null;
  const channel = await getChannel(guild, channelId);
  if (!channel?.isTextBased?.()) return null;
  return channel.send(payload).catch(() => null);
}

function panelUrl(ctx, guildId) {
  return `${ctx.config.dashboardUrl}/dashboard/${guildId}/f/appeals`;
}

function appealEmbed(guild, appeal) {
  const embed = baseEmbed(appealStatusTone(appeal.status))
    .setTitle(`⚖️ Appeal #${appeal.number} · ${appealActionLabel(appeal.action)}`)
    .addFields(
      { name: 'Member', value: `<@${appeal.userId}> \`${appeal.userId}\``, inline: true },
      { name: 'Case', value: `#${appeal.caseNumber || '—'}`, inline: true },
      { name: 'Status', value: appealStatusLabel(appeal.status), inline: true },
      { name: 'Original reason', value: truncate(appeal.caseReason || 'No reason recorded', 1024) },
      { name: 'Their appeal', value: truncate(appeal.text || 'No message provided', 1024) },
    )
    .setFooter({ text: `${appeal.id} · submitted ${new Date(appeal.createdAt || Date.now()).toLocaleString()}` });
  if (appeal.response) embed.addFields({ name: 'Staff response', value: truncate(appeal.response, 1024) });
  if (guild?.name) embed.setAuthor({ name: guild.name });
  return embed;
}

async function announceReview(ctx, guild, appeal) {
  const record = ctx.store.ensure(guild.id);
  const settings = record.settings.appeals || {};
  const components = [];
  if (ctx.config.dashboardUrl) {
    components.push(new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setStyle(ButtonStyle.Link)
        .setURL(panelUrl(ctx, guild.id))
        .setLabel('Review appeals')
        .setEmoji('⚖️'),
    ));
  }
  const roleId = settings.reviewRoleId;
  await sendTo(ctx, guild, reviewChannelId(record), {
    content: roleId ? `<@&${roleId}> a new appeal needs review.` : undefined,
    embeds: [appealEmbed(guild, appeal)],
    components,
    allowedMentions: roleId ? { roles: [roleId] } : undefined,
  });
}

async function announceDecision(ctx, guild, appeal) {
  const record = ctx.store.ensure(guild.id);
  const settings = record.settings.appeals || {};
  const embed = appealEmbed(guild, appeal);
  const channelId = settings.decisionLogChannelId || reviewChannelId(record);
  await sendTo(ctx, guild, channelId, { embeds: [embed] });
}

async function dmDecision(ctx, guild, appeal, settings) {
  if (settings.dmDecisions === false) return;
  const user = await ctx.client.users.fetch(appeal.userId).catch(() => null);
  if (!user?.send) return;
  const approved = appeal.decision === 'approved';
  const embed = baseEmbed(approved ? 'success' : 'error')
    .setTitle(approved
      ? `Your appeal #${appeal.number} was approved`
      : `Your appeal #${appeal.number} was ${appealStatusLabel(appeal.decision).toLowerCase()}`)
    .setDescription(
      `**Server:** ${guild.name}\n**Action:** ${appealActionLabel(appeal.action)}\n**Case:** #${appeal.caseNumber || '—'}\n\n`
      + (appeal.response ? `**Staff response:** ${truncate(appeal.response, 900)}` : 'Staff reviewed your appeal.'),
    )
    .setFooter({ text: appeal.unbanned ? 'Your ban has been removed.' : 'Orbit · appeals' });
  await user.send({ embeds: [embed] }).catch(() => {});
}

/**
 * Apply a review decision. Shared by the slash command, reviews queued from the
 * dashboard, and any future component handlers.
 */
export async function decideAppeal(ctx, guild, appealRef, decision, { by = null, response = '' } = {}) {
  const wanted = decision === 'approved' ? 'approved' : 'denied';
  const outcome = await ctx.store.mutate(guild.id, (data) => {
    const appeals = ensureAppeals(data.data);
    const appeal = findAppeal(data.data, appealRef);
    if (!appeal) return { error: 'That appeal no longer exists.' };
    if (!isOpenAppeal(appeal)) {
      return { error: `Appeal #${appeal.number} is already ${appealStatusLabel(appeal.status).toLowerCase()}.` };
    }
    appeal.status = wanted;
    appeal.decision = wanted;
    appeal.response = String(response || '').slice(0, MAX_RESPONSE);
    appeal.decidedAt = Date.now();
    appeal.decidedBy = by || null;
    appeal.updatedAt = appeal.decidedAt;
    return { appeal, settings: data.settings.appeals || {} };
  });

  if (outcome?.error) return outcome;

  const { appeal, settings } = outcome;
  if (wanted === 'approved' && appeal.action === 'ban' && settings.autoUnbanOnApprove !== false) {
    const unbanned = await guild.members.unban(appeal.userId, `Appeal #${appeal.number} approved`).then(() => true).catch(() => false);
    if (unbanned) {
      appeal.unbanned = true;
      await ctx.store.mutate(guild.id, (data) => {
        const live = findAppeal(data.data, appeal.id);
        if (live) live.unbanned = true;
      }).catch(() => {});
    }
  }

  await dmDecision(ctx, guild, appeal, settings);
  await announceDecision(ctx, guild, appeal);
  return { appeal };
}

export default {
  key: 'appeals',
  crons: [
    {
      name: 'appeal-auto-close',
      schedule: '30 3 * * *',
      async handler(ctx, guild) {
        const record = ctx.store.ensure(guild.id);
        const settings = record.settings.appeals || {};
        const days = Math.max(0, Number(settings.autoCloseDays) || 0);
        if (!days) return;
        const cutoff = Date.now() - days * 86400000;
        const closed = await ctx.store.mutate(guild.id, (data) => {
          const appeals = ensureAppeals(data.data);
          const items = [];
          for (const appeal of Object.values(appeals.items)) {
            if (!isOpenAppeal(appeal) || (appeal.createdAt || 0) > cutoff) continue;
            appeal.status = 'expired';
            appeal.decision = 'expired';
            appeal.decidedAt = Date.now();
            appeal.response = `Closed automatically after ${days} day(s) without a decision.`;
            appeal.updatedAt = appeal.decidedAt;
            items.push(appeal);
          }
          return items;
        }).catch(() => []);
        for (const appeal of closed || []) {
          await dmDecision(ctx, guild, appeal, settings);
          await announceDecision(ctx, guild, appeal);
        }
      },
    },
  ],

  jobs: {
    async appeal_review(ctx, job, guild) {
      const appeal = findAppeal(ctx.store.ensure(guild.id).data, job.payload?.appealId);
      if (!appeal || !isOpenAppeal(appeal)) return;
      await announceReview(ctx, guild, appeal);
    },

    async appeal_decision(ctx, job, guild) {
      const payload = job.payload || {};
      const outcome = await decideAppeal(ctx, guild, payload.appealId, payload.decision, {
        by: payload.by || null,
        response: payload.response || '',
      });
      if (outcome?.error) throw new Error(outcome.error);
    },
  },

  commands: [
    defineCommand({
      name: 'appeal',
      description: 'Check your appeals, or review and decide member appeals as staff',
      category: 'Moderation',
      feature: 'appeals',
      cooldown: 3,
      options: (b) => b
        .addSubcommand((s) => s.setName('status').setDescription('See your own appeals and their outcomes'))
        .addSubcommand((s) => s.setName('list').setDescription('List appeals for staff (staff only)')
          .addStringOption((o) => o.setName('status').setDescription('Which appeals to show')
            .addChoices(
              { name: 'Pending', value: 'pending' },
              { name: 'Approved', value: 'approved' },
              { name: 'Denied', value: 'denied' },
              { name: 'Expired', value: 'expired' },
            )))
        .addSubcommand((s) => s.setName('view').setDescription('Read one appeal (staff only)')
          .addStringOption((o) => o.setName('appeal').setDescription('Appeal number, e.g. 3').setRequired(true).setAutocomplete(true)))
        .addSubcommand((s) => s.setName('approve').setDescription('Approve an appeal (staff only)')
          .addStringOption((o) => o.setName('appeal').setDescription('Appeal number, e.g. 3').setRequired(true).setAutocomplete(true))
          .addStringOption((o) => o.setName('response').setDescription('Message sent to the member').setMaxLength(1000)))
        .addSubcommand((s) => s.setName('deny').setDescription('Deny an appeal (staff only)')
          .addStringOption((o) => o.setName('appeal').setDescription('Appeal number, e.g. 3').setRequired(true).setAutocomplete(true))
          .addStringOption((o) => o.setName('response').setDescription('Message sent to the member').setMaxLength(1000))),
      async autocomplete(ctx, interaction) {
        if (!canReview(ctx, interaction)) return [];
        const focused = interaction.options.getFocused(true);
        const needle = String(focused.value || '').replace(/^#/, '').toLowerCase();
        const data = ctx.store.ensure(interaction.guildId).data;
        return Object.values(ensureAppeals(data).items)
          .filter((appeal) => isOpenAppeal(appeal))
          .filter((appeal) => !needle || String(appeal.number).includes(needle) || String(appeal.userId).includes(needle))
          .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
          .slice(0, 25)
          .map((appeal) => ({
            name: `#${appeal.number} · ${appealActionLabel(appeal.action)} · ${appeal.userId}`,
            value: String(appeal.number),
          }));
      },
      async run(ctx, interaction) {
        const sub = interaction.options.getSubcommand();
        const guild = interaction.guild;
        const data = ctx.store.ensure(interaction.guildId).data;
        const appeals = ensureAppeals(data);

        if (sub === 'status') {
          const mine = Object.values(appeals.items)
            .filter((appeal) => appeal.userId === interaction.user.id)
            .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
            .slice(0, 10);
          const embed = baseEmbed('cyan')
            .setTitle(`⚖️ Your appeals · ${guild.name}`)
            .setFooter({ text: `${ctx.config.dashboardUrl}/appeal/${guild.id}` });
          if (!mine.length) {
            embed.setDescription('You have not submitted any appeals. Use the appeals page link in the footer if you need to appeal a moderation decision.');
          } else {
            embed.setDescription(mine.map((appeal) => (
              `**#${appeal.number}** · ${appealActionLabel(appeal.action)} · ${appealStatusLabel(appeal.status)}\n`
              + `> ${truncate(appeal.text || 'No message', 120)}`
            )).join('\n\n'));
          }
          return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
        }

        if (!canReview(ctx, interaction)) {
          return replyError(interaction, 'You need staff permissions to review appeals.');
        }

        if (sub === 'list') {
          const wanted = interaction.options.getString('status') || 'pending';
          const rows = Object.values(appeals.items)
            .filter((appeal) => appeal.status === wanted)
            .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
            .slice(0, 15);
          if (!rows.length) return replySuccess(interaction, `No **${wanted}** appeals right now.`);
          const embed = baseEmbed(wanted === 'pending' ? 'warn' : 'neutral')
            .setTitle(`⚖️ ${appealStatusLabel(wanted)} appeals`)
            .setDescription(rows.map((appeal) => (
              `**#${appeal.number}** · <@${appeal.userId}> · ${appealActionLabel(appeal.action)} · ${new Date(appeal.createdAt || Date.now()).toLocaleDateString()}`
            )).join('\n'))
            .setFooter({ text: `${rows.length} shown · /appeal view <number>` });
          return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
        }

        const ref = interaction.options.getString('appeal', true);
        const appeal = findAppeal(data, ref);
        if (!appeal) return replyError(interaction, `No appeal found for **${ref}**.`);

        if (sub === 'view') {
          return interaction.reply({ embeds: [appealEmbed(guild, appeal)], flags: MessageFlags.Ephemeral });
        }

        if (sub === 'approve' || sub === 'deny') {
          const decision = sub === 'approve' ? 'approved' : 'denied';
          const response = interaction.options.getString('response') || '';
          const result = await decideAppeal(ctx, guild, appeal.id, decision, {
            by: interaction.user.id,
            response,
          });
          if (result?.error) return replyError(interaction, result.error);
          return replySuccess(
            interaction,
            `Appeal #${result.appeal.number} ${decision}. ${result.appeal.unbanned ? 'The member was unbanned. ' : ''}The member has been notified.`,
          );
        }

        return replyError(interaction, 'Unknown appeal subcommand.');
      },
    }),
  ],
};
