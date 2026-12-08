export async function getChannel(guild, channelId) {
  if (!channelId) return null;
  return guild.channels.cache.get(channelId)
    || (await guild.channels.fetch(channelId).catch(() => null));
}

export async function getMember(guild, userId) {
  if (!userId) return null;
  return guild.members.cache.get(userId)
    || (await guild.members.fetch(userId).catch(() => null));
}

export async function sendToChannel(guild, channelId, payload) {
  const channel = await getChannel(guild, channelId);
  if (!channel?.isTextBased?.()) return null;
  return channel.send(payload).catch(() => null);
}

export function displayName(member, user) {
  return member?.displayName || user?.globalName || user?.username || 'member';
}

export async function dmUser(user, payload) {
  return user?.send(payload).catch(() => null);
}
