import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import { isAppealableAction } from '@orbit/shared';
import { baseEmbed, truncate } from '../core/embeds.js';

const ACTION_SETTINGS = {
  warn: 'dmWarn',
  timeout: 'dmTimeout',
  kick: 'dmKick',
  ban: 'dmBan',
  unban: 'dmUnban',
};

const ACTION_TITLES = {
  warn: 'You received a warning',
  timeout: 'You were timed out',
  kick: 'You were removed from the server',
  ban: 'You were banned',
  unban: 'Your ban was removed',
};

function durationText(ms) {
  if (!ms) return null;
  const minutes = Math.max(1, Math.round(ms / 60000));
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'}`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} hour${hours === 1 ? '' : 's'}`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? '' : 's'}`;
}

/**
 * Owns moderation DMs once enabled. Listens for the `orbit:modAction` event
 * emitted by createCase(), so every manual warning/timeout/kick/ban is covered
 * without touching the individual commands.
 */
export default {
  key: 'modDm',
  events: {
    async 'orbit:modAction'(ctx, payload = {}) {
      const { guildId, entry } = payload;
      if (!entry?.userId || payload.notify === false) return;
      const settingKey = ACTION_SETTINGS[entry.action];
      if (!settingKey) return;

      const record = ctx.store.ensure(guildId);
      const settings = record.settings.modDm || {};
      if (settings[settingKey] === false) return;

      const guild = ctx.client.guilds.cache.get(guildId);
      const user = await ctx.client.users.fetch(entry.userId).catch(() => null)
        || guild?.members?.cache?.get(entry.userId)?.user
        || null;
      if (!user?.send) return;

      const embed = baseEmbed(entry.action === 'unban' ? 'success' : 'warn')
        .setTitle(`${ACTION_TITLES[entry.action] || `Moderation action: ${entry.action}`} · ${guild?.name || 'Discord'}`)
        .setDescription(
          `**Reason:** ${truncate(entry.reason || 'No reason provided', 1000)}\n\n`
          + '**Case:** #' + (entry.number || '—'),
        )
        .setFooter({ text: 'Orbit · moderation notice' });

      const duration = durationText(payload.durationMs || (
        entry.expiresAt ? Math.max(0, entry.expiresAt - entry.createdAt) : null
      ));
      if (duration) embed.addFields({ name: 'Duration', value: duration, inline: true });
      const icon = guild?.iconURL?.({ size: 128 });
      if (icon) embed.setThumbnail(icon);

      const components = [];
      const appealsRecord = record.features.appeals !== false;
      const appealable = isAppealableAction(entry.action, record.settings.appeals || {});
      if (settings.includeAppealLink !== false && appealsRecord && appealable && ctx.config?.dashboardUrl) {
        const url = `${ctx.config.dashboardUrl}/appeal/${guildId}?case=${encodeURIComponent(entry.id)}`;
        embed.addFields({
          name: 'Think this was a mistake?',
          value: `You can ask staff to review this decision.\n[Open the appeals page](${url})`,
        });
        components.push(new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setStyle(ButtonStyle.Link)
            .setURL(url)
            .setLabel('Appeal this decision')
            .setEmoji('⚖️'),
        ));
      }

      const content = String(settings.extraNote || '').trim().slice(0, 500) || undefined;
      await user.send({
        content,
        embeds: [embed],
        components,
      }).catch((error) => {
        ctx.logger.debug(`modDm: could not DM ${entry.userId} for case ${entry.id}: ${error?.message || error}`);
      });
    },
  },
};
