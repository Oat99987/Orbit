import { MessageFlags } from 'discord.js';
import { defineCommand } from '../core/commands.js';
import { baseEmbed } from '../core/embeds.js';
import { v2Message } from '../core/components.js';
import { buildEmbedV2Container } from '../utils/embedV2.js';
import { getChannel } from '../utils/discord.js';
import { replyError, replySuccess } from '../utils/responses.js';

function parseFields(raw) {
  return String(raw || '')
    .split('|')
    .map((chunk) => chunk.trim())
    .filter(Boolean)
    .map((chunk) => {
      const idx = chunk.indexOf(':');
      if (idx === -1) return { name: chunk.slice(0, 256), value: '\u200b' };
      return { name: chunk.slice(0, idx).trim().slice(0, 256), value: chunk.slice(idx + 1).trim().slice(0, 1024) };
    })
    .filter((f) => f.name)
    .slice(0, 25);
}

function buildEmbed(values, defaults = {}) {
  const color = values.color || defaults.color || '#22D3EE';
  const embed = baseEmbed(color)
    .setTitle(String(values.title || defaults.title || 'Announcement').slice(0, 256))
    .setDescription(String(values.description || defaults.description || '').slice(0, 4000));
  const fields = parseFields(values.fields || defaults.fields);
  if (fields.length) embed.addFields(fields);
  if (values.image) embed.setImage(values.image);
  if (values.thumbnail) embed.setThumbnail(values.thumbnail);
  if (values.footer) embed.setFooter({ text: String(values.footer).slice(0, 2048) });
  return embed;
}

/** Build a discord.js embed from the plain object stored in a dashboard job. */
function embedFromJob(raw = {}) {
  const embed = baseEmbed(raw.color || '#22D3EE');
  if (raw.title) embed.setTitle(String(raw.title).slice(0, 256));
  if (raw.description) embed.setDescription(String(raw.description).slice(0, 4000));
  if (Array.isArray(raw.fields)) {
    const fields = raw.fields
      .map((field) => ({
        name: String(field?.name || '\u200b').slice(0, 256),
        value: String(field?.value || '\u200b').slice(0, 1024),
        inline: Boolean(field?.inline),
      }))
      .slice(0, 25);
    if (fields.length) embed.addFields(fields);
  }
  if (raw.image) embed.setImage(String(raw.image));
  if (raw.thumbnail) embed.setThumbnail(String(raw.thumbnail));
  if (raw.footer) embed.setFooter({ text: String(raw.footer).slice(0, 2048) });
  embed.setTimestamp();
  return embed;
}

