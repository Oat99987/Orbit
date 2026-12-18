import { PermissionFlagsBits } from 'discord.js';
import { resolveColor } from '../core/embeds.js';

const MESSAGE_PERMISSIONS = [
  'SendMessages',
  'SendMessagesInThreads',
  'CreatePublicThreads',
  'CreatePrivateThreads',
];

function manageableRole(guild, member, role) {
  const me = guild.members.me;
  if (!role || role.id === guild.id) return false;
  if (role.managed) return false;
  if (member.id === guild.ownerId) return false;
  if (me?.roles?.highest && role.position >= me.roles.highest.position) return false;
  if (member.roles?.highest && role.position >= member.roles.highest.position) return false;
  return true;
}

/** Resolve (and optionally create) a feature's detention role. */
export async function resolveDetentionRole(ctx, guild, featureKey, { roleId, roleName, autoCreateRole = true } = {}) {
  let role = roleId ? guild.roles.cache.get(roleId) : null;
  if (role) return role;

  const name = String(roleName || '').trim() || 'Restricted';
  const existing = guild.roles.cache.find((entry) => entry.name.toLowerCase() === name.toLowerCase());
  if (existing) {
    if (existing.id !== roleId) {
      await ctx.store.mutate(guild.id, (data) => {
        data.settings[featureKey].roleId = existing.id;
      });
    }
    return existing;
  }
  if (!autoCreateRole) return null;

  role = await guild.roles.create({
    name,
    permissions: [],
    reason: `Orbit ${featureKey} role`,
  }).catch((err) => {
    ctx.logger.warn(`Could not create ${featureKey} role in ${guild.id}`, err);
    return null;
  });
  if (role) {
    await ctx.store.mutate(guild.id, (data) => {
      data.settings[featureKey].roleId = role.id;
    });
  }
  return role;
}

export function hasImmuneRole(member, immuneRoleIds = []) {
  if (!member) return false;
  if (member.id === member.guild.ownerId) return true;
  return immuneRoleIds.some((id) => member.roles.cache.has(id));
}

/** Snapshot and remove the member's current roles (except managed/unassignable ones). */
export async function stripMemberRoles(guild, member, keepRoleIds = []) {
  const keep = new Set(keepRoleIds.filter(Boolean));
  const saved = [];
  for (const role of member.roles.cache.values()) {
    if (role.id === guild.id || keep.has(role.id)) continue;
    if (!manageableRole(guild, member, role)) continue;
    saved.push(role.id);
  }
  if (saved.length) {
    await member.roles.remove(saved, 'Role detention').catch(() => {});
  }
  return saved;
}

export async function restoreMemberRoles(guild, member, roleIds = [], keepRoleIds = []) {
  const keep = new Set(keepRoleIds.filter(Boolean));
  const restored = [];
  for (const id of roleIds || []) {
    if (keep.has(id)) continue;
    const role = guild.roles.cache.get(id) || (await guild.roles.fetch(id).catch(() => null));
    if (!role || !manageableRole(guild, member, role)) continue;
    restored.push(role.id);
  }
  if (restored.length) {
    await member.roles.add(restored, 'Detention lifted').catch(() => {});
  }
  return restored;
}

function overwritePatch({ visible, blockSeeChannels, restrictSend, isJail }) {
  const patch = {};
  patch.ViewChannel = visible ? true : (blockSeeChannels ? false : null);
  for (const key of MESSAGE_PERMISSIONS) {
    patch[key] = restrictSend ? Boolean(isJail && visible) : null;
  }
  if (restrictSend) patch.Speak = Boolean(isJail && visible);
  else patch.Speak = null;
  return patch;
}

async function inChunks(items, size, worker) {
  for (let index = 0; index < items.length; index += size) {
    await Promise.allSettled(items.slice(index, index + size).map(worker));
  }
}

/**
 * Apply channel overwrites for a detention role.
 * `blockSeeChannels` hides every channel except `visibleChannelIds` (+ jail).
 * `restrictSend` denies messaging outside `jailChannelId` (and visible channels when jailed).
 */
export async function applyDetentionOverwrites(ctx, guild, role, {
  visibleChannelIds = [],
  jailChannelId = null,
  blockSeeChannels = false,
  restrictSend = true,
} = {}) {
  if (!role) return { updated: 0 };
  const visible = new Set(visibleChannelIds.filter(Boolean));
  if (jailChannelId) visible.add(jailChannelId);

  const channels = [...guild.channels.cache.values()].filter((channel) => channel.type !== 4);
  let updated = 0;
  await inChunks(channels, 5, async (channel) => {
    if (!channel.permissionOverwrites) return;
    const isVisible = visible.has(channel.id);
    const isJail = jailChannelId === channel.id;
    if (!blockSeeChannels && !restrictSend) return;
    const patch = overwritePatch({ visible: isVisible, blockSeeChannels, restrictSend, isJail });
    await channel.permissionOverwrites.edit(role, patch).then(() => { updated += 1; }).catch(() => {});
  });
  return { updated };
}

/** Clear the overwrites Orbit applied for a detention role. */
export async function clearDetentionOverwrites(ctx, guild, role) {
  if (!role) return { updated: 0 };
  const channels = [...guild.channels.cache.values()].filter((channel) => channel.type !== 4);
  let updated = 0;
  await inChunks(channels, 5, async (channel) => {
    if (!channel.permissionOverwrites?.cache?.has(role.id)) return;
    await channel.permissionOverwrites.edit(role, {
      ViewChannel: null,
      SendMessages: null,
      SendMessagesInThreads: null,
      CreatePublicThreads: null,
      CreatePrivateThreads: null,
      Speak: null,
    }).then(() => { updated += 1; }).catch(() => {});
  });
  return { updated };
}

export async function assignDetentionRole(ctx, guild, member, role, reason = 'Detention') {
  if (!role) return false;
  return member.roles.add(role, reason).then(() => true).catch((err) => {
    ctx.logger.warn(`Could not assign role ${role.id} in ${guild.id}`, err);
    return false;
  });
}

export function hexColor(value, fallback = '#EF4444') {
  try {
    return resolveColor(value || fallback, 0xef4444);
  } catch {
    return 0xef4444;
  }
}

export { PermissionFlagsBits };
