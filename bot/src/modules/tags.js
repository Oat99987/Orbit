import { MessageFlags } from 'discord.js';
import { newId } from '@orbit/shared';
import { defineCommand } from '../core/commands.js';
import { baseEmbed } from '../core/embeds.js';
import { hasPermission } from '../core/permissions.js';
import { replyError, replySuccess } from '../utils/responses.js';

function found(ctx, guildId, query) {
  const tags = ctx.store.ensure(guildId).data.tags || {};
  const needle = String(query).trim().toLowerCase();
  if (tags[query]) return tags[query];
  return Object.values(tags).find((t) => t.name.toLowerCase() === needle) || null;
}

export default {
  key: 'tags',
  commands: [
    defineCommand({
      name: 'tag',
      description: 'Create and use saved snippets',
      category: 'Automation & Tools',
      feature: 'tags',
      permission: 'user',
      cooldown: 2,
      options: (b) => b
        .addSubcommand((s) => s.setName('create').setDescription('Create a tag')
          .addStringOption((o) => o.setName('name').setDescription('Short tag name').setRequired(true).setMaxLength(40))
          .addStringOption((o) => o.setName('content').setDescription('What the tag should say').setRequired(true).setMaxLength(2000)))
        .addSubcommand((s) => s.setName('edit').setDescription('Edit a tag you own')
          .addStringOption((o) => o.setName('name').setDescription('Tag name').setRequired(true).setAutocomplete(true))
          .addStringOption((o) => o.setName('content').setDescription('New content').setRequired(true).setMaxLength(2000)))
        .addSubcommand((s) => s.setName('delete').setDescription('Delete a tag you own')
          .addStringOption((o) => o.setName('name').setDescription('Tag name').setRequired(true).setAutocomplete(true)))
        .addSubcommand((s) => s.setName('get').setDescription('Show a tag')
          .addStringOption((o) => o.setName('name').setDescription('Tag name').setRequired(true).setAutocomplete(true)))
        .addSubcommand((s) => s.setName('list').setDescription('List tags in this server')),
      async autocomplete(ctx, interaction) {
        const query = interaction.options.getFocused().toLowerCase();
        const tags = Object.values(ctx.store.ensure(interaction.guildId).data.tags || {});
        return tags
          .filter((t) => t.name.toLowerCase().includes(query))
          .slice(0, 25)
          .map((t) => ({ name: t.name, value: t.name }));
      },
      async run(ctx, interaction) {
        const sub = interaction.options.getSubcommand();
        const data = ctx.store.ensure(interaction.guildId);
        const settings = data.settings.tags;
        const tags = data.data.tags || {};

        if (sub === 'list') {
          const list = Object.values(tags);
          return interaction.reply({
            embeds: [baseEmbed('cyan').setTitle('Tags').setDescription(list.length
              ? list.sort((a, b) => b.uses - a.uses).map((t) => `**${t.name}** · used ${t.uses || 0} time(s)`).join('\n')
              : 'No tags yet.')],
            flags: MessageFlags.Ephemeral,
          });
        }

        if (sub === 'create') {
          const canCreate = settings.allowMemberCreate || hasPermission(ctx, interaction, 'staff');
          if (!canCreate) return replyError(interaction, 'Only staff can create tags on this server.');
          if (Object.keys(tags).length >= (settings.maxTags || 100)) {
            return replyError(interaction, `The tag limit (${settings.maxTags || 100}) has been reached.`);
          }
          const name = interaction.options.getString('name', true).trim().toLowerCase();
          if (!/^[\w-]{1,40}$/.test(name)) return replyError(interaction, 'Tag names may only contain letters, numbers, `_` and `-`.');
          if (tags[name]) return replyError(interaction, `A tag named **${name}** already exists.`);
          const tag = {
            id: newId('tag'),
            name,
            content: interaction.options.getString('content', true),
            createdBy: interaction.user.id,
            createdAt: Date.now(),
            uses: 0,
            lastUsedAt: null,
          };
          await ctx.store.mutate(interaction.guildId, (d) => {
            d.data.tags[name] = tag;
          });
          return replySuccess(interaction, `Created tag **${name}**.`);
        }

        const query = interaction.options.getString('name', true);
        const tag = found(ctx, interaction.guildId, query);
        if (!tag) return replyError(interaction, 'No tag found with that name.');

        if (sub === 'get') {
          await ctx.store.mutate(interaction.guildId, (d) => {
            const live = d.data.tags[tag.name];
            if (live) {
              live.uses = (live.uses || 0) + 1;
              live.lastUsedAt = Date.now();
            }
          }).catch(() => {});
          return interaction.reply({ content: tag.content, allowedMentions: { parse: [] } });
        }

        const canManage = tag.createdBy === interaction.user.id || hasPermission(ctx, interaction, 'staff');
        if (!canManage) return replyError(interaction, 'Only the tag creator or staff can change this tag.');

        if (sub === 'edit') {
          const content = interaction.options.getString('content', true);
          await ctx.store.mutate(interaction.guildId, (d) => {
            const live = d.data.tags[tag.name];
            if (live) {
              live.content = content;
              live.updatedAt = Date.now();
            }
          });
          return replySuccess(interaction, `Updated tag **${tag.name}**.`);
        }

        await ctx.store.mutate(interaction.guildId, (d) => {
          delete d.data.tags[tag.name];
        });
        return replySuccess(interaction, `Deleted tag **${tag.name}**.`);
      },
    }),
  ],
};