export default {
  key: 'embeds',
  jobs: {
    async send_embed(ctx, job, guild) {
      const payload = job.payload || {};
      const settings = ctx.store.ensure(guild.id).settings.embeds;
      const channelId = payload.channelId || settings.defaultChannelId;
      const channel = await getChannel(guild, channelId);
      if (!channel?.isTextBased?.()) throw new Error('Embed destination channel is not configured or not text based');
      const useV2 = typeof payload.componentsV2 === 'boolean' ? payload.componentsV2 : Boolean(settings.useComponentsV2);
      if (useV2) {
        const box = buildEmbedV2Container({
          content: payload.content ? String(payload.content).slice(0, 2000) : '',
          embeds: [payload.embed || payload],
          defaultColor: settings.defaultColor || '#22D3EE',
        });
        await channel.send(v2Message(box));
        return;
      }
      const embed = embedFromJob(payload.embed || payload);
      await channel.send({
        content: payload.content ? String(payload.content).slice(0, 2000) : undefined,
        embeds: [embed],
      });
    },
  },
  commands: [
    defineCommand({
      name: 'embed',
      description: 'Build, send and save rich embeds',
      category: 'Automation & Tools',
      feature: 'embeds',
      permission: 'staff',
      options: (b) => b
        .addSubcommand((s) => s.setName('send').setDescription('Send an embed')
          .addChannelOption((o) => o.setName('channel').setDescription('Where to send it'))
          .addStringOption((o) => o.setName('title').setDescription('Title').setMaxLength(256))
          .addStringOption((o) => o.setName('description').setDescription('Description').setMaxLength(4000))
          .addStringOption((o) => o.setName('color').setDescription('Hex color, e.g. #22D3EE').setMaxLength(9))
          .addStringOption((o) => o.setName('fields').setDescription('Fields: Name: value | Name: value').setMaxLength(3000))
          .addStringOption((o) => o.setName('image').setDescription('Image URL'))
          .addStringOption((o) => o.setName('thumbnail').setDescription('Thumbnail URL'))
          .addStringOption((o) => o.setName('footer').setDescription('Footer text').setMaxLength(2048))
          .addBooleanOption((o) => o.setName('components_v2').setDescription('Render as a Components V2 container')))
        .addSubcommand((s) => s.setName('save').setDescription('Save an embed template')
          .addStringOption((o) => o.setName('name').setDescription('Template name').setRequired(true).setMaxLength(60))
          .addStringOption((o) => o.setName('title').setDescription('Title').setMaxLength(256))
          .addStringOption((o) => o.setName('description').setDescription('Description').setMaxLength(4000))
          .addStringOption((o) => o.setName('color').setDescription('Hex color').setMaxLength(9))
          .addStringOption((o) => o.setName('fields').setDescription('Fields: Name: value | Name: value').setMaxLength(3000))
          .addStringOption((o) => o.setName('image').setDescription('Image URL'))
          .addStringOption((o) => o.setName('footer').setDescription('Footer text').setMaxLength(2048)))
        .addSubcommand((s) => s.setName('use').setDescription('Send a saved template')
          .addStringOption((o) => o.setName('name').setDescription('Template name').setRequired(true).setAutocomplete(true))
          .addChannelOption((o) => o.setName('channel').setDescription('Where to send it')))
        .addSubcommand((s) => s.setName('preview').setDescription('Preview a saved template privately')
          .addStringOption((o) => o.setName('name').setDescription('Template name').setRequired(true).setAutocomplete(true)))
        .addSubcommand((s) => s.setName('list').setDescription('List saved templates'))
        .addSubcommand((s) => s.setName('delete').setDescription('Delete a saved template')
          .addStringOption((o) => o.setName('name').setDescription('Template name').setRequired(true).setAutocomplete(true))),
      async autocomplete(ctx, interaction) {
        const query = interaction.options.getFocused().toLowerCase();
        const templates = ctx.store.ensure(interaction.guildId).data.embedTemplates || [];
        return templates
          .filter((t) => t.name.toLowerCase().includes(query))
          .slice(0, 25)
          .map((t) => ({ name: t.name, value: t.name }));
      },
      async run(ctx, interaction) {
        const sub = interaction.options.getSubcommand();
        const data = ctx.store.ensure(interaction.guildId);
        const settings = data.settings.embeds;

        if (sub === 'list') {
          const templates = data.data.embedTemplates || [];
          return interaction.reply({
            embeds: [baseEmbed('cyan').setTitle('Embed templates').setDescription(templates.length
              ? templates.map((t) => `**${t.name}** · \`${t.id}\``).join('\n')
              : 'No templates saved yet.')],
            flags: MessageFlags.Ephemeral,
          });
        }

        const values = {
          title: interaction.options.getString('title'),
          description: interaction.options.getString('description'),
          color: interaction.options.getString('color'),
          fields: interaction.options.getString('fields'),
          image: interaction.options.getString('image'),
          thumbnail: interaction.options.getString('thumbnail'),
          footer: interaction.options.getString('footer'),
        };

        if (sub === 'send') {
          const channel = interaction.options.getChannel('channel') || interaction.channel;
          const target = await getChannel(interaction.guild, channel.id);
          if (!target?.isTextBased?.()) return replyError(interaction, 'That channel cannot receive messages.');
          if (!values.title && !values.description && !values.fields) {
            return replyError(interaction, 'Provide at least a title, description or field.');
          }
          const embed = buildEmbed(values, { color: settings.defaultColor });
          const useV2 = interaction.options.getBoolean('components_v2') ?? Boolean(settings.useComponentsV2);
          if (useV2) {
            const box = buildEmbedV2Container({ embeds: [embed.toJSON()], defaultColor: settings.defaultColor || '#22D3EE' });
            await target.send(v2Message(box));
          } else {
            await target.send({ embeds: [embed] });
          }
          return replySuccess(interaction, `Embed sent to ${target}${useV2 ? ' as a Components V2 container' : ''}.`);
        }

        const name = interaction.options.getString('name', true);
        const templates = data.data.embedTemplates || [];

        if (sub === 'save') {
          if (!values.title && !values.description && !values.fields) {
            return replyError(interaction, 'Provide at least a title, description or field.');
          }
          const template = {
            id: templates.find((t) => t.name === name)?.id || `tpl_${Math.random().toString(36).slice(2, 10)}`,
            name,
            values,
            createdBy: interaction.user.id,
            createdAt: Date.now(),
          };
          await ctx.store.mutate(interaction.guildId, (d) => {
            d.data.embedTemplates = [...d.data.embedTemplates.filter((t) => t.name !== name), template];
          });
          return replySuccess(interaction, `Saved template **${name}**.`);
        }

        const template = templates.find((t) => t.name === name || t.id === name);
        if (!template) return replyError(interaction, 'No template found with that name.');

        if (sub === 'delete') {
          await ctx.store.mutate(interaction.guildId, (d) => {
            d.data.embedTemplates = d.data.embedTemplates.filter((t) => t.id !== template.id);
          });
          return replySuccess(interaction, `Deleted template **${template.name}**.`);
        }

        const embed = buildEmbed(template.values, { color: settings.defaultColor });
        if (sub === 'preview') {
          return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
        }

        const channel = interaction.options.getChannel('channel') || interaction.channel;
        const target = await getChannel(interaction.guild, channel.id);
        if (!target?.isTextBased?.()) return replyError(interaction, 'That channel cannot receive messages.');
        await target.send({ embeds: [embed] });
        return replySuccess(interaction, `Sent **${template.name}** to ${target}.`);
      },
    }),
  ],
};
