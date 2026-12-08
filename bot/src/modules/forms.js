import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle, MessageFlags } from 'discord.js';
import { newId } from '@orbit/shared';
import { defineCommand } from '../core/commands.js';
import { baseEmbed } from '../core/embeds.js';
import { getChannel } from '../utils/discord.js';
import { hasPermission } from '../core/permissions.js';
import { replyError, replySuccess } from '../utils/responses.js';

const MAX_FIELDS = 5;

function panelEmbed(form) {
  return baseEmbed('cyan')
    .setTitle(form.title || form.name)
    .setDescription(form.description || 'Click the button below to fill in this form.')
    .setFooter({ text: `${form.fields.length} question(s) · ${form.id}` });
}

function panelRow(form) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`form:open:${form.id}`)
      .setLabel(form.buttonLabel || 'Open form')
      .setEmoji('📝')
      .setStyle(ButtonStyle.Primary),
  );
}

function buildModal(form) {
  const modal = new ModalBuilder().setCustomId(`form:submit:${form.id}`).setTitle(String(form.title || form.name).slice(0, 45));
  form.fields.slice(0, MAX_FIELDS).forEach((field, index) => {
    const input = new TextInputBuilder()
      .setCustomId(`field_${index}`)
      .setLabel(String(field).slice(0, 45))
      .setStyle(TextInputStyle.Paragraph)
      .setRequired(true)
      .setMaxLength(1000);
    modal.addComponents(new ActionRowBuilder().addComponents(input));
  });
  return modal;
}

function parseFields(raw) {
  return String(raw || '')
    .split(raw.includes('|') ? '|' : ',')
    .map((f) => f.trim())
    .filter(Boolean)
    .slice(0, MAX_FIELDS);
}

function findForm(ctx, guildId, query) {
  const forms = ctx.store.ensure(guildId).data.forms || [];
  const needle = String(query).trim().toLowerCase();
  return forms.find((f) => f.id === query)
    || forms.find((f) => f.name.toLowerCase() === needle)
    || forms.find((f) => f.name.toLowerCase().startsWith(needle))
    || null;
}

