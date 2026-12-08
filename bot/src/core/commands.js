import { SlashCommandBuilder, MessageFlags } from 'discord.js';
import { formatDuration, FEATURE_MAP } from '@orbit/shared';
import { cooldowns } from './cooldowns.js';
import { checkCommandOverrides, hasPermission, permissionLabel } from './permissions.js';
import { replyError } from '../utils/responses.js';

/**
 * Declare a slash command.
 *
 * @param {object} def
 * @param {string} def.name
 * @param {string} def.description
 * @param {string} def.category
 * @param {string|null} def.feature  feature key that gates the command
 * @param {'user'|'staff'|'mod'|'admin'} def.permission
 * @param {number} def.cooldown seconds
 * @param {string} def.usage
 * @param {(builder: SlashCommandBuilder) => SlashCommandBuilder} def.options
 * @param {(ctx: object, interaction: import('discord.js').ChatInputCommandInteraction) => Promise<any>} def.run
 */
export function defineCommand(def) {
  return {
    category: 'General',
    feature: null,
    permission: 'user',
    cooldown: 3,
    usage: null,
    options: (builder) => builder,
    ...def,
    usage: def.usage || `/${def.name}`,
  };
}

export function buildSlashData(command, { localizations } = {}) {
  const builder = new SlashCommandBuilder()
    .setName(command.name)
    .setDescription(command.description)
    .setDMPermission(false);
  command.options(builder);
  if (localizations) builder.setNameLocalizations(localizations);
  return builder.toJSON();
}

export async function handleCommand(ctx, interaction) {
  const command = ctx.commands.get(interaction.commandName);
  if (!command) return replyError(interaction, 'Unknown command. Try `/help`.');

  if (!interaction.guildId) {
    return replyError(interaction, 'This command can only be used inside a server.');
  }

  if (command.feature && !ctx.store.isEnabled(interaction.guildId, command.feature)) {
    const label = FEATURE_MAP[command.feature]?.name || command.feature;
    return replyError(interaction, `The **${label}** feature is disabled on this server. A server manager can enable it from the dashboard.`);
  }

  if (!hasPermission(ctx, interaction, command.permission)) {
    return replyError(interaction, `You need **${permissionLabel(command.permission)}** permission to use this command.`);
  }

  const overrideError = checkCommandOverrides(ctx, interaction, command.name);
  if (overrideError) return replyError(interaction, overrideError);

  const guild = ctx.store.ensure(interaction.guildId);
  const overrideSeconds = guild.permissions.commandOverrides?.[command.name]?.cooldownSeconds;
  const cooldownSeconds = Number.isFinite(overrideSeconds) ? overrideSeconds : command.cooldown;

  const key = `${interaction.guildId}:${interaction.user.id}:${command.name}`;
  const remaining = cooldowns.check(key, cooldownSeconds * 1000);
  if (remaining > 0) {
    return replyError(interaction, `Slow down — try again in **${formatDuration(remaining)}**.`);
  }

  await command.run(ctx, interaction);

  if (ctx.store.isEnabled(interaction.guildId, 'stats')) {
    ctx.store.mutate(interaction.guildId, (data) => {
      data.data.stats.totals.commands += 1;
    }).catch((err) => ctx.logger.debug('command stat failed', err));
  }
}

export async function handleAutocomplete(ctx, interaction) {
  const command = ctx.commands.get(interaction.commandName);
  if (!command?.autocomplete) return interaction.respond([]).catch(() => {});
  try {
    const choices = await command.autocomplete(ctx, interaction);
    return interaction.respond((choices || []).slice(0, 25).map((c) => (
      typeof c === 'string' ? { name: c.slice(0, 100), value: c.slice(0, 100) } : c
    )));
  } catch (err) {
    ctx.logger.debug(`Autocomplete failed for ${command.name}`, err);
    return interaction.respond([]).catch(() => {});
  }
}

export function registerInteractionHandler(ctx) {
  ctx.client.on('interactionCreate', async (interaction) => {
    try {
      if (interaction.isChatInputCommand()) {
        await handleCommand(ctx, interaction);
      } else if (interaction.isAutocomplete()) {
        await handleAutocomplete(ctx, interaction);
      } else if (interaction.isButton() || interaction.isAnySelectMenu() || interaction.isModalSubmit()) {
        await handleComponent(ctx, interaction);
      }
    } catch (err) {
      ctx.logger.error(`Interaction failed (${interaction.isChatInputCommand() ? interaction.commandName : interaction.customId || 'unknown'})`, err);
      await failGracefully(interaction);
    }
  });
}

export async function handleComponent(ctx, interaction) {
  const [namespace, action] = String(interaction.customId).split(':');
  const key = `${namespace}:${action}`;
  const entry = ctx.interactions.get(key);
  if (!entry) {
    ctx.logger.debug(`No handler for component ${interaction.customId}`);
    return;
  }
  if (interaction.guildId && entry.feature && !ctx.store.isEnabled(interaction.guildId, entry.feature)) {
    return replyError(interaction, 'That feature is currently disabled on this server.');
  }
  await entry.fn(ctx, interaction);
}

async function failGracefully(interaction) {
  const payload = { content: '⚠️ Something went wrong while running that action. Please try again in a moment.', flags: MessageFlags.Ephemeral };
  try {
    if (interaction.replied) await interaction.followUp(payload);
    else if (interaction.deferred) await interaction.editReply({ content: payload.content });
    else if (interaction.isRepliable()) await interaction.reply(payload);
  } catch {
    /* interaction expired — nothing to do */
  }
}
