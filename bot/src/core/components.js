import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MessageFlags,
  SeparatorBuilder,
  SeparatorSpacingSize,
  TextDisplayBuilder,
} from 'discord.js';
import { resolveColor } from './embeds.js';

/**
 * Small helpers around Discord's Components V2 builders.
 *
 * Components V2 messages cannot carry `content` or `embeds`; everything is
 * rendered inside a Container component and the message must set
 * `MessageFlags.IsComponentsV2`.
 */

export function textDisplay(content) {
  return new TextDisplayBuilder().setContent(String(content ?? '').slice(0, 4000) || '\u200b');
}

export function separator(divider = true) {
  return new SeparatorBuilder()
    .setDivider(Boolean(divider))
    .setSpacing(SeparatorSpacingSize.Small);
}

export function actionRow(buttons = []) {
  return new ActionRowBuilder().addComponents(buttons.filter(Boolean));
}

export function button(customId, label, style = ButtonStyle.Primary, options = {}) {
  const builder = new ButtonBuilder()
    .setCustomId(String(customId).slice(0, 100))
    .setLabel(String(label).slice(0, 80))
    .setStyle(style);
  if (options.emoji) builder.setEmoji(options.emoji);
  if (options.disabled) builder.setDisabled(true);
  if (options.url) {
    builder.setStyle(ButtonStyle.Link).setURL(options.url);
    return builder;
  }
  return builder;
}

export function container({ accent = '#22D3EE', components = [] } = {}) {
  const box = new ContainerBuilder();
  if (accent != null) box.setAccentColor(resolveColor(accent));
  for (const component of components.flat().filter(Boolean)) {
    const type = component?.toJSON?.().type ?? component?.type;
    if (type === 10) box.addTextDisplayComponents(component);
    else if (type === 14) box.addSeparatorComponents(component);
    else if (type === 1) box.addActionRowComponents(component);
    else if (type === 9) box.addSectionComponents(component);
    else if (type === 12) box.addMediaGalleryComponents(component);
    else if (type === 13) box.addFileComponents(component);
    else if (typeof component?.data?.type === 'number') {
      const internal = component.data.type;
      if (internal === 10) box.addTextDisplayComponents(component);
      else if (internal === 14) box.addSeparatorComponents(component);
      else if (internal === 1) box.addActionRowComponents(component);
      else if (internal === 9) box.addSectionComponents(component);
      else if (internal === 12) box.addMediaGalleryComponents(component);
      else if (internal === 13) box.addFileComponents(component);
    }
  }
  return box;
}

/** A simple Components V2 card: title, body, optional footer. */
export function card({ title, body, footer, accent = '#22D3EE', rows = [] } = {}) {
  const parts = [];
  if (title) parts.push(textDisplay(`### ${title}`));
  if (body) {
    if (parts.length) parts.push(separator(false));
    parts.push(textDisplay(body));
  }
  if (footer) {
    if (parts.length) parts.push(separator(true));
    parts.push(textDisplay(`-# ${footer}`));
  }
  for (const row of rows) if (row) parts.push(row);
  return container({ accent, components: parts });
}

export function v2Message(containerComponent, { ephemeral = false, files = [] } = {}) {
  const flags = MessageFlags.IsComponentsV2 | (ephemeral ? MessageFlags.Ephemeral : 0);
  const payload = { flags, components: [containerComponent] };
  if (files.length) payload.files = files;
  return payload;
}

export { ButtonStyle, MessageFlags };
