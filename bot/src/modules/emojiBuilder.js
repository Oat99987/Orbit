import { MessageFlags } from 'discord.js';
import { newId, resizeEmoji } from '@orbit/shared';
import { defineCommand } from '../core/commands.js';
import { baseEmbed } from '../core/embeds.js';
import { hasPermission } from '../core/permissions.js';
import { replyError, replySuccess } from '../utils/responses.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function download(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`Download failed with status ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

function validName(name) {
  return /^[a-zA-Z0-9_]{2,32}$/.test(name);
}

export default {
  key: 'emojiBuilder',
  commands: [
    defineCommand({
      name: 'emoji',
      description: 'Create and manage server emojis',
      category: 'Automation & Tools',
      feature: 'emojiBuilder',
      permission: 'staff',
      options: (b) => b
        .addSubcommand((s) => s.setName('add').setDescription('Create an emoji from an image')
          .addStringOption((o) => o.setName('name').setDescription('Emoji name (letters, numbers, _)').setRequired(true).setMaxLength(32))
          .addAttachmentOption((o) => o.setName('image').setDescription('Image to upload (png/jpg/gif)').setRequired(true))
          .addStringOption((o) => o.setName('reason').setDescription('Audit log reason').setMaxLength(300)))
        .addSubcommand((s) => s.setName('delete').setDescription('Delete a managed emoji')
          .addStringOption((o) => o.setName('name').setDescription('Emoji name').setRequired(true).setAutocomplete(true)))
        .addSubcommand((s) => s.setName('rename').setDescription('Rename a managed emoji')
          .addStringOption((o) => o.setName('name').setDescription('Current name').setRequired(true).setAutocomplete(true))
          .addStringOption((o) => o.setName('new_name').setDescription('New name').setRequired(true).setMaxLength(32)))
        .addSubcommand((s) => s.setName('list').setDescription('List emojis created with Orbit')),
      async autocomplete(ctx, interaction) {
        const query = interaction.options.getFocused().toLowerCase();
        const emojis = ctx.store.ensure(interaction.guildId).data.emojis || [];
        return emojis
          .filter((e) => e.name.includes(query))
          .slice(0, 25)
          .map((e) => ({ name: e.name, value: e.name }));
      },
      async run(ctx, interaction) {
        const sub = interaction.options.getSubcommand();
        const data = ctx.store.ensure(interaction.guildId);
        const settings = data.settings.emojiBuilder;

        if (sub === 'list') {
          const emojis = data.data.emojis || [];
          return interaction.reply({
            embeds: [baseEmbed('cyan').setTitle('Orbit emojis').setDescription(emojis.length
              ? emojis.map((e) => {
                const live = interaction.guild.emojis.cache.get(e.emojiId);
                return `${live || ''} **${e.name}**${live ? '' : ' *(deleted)*'} · \`${e.emojiId}\``;
              }).join('\n')
              : 'No emojis created with Orbit yet.')],
            flags: MessageFlags.Ephemeral,
          });
        }

        const name = interaction.options.getString('name', true);
        const record = (data.data.emojis || []).find((e) => e.name === name || e.emojiId === name);
        if (!record) return replyError(interaction, 'No Orbit-managed emoji found with that name.');

        if (sub === 'delete') {
          if (!hasPermission(ctx, interaction, 'admin')) return replyError(interaction, 'You need **Manage Server** to delete emojis.');
          const live = interaction.guild.emojis.cache.get(record.emojiId);
          if (live) await live.delete('Deleted via Orbit').catch(() => {});
          await ctx.store.mutate(interaction.guildId, (d) => {
            d.data.emojis = d.data.emojis.filter((e) => e.id !== record.id);
          });
          return replySuccess(interaction, `Deleted emoji **${record.name}**.`);
        }

        if (sub === 'rename') {
          const newName = interaction.options.getString('new_name', true);
          if (!validName(newName)) return replyError(interaction, 'The new name must be 2-32 letters, numbers or underscores.');
          const live = interaction.guild.emojis.cache.get(record.emojiId);
          if (!live) return replyError(interaction, 'That emoji no longer exists on Discord.');
          const renamed = await live.edit({ name: newName, reason: `Renamed by ${interaction.user.tag}` }).catch(() => null);
          if (!renamed) return replyError(interaction, 'Discord rejected the rename.');
          await ctx.store.mutate(interaction.guildId, (d) => {
            const target = d.data.emojis.find((e) => e.id === record.id);
            if (target) target.name = newName;
          });
          return replySuccess(interaction, `Renamed emoji to **${newName}**.`);
        }

        // add
        if (!validName(name)) return replyError(interaction, 'Emoji names must be 2-32 letters, numbers or underscores.');
        if (interaction.guild.emojis.cache.some((e) => e.name === name)) {
          return replyError(interaction, 'An emoji with that name already exists.');
        }
        const attachment = interaction.options.getAttachment('image', true);
        if (attachment.size > 5 * 1024 * 1024) return replyError(interaction, 'That image is larger than 5 MB.');

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        let buffer;
        try {
          buffer = await download(attachment.url);
        } catch (err) {
          ctx.logger.debug('Emoji download failed', err);
          return interaction.editReply({ content: '❌ I could not download that attachment.' });
        }

        let emoji;
        try {
          const resized = attachment.contentType === 'image/gif'
            ? buffer
            : await resizeEmoji(buffer, { width: settings.maxWidth || 128, height: settings.maxHeight || 128 });
          emoji = await interaction.guild.emojis.create({
            attachment: resized,
            name,
            reason: interaction.options.getString('reason') || `Created by ${interaction.user.tag}`,
          });
        } catch (err) {
          ctx.logger.error('Emoji creation failed', err);
          return interaction.editReply({ content: `❌ Discord rejected the emoji: ${String(err.message || err).slice(0, 200)}` });
        }

        await ctx.store.mutate(interaction.guildId, (d) => {
          d.data.emojis.push({
            id: newId('emoji'),
            name: emoji.name,
            emojiId: emoji.id,
            url: emoji.imageURL?.() || emoji.url,
            createdBy: interaction.user.id,
            createdAt: Date.now(),
          });
        });
        // Discord needs a moment before the emoji can be used in messages.
        await sleep(200);
        return interaction.editReply({ content: `✅ Created emoji ${emoji} as **${emoji.name}**.` });
      },
    }),
  ],
};
