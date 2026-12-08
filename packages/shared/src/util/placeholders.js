const XML_ESCAPES = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
};

export function escapeXml(value = '') {
  return String(value).replace(/[&<>"']/g, (c) => XML_ESCAPES[c]);
}

export function applyPlaceholders(template = '', ctx = {}) {
  const {
    user, member, guild, inviter, target, count, extra = {},
  } = ctx;
  const values = {
    user: user ? `<@${user.id}>` : '',
    username: member?.displayName || user?.username || 'member',
    tag: user?.tag || user?.username || '',
    server: guild?.name || 'the server',
    membercount: guild?.memberCount ?? count ?? '',
    count: count ?? guild?.memberCount ?? '',
    inviter: inviter ? `<@${inviter.id}>` : 'unknown',
    inviterName: inviter?.user?.username || inviter?.username || 'unknown',
    target: target ? `<@${target.id}>` : '',
    level: extra.level ?? '',
    channel: extra.channel ? `<#${extra.channel.id}>` : '',
    ...extra,
  };
  return String(template).replace(/\{(\w+)\}/g, (match, key) => (
    values[key] !== undefined && values[key] !== null ? String(values[key]) : match
  ));
}
