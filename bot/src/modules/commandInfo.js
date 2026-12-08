import { MessageFlags } from 'discord.js';
import { CATEGORIES, FEATURE_MAP, formatDuration } from '@orbit/shared';
import { defineCommand } from '../core/commands.js';
import { baseEmbed } from '../core/embeds.js';
import { permissionLabel } from '../core/permissions.js';
import { defer } from '../utils/responses.js';

function featureStatus(ctx, guildId, command) {
  if (!command.feature) return 'Always available';
  const feature = FEATURE_MAP[command.feature];
  const enabled = ctx.store.isEnabled(guildId, command.feature);
  return `${enabled ? '🟢 enabled' : '🔴 disabled'} · ${feature?.name || command.feature}`;
}

function availableCommands(ctx, guildId) {
  return [...ctx.commands.values()].filter((command) => (
    !command.feature || ctx.store.isEnabled(guildId, command.feature)
  ));
}

function prefixInfo(ctx, guildId) {
  const guild = ctx.store.ensure(guildId);
  return {
    enabled: guild.features.prefixCommands !== false,
    prefix: guild.settings.prefixCommands?.prefix || '!',
  };
}

export default {
  key: 'commandInfo',
  commands: [
    defineCommand({
      name: 'help',
      description: 'Browse every command and its usage',
      category: 'Insights',
      feature: 'commandInfo',
      permission: 'user',
      cooldown: 3,
      options: (b) => b.addStringOption((o) => o
        .setName('command')
        .setDescription('Show details for one command')
        .setAutocomplete(true)),
      async autocomplete(ctx, interaction) {
        const query = interaction.options.getFocused().toLowerCase();
        return availableCommands(ctx, interaction.guildId)
          .filter((c) => c.name.includes(query))
          .slice(0, 25)
          .map((c) => ({ name: `/${c.name} — ${c.description.slice(0, 60)}`, value: c.name }));
      },
      async run(ctx, interaction) {
        await defer(interaction, true);
        const query = interaction.options.getString('command');
        const guild = ctx.store.ensure(interaction.guildId);
        const settings = guild.settings.commandInfo;
        const prefix = prefixInfo(ctx, interaction.guildId);

        if (query) {
          const command = ctx.commands.get(query.toLowerCase());
          if (!command || (command.feature && !ctx.store.isEnabled(interaction.guildId, command.feature))) {
            return interaction.editReply({ content: `No enabled command named **/${query}**.` });
          }
          const embed = baseEmbed('cyan')
            .setTitle(`/${command.name}`)
            .setDescription(command.description)
            .addFields(
              { name: 'Category', value: command.category, inline: true },
              { name: 'Permission', value: permissionLabel(command.permission), inline: true },
              { name: 'Cooldown', value: command.cooldown ? `${command.cooldown}s` : 'none', inline: true },
              { name: 'Usage', value: `\`${command.usage}\`` },
            );
          if (prefix.enabled) {
            embed.addFields({ name: 'Prefix', value: `\`${prefix.prefix}${command.name}\``, inline: true });
          }
          if (settings.showFeatureStatus) {
            embed.addFields({ name: 'Feature', value: featureStatus(ctx, interaction.guildId, command) });
          }
          return interaction.editReply({ embeds: [embed] });
        }

        const commands = availableCommands(ctx, interaction.guildId);
        const hidden = [...ctx.commands.values()].length - commands.length;
        const categories = new Set(commands.map((command) => command.category));
        const hint = prefix.enabled
          ? `Use \`/help command:<name>\` or \`${prefix.prefix}help <name>\` for details.`
          : 'Use `/help command:<name>` for details.';
        const embed = baseEmbed('cyan')
          .setTitle('Orbit commands')
          .setDescription(`**${commands.length}** commands across **${categories.size}** categories.\n${hint}${hidden ? `\n${hidden} command(s) are hidden because their module is off.` : ''}`)
          .setFooter({ text: 'Toggle features any time from the dashboard.' });

        for (const category of CATEGORIES) {
          const list = commands.filter((c) => c.category === category.name);
          if (!list.length) continue;
          const value = list
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((c) => `\`/${c.name}\``)
            .join(' · ');
          embed.addFields({ name: `${category.icon} ${category.name}`, value: value.length > 1024 ? `${value.slice(0, 1021)}…` : value });
        }
        return interaction.editReply({ embeds: [embed] });
      },
    }),

    defineCommand({
      name: 'ping',
      description: 'Check the bot latency and uptime',
      category: 'Insights',
      feature: 'commandInfo',
      permission: 'user',
      cooldown: 3,
      async run(ctx, interaction) {
        const uptime = formatDuration(Date.now() - ctx.startedAt);
        const shard = interaction.client.shard;
        const embed = baseEmbed('cyan')
          .setTitle('🏓 Pong!')
          .addFields(
            { name: 'WebSocket', value: `${Math.round(interaction.client.ws.ping)} ms`, inline: true },
            { name: 'Uptime', value: uptime, inline: true },
            { name: 'Shard', value: shard ? `${shard.ids.join(',')} / ${shard.count}` : 'single', inline: true },
            { name: 'Guilds', value: String(interaction.client.guilds.cache.size), inline: true },
          );
        return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      },
    }),
  ],
};
