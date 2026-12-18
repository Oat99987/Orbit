/**
 * Shared sanitising for the Embed Studio payloads that cross the dashboard →
 * bot boundary. Everything is clamped to Discord's limits so a malformed
 * template can never make the bot throw at send time.
 */

export const MAX_EMBEDS = 10;
export const MAX_CONTENT = 2000;

export const isHttpUrl = (value) => /^https?:\/\//i.test(String(value || ''));

export function optionalText(value, max) {
  if (value === undefined || value === null || value === '') return undefined;
  return String(value).slice(0, max);
}

export function sanitizeStudioEmbed(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const embed = {};
  const title = optionalText(raw.title, 256);
  if (title) embed.title = title;
  const description = optionalText(raw.description, 4096);
  if (description) embed.description = description;
  if (isHttpUrl(raw.url)) embed.url = String(raw.url).slice(0, 2048);
  if (raw.color && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(String(raw.color))) embed.color = String(raw.color);
  if (isHttpUrl(raw.image)) embed.image = String(raw.image).slice(0, 2048);
  if (isHttpUrl(raw.thumbnail)) embed.thumbnail = String(raw.thumbnail).slice(0, 2048);

  const authorName = optionalText(raw.author?.name, 256);
  if (authorName) {
    embed.author = { name: authorName };
    if (isHttpUrl(raw.author?.url)) embed.author.url = String(raw.author.url).slice(0, 2048);
    if (isHttpUrl(raw.author?.icon_url)) embed.author.icon_url = String(raw.author.icon_url).slice(0, 2048);
  }

  const footerText = optionalText(raw.footer?.text, 2048);
  if (footerText) {
    embed.footer = { text: footerText };
    if (isHttpUrl(raw.footer?.icon_url)) embed.footer.icon_url = String(raw.footer.icon_url).slice(0, 2048);
  }

  if (raw.timestamp === true) embed.timestamp = true;
  else if (raw.timestamp) {
    const date = new Date(raw.timestamp);
    if (!Number.isNaN(date.getTime())) embed.timestamp = date.toISOString();
  }

  if (Array.isArray(raw.fields)) {
    embed.fields = raw.fields
      .filter((field) => field && (field.name || field.value))
      .slice(0, 25)
      .map((field) => ({
        name: optionalText(field.name, 256) || '\u200b',
        value: optionalText(field.value, 1024) || '\u200b',
        inline: Boolean(field.inline),
      }));
  }

  return Object.keys(embed).length ? embed : null;
}

export function sanitizeStudioPayload(raw = {}) {
  const content = optionalText(raw.content, MAX_CONTENT);
  const embeds = (Array.isArray(raw.embeds) ? raw.embeds : [])
    .map(sanitizeStudioEmbed)
    .filter(Boolean)
    .slice(0, MAX_EMBEDS);
  const payload = { content, embeds };
  if (typeof raw.componentsV2 === 'boolean') payload.componentsV2 = raw.componentsV2;
  return payload;
}
