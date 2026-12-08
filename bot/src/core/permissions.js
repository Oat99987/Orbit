import { PermissionFlagsBits } from 'discord.js';

const LEVEL_ORDER = ['user', 'staff', 'mod', 'admin'];

function roleIdsOf(member) {
  if (!member) return [];
  if (Array.isArray(member.roles)) return member.roles;
  return [...(member.roles?.cache?.keys?.() || [])];
}

function hasAnyRole(member, roleIds = []) {
  if (!roleIds?.length) return false;
  const owned = new Set(roleIdsOf(member));
  return roleIds.some((id) => owned.has(id));
}

/**
 * Permission levels:
 *  - user:  everyone
 *  - staff: ticket staff, moderator role, Manage Messages
 *  - mod:   moderator role, Manage Messages/Kick/Ban
 *  - admin: Administrator, Manage Server, configured admin roles/users
 *
 * Per-command overrides in `guild.permissions.commandOverrides` are applied
 * on top of the base level.
 */
export function hasPermission(ctx, interaction, level = 'user') {
  if (level === 'user') return true;
  const member = interaction.member;
  if (!member) return false;
  if (member.permissions?.has?.(PermissionFlagsBits.Administrator)) return true;

  const guild = ctx.store.ensure(interaction.guildId);
  const userId = interaction.user?.id;
  if (guild.permissions.adminUserIds?.includes(userId)) return true;

  const isAdmin = member.permissions?.has?.(PermissionFlagsBits.ManageGuild)
    || hasAnyRole(member, guild.permissions.adminRoleIds);
  if (level === 'admin') return Boolean(isAdmin);
  if (isAdmin) return true;

  const modRole = guild.settings.moderation?.moderatorRoleId;
  const staffRoles = guild.settings.tickets?.staffRoleIds || [];

  if (level === 'mod') {
    return Boolean(
      member.permissions?.has?.(PermissionFlagsBits.ManageMessages)
      || member.permissions?.has?.(PermissionFlagsBits.KickMembers)
      || member.permissions?.has?.(PermissionFlagsBits.BanMembers)
      || hasAnyRole(member, [modRole]),
    );
  }

  if (level === 'staff') {
    return Boolean(
      member.permissions?.has?.(PermissionFlagsBits.ManageMessages)
      || hasAnyRole(member, [modRole, ...staffRoles]),
    );
  }

  return false;
}

/**
 * Apply per-command and per-channel overrides. Returns null when allowed,
 * or a human-readable denial reason.
 */
export function checkCommandOverrides(ctx, interaction, commandName) {
  const guild = ctx.store.ensure(interaction.guildId);
  const member = interaction.member;
  const isAdmin = member?.permissions?.has?.(PermissionFlagsBits.Administrator)
    || guild.permissions.adminUserIds?.includes(interaction.user.id);

  const override = guild.permissions.commandOverrides?.[commandName];
  if (override && !isAdmin) {
    const owned = new Set(roleIdsOf(member));
    if (override.deniedRoles?.some((id) => owned.has(id))) {
      return 'You are not allowed to use this command.';
    }
    if (override.allowedRoles?.length && !override.allowedRoles.some((id) => owned.has(id))) {
      return 'You do not have one of the roles required for this command.';
    }
    if (override.allowedChannels?.length && !override.allowedChannels.includes(interaction.channelId)) {
      return 'This command cannot be used in this channel.';
    }
  }

  const channel = guild.permissions.channelOverrides?.[interaction.channelId];
  if (channel?.disabledCommands?.includes(commandName) && !isAdmin) {
    return 'This command is disabled in this channel.';
  }
  return null;
}

export function permissionLabel(level) {
  switch (level) {
    case 'admin': return 'Manage Server';
    case 'mod': return 'Moderator';
    case 'staff': return 'Staff';
    default: return 'Everyone';
  }
}

export function highestLevel(a, b) {
  return LEVEL_ORDER.indexOf(a) >= LEVEL_ORDER.indexOf(b) ? a : b;
}
