import { getChannel } from './discord.js';

/**
 * Post an embed to a per-event logging channel. `kind` is a key in
 * `guild.settings.logging`, e.g. messageChannelId, memberChannelId, modChannelId.
 */
export async function logEvent(ctx, guild, kind, embed) {
  if (!guild || !ctx.store.isEnabled(guild.id, 'logging')) return;
  const settings = ctx.store.ensure(guild.id).settings.logging || {};
  const channelId = settings[kind];
  if (!channelId) return;
  const channel = await getChannel(guild, channelId);
  if (!channel?.isTextBased?.()) return;
  await channel.send({ embeds: [embed] }).catch(() => {});
}

export async function sendLogEmbed(ctx, guild, channelId, embed) {
  if (!channelId) return;
  const channel = await getChannel(guild, channelId);
  if (!channel?.isTextBased?.()) return;
  await channel.send({ embeds: [embed] }).catch(() => {});
}
