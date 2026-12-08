import { EmbedBuilder } from 'discord.js';

export const COLORS = {
  cyan: 0x22d3ee,
  success: 0x10b981,
  error: 0xef4444,
  warn: 0xf59e0b,
  neutral: 0x64748b,
};

/**
 * Accept a named palette colour (`success`, `cyan`, …), a `#RRGGBB`/`#RGB`
 * hex string, or a numeric colour and return a value Discord can serialise.
 */
export function resolveColor(value, fallback = COLORS.cyan) {
  if (value == null) return fallback;
  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
  const text = String(value).trim().toLowerCase();
  if (COLORS[text] != null) return COLORS[text];
  const hex = text.startsWith('#') ? text.slice(1) : text;
  if (/^[0-9a-f]{6}$/.test(hex)) return parseInt(hex, 16);
  if (/^[0-9a-f]{3}$/.test(hex)) {
    return parseInt(hex.split('').map((char) => char + char).join(''), 16);
  }
  return fallback;
}

export function baseEmbed(color = 'cyan') {
  return new EmbedBuilder()
    .setColor(resolveColor(color))
    .setTimestamp();
}

export function successEmbed(title, description) {
  return baseEmbed('success').setTitle(`✅ ${title}`).setDescription(description || null);
}

export function errorEmbed(title, description) {
  return baseEmbed('error').setTitle(`❌ ${title}`).setDescription(description || null);
}

export function warnEmbed(title, description) {
  return baseEmbed('warn').setTitle(`⚠️ ${title}`).setDescription(description || null);
}

/** Discord caps field values at 1024 and embeds at 25 fields. */
export function addFields(embed, fields = []) {
  const safe = fields
    .filter((f) => f && f.name && f.value)
    .slice(0, 25)
    .map((f) => ({ name: String(f.name).slice(0, 256), value: String(f.value).slice(0, 1024), inline: Boolean(f.inline) }));
  if (safe.length) embed.addFields(safe);
  return embed;
}

export function truncate(value, max = 1024) {
  const str = String(value ?? '');
  return str.length > max ? `${str.slice(0, max - 1)}…` : str;
}