export default {
  key: 'forms',
  interactions: {
    async 'form:open'(ctx, interaction) {
      const [, , formId] = interaction.customId.split(':');
      const form = findForm(ctx, interaction.guildId, formId);
      if (!form) return replyError(interaction, 'This form no longer exists.');
      if (!form.fields.length) return replyError(interaction, 'This form has no questions configured.');
      return interaction.showModal(buildModal(form));
    },
    async 'form:submit'(ctx, interaction) {
      const [, , formId] = interaction.customId.split(':');
      const form = findForm(ctx, interaction.guildId, formId);
      if (!form) return replyError(interaction, 'This form no longer exists.');

      const answers = form.fields.slice(0, MAX_FIELDS).map((field, index) => ({
        question: field,
        answer: interaction.fields.getTextInputValue(`field_${index}`).slice(0, 1000),
      }));

      const response = {
        id: newId('resp'),
        formId: form.id,
        formName: form.name,
        userId: interaction.user.id,
        answers,
        createdAt: Date.now(),
      };

      const settings = ctx.store.ensure(interaction.guildId).settings.forms;
      await ctx.store.mutate(interaction.guildId, (d) => {
        d.data.formResponses.unshift(response);
        d.data.formResponses = d.data.formResponses.slice(0, 1000);
      });

      const reviewChannel = await getChannel(interaction.guild, settings.reviewChannelId);
      if (reviewChannel?.isTextBased?.()) {
        const embed = baseEmbed('cyan')
          .setTitle(`📝 ${form.name} response`)
          .setDescription(answers.map((a) => `**${a.question}**\n> ${a.answer.replace(/\n/g, '\n> ')}`).join('\n\n').slice(0, 4000))
          .setAuthor({ name: interaction.user.tag, iconURL: interaction.user.displayAvatarURL() })
          .setFooter({ text: response.id })
          .setTimestamp(response.createdAt);
        await reviewChannel.send({ embeds: [embed] }).catch(() => {});
      }

      ctx.client.emit('orbit:formResponse', { guildId: interaction.guildId, formId: form.id, userId: interaction.user.id });
      return interaction.reply({
        content: settings.confirmationMessage || '✅ Your response was submitted. Thank you!',
        flags: MessageFlags.Ephemeral,
      });
    },
  },
  commands: [
    defineCommand({
      name: 'form',
      description: 'Create and manage custom forms',
      category: 'Support',
      feature: 'forms',
      permission: 'staff',
      options: (b) => b
        .addSubcommand((s) => s.setName('create').setDescription('Create a form and post its panel (admin)')
          .addStringOption((o) => o.setName('name').setDescription('Form name').setRequired(true).setMaxLength(80))
          .addChannelOption((o) => o.setName('channel').setDescription('Where to post the panel').setRequired(true))
          .addStringOption((o) => o.setName('fields').setDescription('Questions separated by | (max 5)').setRequired(true).setMaxLength(800))
          .addStringOption((o) => o.setName('description').setDescription('Panel description').setMaxLength(1000))
          .addStringOption((o) => o.setName('title').setDescription('Panel title').setMaxLength(200)))
        .addSubcommand((s) => s.setName('list').setDescription('List configured forms'))
        .addSubcommand((s) => s.setName('responses').setDescription('Show recent responses for a form')
          .addStringOption((o) => o.setName('name').setDescription('Form name or ID').setRequired(true).setAutocomplete(true)))
        .addSubcommand((s) => s.setName('delete').setDescription('Delete a form (admin)')
          .addStringOption((o) => o.setName('name').setDescription('Form name or ID').setRequired(true).setAutocomplete(true))),
      async autocomplete(ctx, interaction) {
        const query = interaction.options.getFocused().toLowerCase();
        const forms = ctx.store.ensure(interaction.guildId).data.forms || [];
        return forms
          .filter((f) => f.name.toLowerCase().includes(query) || f.id.includes(query))
          .slice(0, 25)
          .map((f) => ({ name: `${f.name} (${f.fields.length} fields)`, value: f.id }));
      },
      async run(ctx, interaction) {
        const sub = interaction.options.getSubcommand();
        const data = ctx.store.ensure(interaction.guildId);

        if (sub === 'list') {
          const forms = data.data.forms || [];
          return interaction.reply({
            embeds: [baseEmbed('cyan').setTitle('Forms').setDescription(forms.length
              ? forms.map((f) => `**${f.name}** · ${f.fields.length} question(s) · \`${f.id}\`${f.channelId ? ` · <#${f.channelId}>` : ''}`).join('\n')
              : 'No forms yet. Create one with `/form create`.')],
            flags: MessageFlags.Ephemeral,
          });
        }

        if (sub === 'create') {
          if (!hasPermission(ctx, interaction, 'admin')) return replyError(interaction, 'You need **Manage Server** to create forms.');
          const name = interaction.options.getString('name', true);
          const channel = interaction.options.getChannel('channel', true);
          const fields = parseFields(interaction.options.getString('fields', true));
          if (fields.length < 1) return replyError(interaction, 'Provide at least one question.');

          const form = {
            id: newId('form'),
            name,
            title: interaction.options.getString('title') || name,
            description: interaction.options.getString('description') || '',
            buttonLabel: 'Open form',
            fields,
            channelId: channel.id,
            messageId: null,
            createdBy: interaction.user.id,
            createdAt: Date.now(),
          };

          const target = await getChannel(interaction.guild, channel.id);
          if (!target?.isTextBased?.()) return replyError(interaction, 'That channel cannot hold the form panel.');
          const message = await target.send({ embeds: [panelEmbed(form)], components: [panelRow(form)] });
          form.messageId = message.id;

          await ctx.store.mutate(interaction.guildId, (d) => {
            d.data.forms.push(form);
          });
          return interaction.reply({ content: `✅ Form **${form.name}** posted in ${target}.`, flags: MessageFlags.Ephemeral });
        }

        const query = interaction.options.getString('name', true);
        const form = findForm(ctx, interaction.guildId, query);
        if (!form) return replyError(interaction, 'No form found with that name or ID.');

        if (sub === 'responses') {
          const responses = (data.data.formResponses || []).filter((r) => r.formId === form.id).slice(0, 10);
          if (!responses.length) return interaction.reply({ content: 'No responses yet.', flags: MessageFlags.Ephemeral });
          return interaction.reply({
            embeds: [baseEmbed('cyan').setTitle(`Responses · ${form.name}`).setDescription(responses.map((r) => {
              const first = r.answers[0];
              return `**<@${r.userId}>** · <t:${Math.floor(r.createdAt / 1000)}:R>\n> ${String(first?.answer || '').slice(0, 120)}`;
            }).join('\n\n'))],
            flags: MessageFlags.Ephemeral,
          });
        }

        if (!hasPermission(ctx, interaction, 'admin')) return replyError(interaction, 'You need **Manage Server** to delete forms.');
        if (form.channelId && form.messageId) {
          const channel = await getChannel(interaction.guild, form.channelId);
          const message = await channel?.messages.fetch(form.messageId).catch(() => null);
          await message?.delete().catch(() => {});
        }
        await ctx.store.mutate(interaction.guildId, (d) => {
          d.data.forms = d.data.forms.filter((f) => f.id !== form.id);
          d.data.formResponses = d.data.formResponses.filter((r) => r.formId !== form.id);
        });
        return replySuccess(interaction, `Deleted form **${form.name}**.`);
      },
    }),
  ],
};
