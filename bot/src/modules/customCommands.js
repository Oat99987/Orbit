import { MessageFlags } from 'discord.js';
import { applyPlaceholders, newId } from '@orbit/shared';
import { defineCommand } from '../core/commands.js';
import { baseEmbed } from '../core/embeds.js';
import { replyError, replySuccess } from '../utils/responses.js';

function normalise(name) {
  return String(name || '').trim().toLowerCase().replace(/^[!?./]/, '');
}

export default {
  key: 'customCommands',
  events: {
    async messageCreate(ctx, message) {
      if (!message.inGuild() || message.system) return;
      const settings = ctx.store.ensure(message.guild.id).settings.customCommands;
      if (settings.ignoreBots !== false && message.author.bot) return;

      const prefix = settings.prefix || '!';
      const content = message.content || '';

      // Built-in prefix commands win over custom triggers when they share a
      // prefix, so do not send a second response for the same invocation.
      if (ctx.store.isEnabled(message.guild.id, 'prefixCommands')) {
        const globalPrefix = String(ctx.store.setting(message.guild.id, 'prefixCommands', 'prefix', '!') || '!').slice(0, 5);
        if (content.startsWith(globalPrefix)) {
          const first = content.slice(globalPrefix.length).trimStart().split(/\s+/)[0]?.toLowerCase();
          if (first && ctx.commands.has(first)) return;
        }
      }

      let name;
      if (settings.requirePrefix !== false) {
        if (!content.startsWith(prefix)) return;
        name = content.slice(prefix.length).trim().split(/\s+/)[0];
      } else {
        name = content.trim().split(/\s+/)[0];
      }
      if (!name) return;

      const commands = ctx.store.ensure(message.guild.id).data.customCommands || [];
      const command = commands.find((c) => c.name === normalise(name));
      if (!command) return;

      const rendered = applyPlaceholders(command.response || '', {
        user: message.author,
        member: message.member,
        guild: message.guild,
        extra: {
          channel: message.channel,
          username: message.member?.displayName || message.author.username,
        },
      });

      const payload = { content: rendered || '*This custom command is empty.*' };
      if (command.embed) {
        const embed = baseEmbed('cyan');
        if (command.embed.title) embed.setTitle(String(applyPlaceholders(command.embed.title, { user: message.author, member: message.member, guild: message.guild })).slice(0, 256));
        if (command.embed.description) embed.setDescription(String(rendered).slice(0, 4000));
        if (command.embed.color) embed.setColor(command.embed.color);
        payload.embeds = [embed];
        if (!command.embed.description) delete payload.content;
      }

      await ctx.store.mutate(message.guild.id, (d) => {
        const live = d.data.customCommands.find((c) => c.id === command.id);
        if (live) {
          live.uses = (live.uses || 0) + 1;
          live.lastUsedAt = Date.now();
        }
      }).catch(() => {});

      await message.channel.send(payload).catch(() => {});
    },
  },
  commands: [
    defineCommand({
      name: 'customcommand',
      description: 'Create text or embed responses triggered by a keyword',
      category: 'Automation & Tools',
      feature: 'customCommands',
      permission: 'staff',
      options: (b) => b
        .addSubcommand((s) => s.setName('create').setDescription('Create a custom command')
          .addStringOption((o) => o.setName('name').setDescription('Trigger word (no prefix)').setRequired(true).setMaxLength(50))
          .addStringOption((o) => o.setName('response').setDescription('Response text (supports placeholders)').setRequired(true).setMaxLength(1800))
          .addBooleanOption((o) => o.setName('embed').setDescription('Send the response as an embed')))
        .addSubcommand((s) => s.setName('edit').setDescription('Edit a custom command')
          .addStringOption((o) => o.setName('name').setDescription('Trigger word').setRequired(true).setAutocomplete(true))
          .addStringOption((o) => o.setName('response').setDescription('New response text').setRequired(true).setMaxLength(1800)))
        .addSubcommand((s) => s.setName('delete').setDescription('Delete a custom command')
          .addStringOption((o) => o.setName('name').setDescription('Trigger word').setRequired(true).setAutocomplete(true)))
        .addSubcommand((s) => s.setName('list').setDescription('List custom commands')),
      async autocomplete(ctx, interaction) {
        const query = interaction.options.getFocused().toLowerCase();
        const commands = ctx.store.ensure(interaction.guildId).data.customCommands || [];
        return commands
          .filter((c) => c.name.includes(query))
          .slice(0, 25)
          .map((c) => ({ name: c.name, value: c.name }));
      },
      async run(ctx, interaction) {
        const sub = interaction.options.getSubcommand();
        const data = ctx.store.ensure(interaction.guildId);
        const prefix = data.settings.customCommands.prefix || '!';

        if (sub === 'list') {
          const commands = data.data.customCommands || [];
          return interaction.reply({
            embeds: [baseEmbed('cyan').setTitle('Custom commands').setDescription(commands.length
              ? commands.map((c) => `\`${prefix}${c.name}\` · used ${c.uses || 0} time(s)\n> ${String(c.response).slice(0, 90)}`).join('\n\n')
              : 'No custom commands yet. Create one with `/customcommand create`.')],
            flags: MessageFlags.Ephemeral,
          });
        }

        const name = normalise(interaction.options.getString('name', true));
        const existing = (data.data.customCommands || []).find((c) => c.name === name);

        if (sub === 'create') {
          if (existing) return replyError(interaction, `A command named \`${prefix}${name}\` already exists.`);
          const command = {
            id: newId('cmd'),
            name,
            response: interaction.options.getString('response', true),
            embed: interaction.options.getBoolean('embed') || false,
            createdBy: interaction.user.id,
            createdAt: Date.now(),
            uses: 0,
            lastUsedAt: null,
          };
          await ctx.store.mutate(interaction.guildId, (d) => {
            d.data.customCommands.push(command);
          });
          return replySuccess(interaction, `Created \`${prefix}${name}\`.`);
        }

        if (!existing) return replyError(interaction, `No custom command named \`${prefix}${name}\`.`);

        if (sub === 'edit') {
          const response = interaction.options.getString('response', true);
          await ctx.store.mutate(interaction.guildId, (d) => {
            const live = d.data.customCommands.find((c) => c.id === existing.id);
            if (live) live.response = response;
          });
          return replySuccess(interaction, `Updated \`${prefix}${name}\`.`);
        }

        await ctx.store.mutate(interaction.guildId, (d) => {
          d.data.customCommands = d.data.customCommands.filter((c) => c.id !== existing.id);
        });
        return replySuccess(interaction, `Deleted \`${prefix}${name}\`.`);
      },
    }),
  ],
};
