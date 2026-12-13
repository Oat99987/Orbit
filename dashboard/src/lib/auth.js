import { redirect } from 'next/navigation';
import { getSessionData } from './session.js';
import { getStore } from './store.js';
import { fetchMemberRoleIds } from './discord.js';

const MANAGE_GUILD = 1n << 5n;
const ADMINISTRATOR = 1n << 3n;

/** Does this OAuth guild entry include Manage Server or Administrator? */
export function hasManagePermission(guild) {
  if (!guild) return false;
  if (guild.owner) return true;
  try {
    const bits = BigInt(guild.permissions || '0');
    return (bits & MANAGE_GUILD) === MANAGE_GUILD || (bits & ADMINISTRATOR) === ADMINISTRATOR;
  } catch {
    return false;
  }
}

/** Guilds the signed-in user may open in the dashboard (already filtered at login). */
export function manageableGuilds(viewer) {
  return [...(viewer?.guilds || [])]
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function getViewer() {
  const data = await getSessionData();
  if (!data?.user) return null;
  return {
    user: data.user,
    guilds: data.guilds || [],
    session: data,
  };
}

export async function requireViewer() {
  const viewer = await getViewer();
  if (!viewer) redirect('/login');
  return viewer;
}

/**
 * A user may manage a guild when their OAuth permissions include Manage
 * Server, they own it, or they hold one of the guild's configured dashboard
 * admin roles (`guild.permissions.adminRoleIds`). The latter is checked with
 * the bot token because OAuth does not expose server roles.
 */
export async function canManageGuild(viewer, guildId) {
  if (!viewer?.user) return false;
  const guild = (viewer.guilds || []).find((g) => g.id === guildId);
  if (!guild) return false;
  if (hasManagePermission(guild)) return true;

  try {
    const store = await getStore();
    const record = store.ensure(guildId);
    const permissions = record.permissions || {};
    if ((permissions.adminUserIds || []).includes(viewer.user.id)) return true;
    const adminRoleIds = permissions.adminRoleIds || [];
    if (!adminRoleIds.length) return false;
    const memberRoles = await fetchMemberRoleIds(guildId, viewer.user.id);
    if (!memberRoles) return false;
    return adminRoleIds.some((id) => memberRoles.includes(id));
  } catch {
    return false;
  }
}

export async function requireGuildAccess(guildId) {
  const viewer = await requireViewer();
  if (!(await canManageGuild(viewer, guildId))) redirect('/servers?denied=1');
  return viewer;
}
