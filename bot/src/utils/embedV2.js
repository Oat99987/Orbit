import {
  ContainerBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  SeparatorBuilder,
  TextDisplayBuilder,
} from 'discord.js';
import { resolveColor } from '../core/embeds.js';

const isHttp = (value) => /^https?:\/\//i.test(String(value || ''));

function chunkFields(fields, limit = 3800) {
  const chunks = [];
  let current = '';
  for (const field of fields) {
    const block = `**${String(field.name || '\u200b').slice(0, 256)}**\n${String(field.value || '\u200b').slice(0, 1024)}`;
    if (current && current.length + block.length + 2 > limit) {
      chunks.push(current);
      current = block;
    } else {
      current = current ? `${current}\n\n${block}` : block;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

/**
 * Convert a plain `{ content, embeds }` payload into a Components V2
 * container. Used by both the Embed Builder and Embed Studio jobs.
 */
export function buildEmbedV2Container({ content = '', embeds = [], defaultColor = '#22D3EE' } = {}) {
  const list = (Array.isArray(embeds) ? embeds : []).filter((embed) => embed && typeof embed === 'object');
  const accent = resolveColor(list.find((embed) => embed.color)?.color || defaultColor);
  const box = new ContainerBuilder().setAccentColor(accent);
  let added = 0;

  const addText = (text) => {
    const value = String(text || '').trim();
    if (!value || added >= 38) return;
    box.addTextDisplayComponents(new TextDisplayBuilder().setContent(value.slice(0, 4000)));
    added += 1;
  };
  const addSeparator = () => {
    if (!added || added >= 38) return;
    box.addSeparatorComponents(new SeparatorBuilder().setDivider(true));
    added += 1;
  };

  if (String(content || '').trim()) addText(content);

  const fieldFooter = (embed) => {
    if (typeof embed.footer === 'string') return embed.footer;
    return embed.footer?.text || '';
  };
  const mediaUrl = (value) => (typeof value === 'string' ? value : value?.url || '');

  for (const embed of list) {
    if (added >= 36) break;
    addSeparator();
    const title = String(embed.title || '').trim();
    if (title) {
      addText(isHttp(embed.url) ? `### [${title.slice(0, 256)}](${embed.url})` : `### ${title.slice(0, 256)}`);
    }
    const authorName = typeof embed.author === 'string' ? embed.author : embed.author?.name;
    if (authorName) addText(`**${String(authorName).slice(0, 256)}**`);
    if (embed.description) addText(embed.description);

    const fields = Array.isArray(embed.fields)
      ? embed.fields.filter((field) => field && (field.name || field.value)).slice(0, 25)
      : [];
    for (const chunk of chunkFields(fields)) addText(chunk);

    const media = [mediaUrl(embed.image), mediaUrl(embed.thumbnail)].filter(isHttp).slice(0, 10);
    if (media.length) {
      const gallery = new MediaGalleryBuilder();
      for (const url of media) gallery.addItems(new MediaGalleryItemBuilder().setURL(url));
      box.addMediaGalleryComponents(gallery);
      added += 1;
    }

    const footerText = fieldFooter(embed);
    if (footerText) addText(`-# ${String(footerText).slice(0, 2048)}`);
    else if (embed.timestamp) addText(`-# <t:${Math.floor(Date.now() / 1000)}:f>`);
  }

  if (!added) {
    box.addTextDisplayComponents(new TextDisplayBuilder().setContent('\u200b'));
  }
  return box;
}
