import { EmbedBuilder, MessageFlags } from 'discord.js';
import { defineCommand } from '../core/commands.js';
import { resolveColor } from '../core/embeds.js';
import { v2Message } from '../core/components.js';
import { buildEmbedV2Container } from '../utils/embedV2.js';
import { getChannel } from '../utils/discord.js';
import { replyError, replySuccess } from '../utils/responses.js';

const MAX_EMBEDS = 10;
const MAX_CONTENT = 2000;
const MAX_TOTAL_EMBED_CHARS = 6000;

function safeUrl(value, { image = false } = {}) {
  if (!value) return null;
  const text = String(value).trim();
  if (!/^https?:\/\//i.test(text)) return null;
  if (image && !/\.(png|jpe?g|gif|webp|avif)(\?.*)?$/i.test(text) && !/^https?:\/\//i.test(text)) return null;
  return text.slice(0, 2048);
}

function optional(text, max) {
  if (text === undefined || text === null || text === '') return null;
  return String(text).slice(0, max);
}

/** Build one discord.js embed from the studio's plain JSON. */
export function buildStudioEmbed(raw = {}, defaultColor = '#22D3EE') {
  const embed = new EmbedBuilder();
  embed.setColor(resolveColor(raw.color || defaultColor));

  const title = optional(raw.title, 256);
  if (title) embed.setTitle(title);
  const description = optional(raw.description, 4096);
  if (description) embed.setDescription(description);
  const url = safeUrl(raw.url);
  if (url) embed.setURL(url);

  const authorName = optional(raw.author?.name, 256);
  if (authorName) {
    const author = { name: authorName };
    const authorUrl = safeUrl(raw.author?.url);
    const authorIcon = safeUrl(raw.author?.icon_url, { image: true });
    if (authorUrl) author.url = authorUrl;
    if (authorIcon) author.iconURL = authorIcon;
    embed.setAuthor(author);
  }

  if (Array.isArray(raw.fields)) {
    const fields = raw.fields
      .filter((field) => field && (field.name || field.value))
      .slice(0, 25)
      .map((field) => ({
        name: optional(field.name, 256) || '\u200b',
        value: optional(field.value, 1024) || '\u200b',
        inline: Boolean(field.inline),
      }));
    if (fields.length) embed.addFields(fields);
  }

  const image = safeUrl(raw.image, { image: true });
  if (image) embed.setImage(image);
  const thumbnail = safeUrl(raw.thumbnail, { image: true });
  if (thumbnail) embed.setThumbnail(thumbnail);

  const footerText = optional(raw.footer?.text, 2048);
  if (footerText) {
    const footer = { text: footerText };
    const footerIcon = safeUrl(raw.footer?.icon_url, { image: true });
    if (footerIcon) footer.iconURL = footerIcon;
    embed.setFooter(footer);
  }

  if (raw.timestamp) {
    const date = raw.timestamp === true ? new Date() : new Date(raw.timestamp);
    if (!Number.isNaN(date.getTime())) embed.setTimestamp(date);
  }

  return embed;
}

/**
 * Turn a studio payload into a message body Discord accepts. Returns
 * `{ content, embeds }`; throws on an empty or oversized payload.
 */
export function buildStudioMessage(payload = {}, defaultColor = '#22D3EE') {
  const content = optional(payload.content, MAX_CONTENT);
  const rawEmbeds = Array.isArray(payload.embeds) ? payload.embeds.slice(0, MAX_EMBEDS) : [];
  const embeds = rawEmbeds
    .filter((embed) => embed && typeof embed === 'object')
    .map((embed) => buildStudioEmbed(embed, defaultColor))
    .filter((embed) => {
      const json = embed.toJSON();
      return json.title || json.description || json.fields?.length || json.image || json.author;
    });

  if (!content && !embeds.length) throw new Error('Add message content or at least one embed.');
  const totalChars = embeds.reduce((sum, embed) => {
    const json = embed.toJSON();
    return sum + (json.title?.length || 0) + (json.description?.length || 0)
      + (json.footer?.text?.length || 0)
      + (json.fields || []).reduce((inner, field) => inner + field.name.length + field.value.length, 0);
  }, 0);
  if (totalChars > MAX_TOTAL_EMBED_CHARS) {
    throw new Error(`Embeds contain ${totalChars} characters; Discord allows ${MAX_TOTAL_EMBED_CHARS}.`);
  }

  const body = {};
  if (content) body.content = content;
  if (embeds.length) body.embeds = embeds;
  return body;
}

function templateKey(template) {
  return String(template?.name || template?.id || '').toLowerCase();
}

function findTemplate(templates, name) {
  const needle = String(name || '').toLowerCase();
  return (templates || []).find((template) => (
    String(template.name).toLowerCase() === needle || String(template.id).toLowerCase() === needle
  ));
}

function prefersV2(payload, settings) {
  return typeof payload.componentsV2 === 'boolean' ? payload.componentsV2 : Boolean(settings.useComponentsV2);
}

function buildV2Payload(payload, defaultColor, { ephemeral = false } = {}) {
  const content = String(payload.content || '').slice(0, MAX_CONTENT);
  const embeds = Array.isArray(payload.embeds) ? payload.embeds.filter((embed) => embed && typeof embed === 'object').slice(0, MAX_EMBEDS) : [];
  if (!content.trim() && !embeds.length) throw new Error('Add message content or at least one embed.');
  const box = buildEmbedV2Container({ content, embeds, defaultColor });
  return v2Message(box, { ephemeral });
}

export default {
  key: 'embedStudio',
  jobs: {
    async send_embed_studio(ctx, job, guild) {
      const payload = job.payload || {};
      const settings = ctx.store.ensure(guild.id).settings.embedStudio;
      const channelId = payload.channelId || settings.defaultChannelId;
      const channel = await getChannel(guild, channelId);
      if (!channel?.isTextBased?.()) throw new Error('Embed Studio destination channel is not configured or not text based');

      let body;
      if (prefersV2(payload, settings)) {
        try {
          body = buildV2Payload(payload, settings.defaultColor || '#22D3EE');
        } catch (error) {
          throw new Error(error.message);
        }
      } else {
        body = buildStudioMessage(payload, settings.defaultColor || '#22D3EE');
      }
      if (payload.messageId) {
        const message = await channel.messages.fetch(String(payload.messageId)).catch(() => null);
        if (!message) throw new Error('The message to edit no longer exists in that channel');
        await message.edit(body);
        return;
      }
      await channel.send(body);
    },
  },
  commands: [
    defineCommand({
      name: 'embedstudio',
      description: 'Send, preview and manage saved Embed Studio templates',
      category: 'Automation & Tools',
      feature: 'embedStudio',
      permission: 'staff',
      options: (b) => b
        .addSubcommand((s) => s.setName('send').setDescription('Send a saved studio template')
          .addStringOption((o) => o.setName('template').setDescription('Template name').setRequired(true).setAutocomplete(true))
          .addChannelOption((o) => o.setName('channel').setDescription('Where to send it')))
        .addSubcommand((s) => s.setName('preview').setDescription('Preview a saved template privately')
          .addStringOption((o) => o.setName('template').setDescription('Template name').setRequired(true).setAutocomplete(true)))
        .addSubcommand((s) => s.setName('list').setDescription('List saved templates'))
        .addSubcommand((s) => s.setName('delete').setDescription('Delete a saved template')
          .addStringOption((o) => o.setName('template').setDescription('Template name').setRequired(true).setAutocomplete(true))),
      async autocomplete(ctx, interaction) {
        const query = interaction.options.getFocused().toLowerCase();
        const templates = ctx.store.ensure(interaction.guildId).data.embedStudioTemplates || [];
        return templates
          .filter((template) => String(template.name).toLowerCase().includes(query))
          .slice(0, 25)
          .map((template) => ({ name: template.name, value: template.name }));
      },
      async run(ctx, interaction) {
        const sub = interaction.options.getSubcommand();
        const data = ctx.store.ensure(interaction.guildId);
        const templates = data.data.embedStudioTemplates || [];
        const settings = data.settings.embedStudio || {};

        if (sub === 'list') {
          return interaction.reply({
            embeds: [new EmbedBuilder()
              .setColor(resolveColor(settings.defaultColor || '#22D3EE'))
              .setTitle('Embed Studio templates')
              .setDescription(templates.length
                ? templates.map((template) => `**${template.name}** · ${template.payload?.embeds?.length || 0} embed(s)`).join('\n')
                : 'No templates saved yet. Build one from the dashboard.')],
            flags: MessageFlags.Ephemeral,
          });
        }

        const template = findTemplate(templates, interaction.options.getString('template', true));
        if (!template) return replyError(interaction, 'No template found with that name.');

        if (sub === 'delete') {
          await ctx.store.mutate(interaction.guildId, (record) => {
            record.data.embedStudioTemplates = (record.data.embedStudioTemplates || [])
              .filter((entry) => templateKey(entry) !== templateKey(template));
          });
          return replySuccess(interaction, `Deleted template **${template.name}**.`);
        }

        let body;
        const useV2 = prefersV2(template.payload || {}, settings);
        try {
          body = useV2
            ? buildV2Payload({ ...(template.payload || {}), messageId: undefined }, settings.defaultColor || '#22D3EE', { ephemeral: Boolean(settings.ephemeralPreview) })
            : buildStudioMessage(template.payload || {}, settings.defaultColor || '#22D3EE');
        } catch (error) {
          return replyError(interaction, error.message);
        }

        if (sub === 'preview') {
          if (useV2) {
            body.flags = MessageFlags.IsComponentsV2 | (settings.ephemeralPreview ? MessageFlags.Ephemeral : 0);
            return interaction.reply(body);
          }
          return interaction.reply({
            content: body.content,
            embeds: body.embeds,
            flags: settings.ephemeralPreview ? MessageFlags.Ephemeral : undefined,
          });
        }

        const channel = interaction.options.getChannel('channel') || interaction.channel;
        const target = await getChannel(interaction.guild, channel.id);
        if (!target?.isTextBased?.()) return replyError(interaction, 'That channel cannot receive messages.');
        if (useV2) body.flags = MessageFlags.IsComponentsV2;
        await target.send(body);
        return replySuccess(interaction, `Sent **${template.name}** to ${target}.`);
      },
    }),
  ],
};
