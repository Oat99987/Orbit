import { baseEmbed, addFields } from '../core/embeds.js';
import { getChannel } from './discord.js';

/**
 * Create a moderation case, DM the target and post it to the case log.
 * Shared by manual moderation, auto-mod, security and ticket actions.
 */
export async function createCase(ctx, guild, {
  user,
  moderator,
  action,
  reason = 'No reason provided',
  durationMs = null,
  dm = null,
  metadata = {},
} = {}) {
  const entry = await ctx.store.mutate(guild.id, (data) => {
    data.counters.cases = (data.counters.cases || 0) + 1;
    const number = data.counters.cases;
    const record = {
      id: `case-${number}`,
      number,
      userId: user?.id || null,
      moderatorId: moderator?.id || null,
      action,
      reason,
      createdAt: Date.now(),
      expiresAt: durationMs ? Date.now() + durationMs : null,
      active: true,
      metadata,
    };
    data.data.cases[record.id] = record;
    return record;
  });

  const settings = ctx.store.ensure(guild.id).settings;
  // When the Moderation DMs module is on it owns the notification, because it
  // can include the appeal link and per-action toggles. Explicit `dm: false`
  // (purge, locks, automod, security) suppresses the old built-in notice too.
  const modDmEnabled = ctx.store.isEnabled(guild.id, 'modDm');
  const shouldDm = dm === null ? (modDmEnabled || settings.moderation?.dmOnAction !== false) : dm;
  const builtInDm = dm === null ? (!modDmEnabled && settings.moderation?.dmOnAction !== false) : dm;
  if (builtInDm && user?.send) {
    const dmEmbed = baseEmbed('warn')
      .setTitle(`You received a ${action} in ${guild.name}`)
      .setDescription(`**Reason:** ${reason}`)
      .setFooter({ text: `Case #${entry.number}` });
    if (durationMs) dmEmbed.addFields({ name: 'Duration', value: `${Math.round(durationMs / 60000)} minute(s)` });
    await user.send({ embeds: [dmEmbed] }).catch(() => {});
  }

  const logChannelId = settings.moderation?.caseLogChannelId
    || settings.cases?.caseLogChannelId
    || settings.logging?.modChannelId;
  const channel = await getChannel(guild, logChannelId);
  if (channel?.isTextBased?.()) {
    const embed = baseEmbed('error')
      .setTitle(`Case #${entry.number} · ${action.toUpperCase()}`)
      .setThumbnail(user?.displayAvatarURL?.({ size: 128 }) || null);
    addFields(embed, [
      { name: 'Member', value: user ? `${user} \`${user.id}\`` : 'Unknown', inline: true },
      { name: 'Moderator', value: moderator ? `${moderator} \`${moderator.id}\`` : 'System', inline: true },
      { name: 'Reason', value: reason },
      { name: 'Case ID', value: `\`${entry.id}\``, inline: true },
    ]);
    await channel.send({ embeds: [embed] }).catch(() => {});
  }

  ctx.client.emit('orbit:modAction', {
    guildId: guild.id,
    entry,
    moderatorId: moderator?.id || null,
    durationMs,
    // Unbans pass `dm: false` because the old built-in notice made no sense for
    // them, but the Moderation DMs module has its own opt-in `dmUnban` toggle.
    notify: dm === false ? entry.action === 'unban' : shouldDm,
  });
  return entry;
}

export function caseEmbed(entry, guild) {
  const embed = baseEmbed('neutral')
    .setTitle(`Case #${entry.number} · ${String(entry.action).toUpperCase()}`)
    .addFields(
      { name: 'User', value: entry.userId ? `<@${entry.userId}> (\`${entry.userId}\`)` : 'Unknown', inline: true },
      { name: 'Moderator', value: entry.moderatorId ? `<@${entry.moderatorId}>` : 'System', inline: true },
      { name: 'When', value: `<t:${Math.floor(entry.createdAt / 1000)}:F>`, inline: true },
      { name: 'Reason', value: String(entry.reason || 'No reason').slice(0, 1024) },
    )
    .setFooter({ text: `${entry.id}${entry.active === false ? ' · inactive' : ''}` });
  if (guild) embed.setAuthor({ name: guild.name });
  return embed;
}
