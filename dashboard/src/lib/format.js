export function formatNumber(value) {
  const number = Number(value) || 0;
  return number.toLocaleString('en-US');
}

export function compactNumber(value) {
  const number = Number(value) || 0;
  return Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(number);
}

export function relativeTime(ts) {
  if (!ts) return 'never';
  const diff = Date.now() - Number(ts);
  const future = diff < 0;
  const abs = Math.abs(diff);
  const units = [
    ['year', 31536000000],
    ['month', 2592000000],
    ['day', 86400000],
    ['hour', 3600000],
    ['minute', 60000],
  ];
  for (const [unit, size] of units) {
    if (abs >= size) {
      const amount = Math.round(abs / size);
      return future ? `in ${amount} ${unit}${amount === 1 ? '' : 's'}` : `${amount} ${unit}${amount === 1 ? '' : 's'} ago`;
    }
  }
  return future ? 'in a moment' : 'just now';
}

export function formatDate(ts) {
  if (!ts) return '—';
  return new Date(Number(ts)).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function formatDateTime(ts) {
  if (!ts) return '—';
  return new Date(Number(ts)).toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function initials(name) {
  return String(name || '?')
    .replace(/[^\p{L}\p{N} ]/gu, '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('') || '?';
}

export function discordAvatarUrl(user, size = 64) {
  if (!user?.id) return null;
  if (user.avatar) {
    return `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.${user.avatar.startsWith('a_') ? 'gif' : 'png'}?size=${size}`;
  }
  const index = Number((BigInt(user.id) >> 22n) % 6n);
  return `https://cdn.discordapp.com/embed/avatars/${index}.png`;
}

export function discordGuildIconUrl(guild, size = 64) {
  if (!guild?.id || !guild.icon) return null;
  return `https://cdn.discordapp.com/icons/${guild.id}/${guild.icon}.${guild.icon.startsWith('a_') ? 'gif' : 'png'}?size=${size}`;
}

/** Turn a Discord colour integer into #RRGGBB, with a fallback. */
export function roleColor(value, fallback = '#94A3B8') {
  if (!value) return fallback;
  return `#${Number(value).toString(16).padStart(6, '0')}`;
}

export function classNames(...values) {
  return values.filter(Boolean).join(' ');
}
