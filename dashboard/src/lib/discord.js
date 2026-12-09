import { lookup } from 'node:dns/promises';

const API = 'https://discord.com/api/v10';
const DEFAULT_TIMEOUT_MS = Math.max(1000, Number(process.env.DISCORD_REQUEST_TIMEOUT_MS) || 12_000);

const cache = (globalThis.__orbitDiscordCache ||= new Map());

function cacheGet(key) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (hit.expires < Date.now()) {
    cache.delete(key);
    return null;
  }
  return hit.value;
}

function cacheSet(key, value, ttlMs) {
  cache.set(key, { value, expires: Date.now() + ttlMs });
  return value;
}

export function botConfigured() {
  return Boolean(process.env.DISCORD_TOKEN && process.env.DISCORD_TOKEN !== 'your-bot-token');
}

export function oauthConfigured() {
  return Boolean(
    process.env.DISCORD_CLIENT_ID
    && process.env.DISCORD_CLIENT_SECRET
    && process.env.DISCORD_TOKEN
    && process.env.DISCORD_CLIENT_ID !== 'your-application-id',
  );
}

async function discordFetch(pathname, { token, bot = false, method = 'GET', body, timeout = DEFAULT_TIMEOUT_MS } = {}) {
  const headers = { 'User-Agent': 'OrbitDashboard/1.0' };
  if (bot) headers.Authorization = `Bot ${process.env.DISCORD_TOKEN}`;
  else if (token) headers.Authorization = `Bearer ${token}`;
  if (body) headers['Content-Type'] = 'application/x-www-form-urlencoded';

  const started = Date.now();
  let res;
  try {
    res = await fetch(`${API}${pathname}`, {
      method,
      headers,
      body,
      cache: 'no-store',
      signal: AbortSignal.timeout(timeout),
    });
  } catch (error) {
    const ms = Date.now() - started;
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
      const timeoutError = new Error(`Discord API ${method} ${pathname} timed out after ${ms}ms`);
      timeoutError.code = 'timeout';
      throw timeoutError;
    }
    const networkError = new Error(`Could not reach Discord API (${method} ${pathname}) after ${ms}ms: ${error?.message || error}`);
    networkError.code = 'network';
    throw networkError;
  }

  const ms = Date.now() - started;
  if (process.env.DISCORD_DEBUG === '1' || ms > 4000) {
    console.log(`[orbit] discord ${method} ${pathname} → ${res.status} in ${ms}ms`);
  }

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    const error = new Error(`Discord API ${res.status} for ${pathname}: ${text.slice(0, 200)}`);
    error.status = res.status;
    throw error;
  }
  if (res.status === 204) return null;
  return res.json();
}

/**
 * Lightweight reachability test used by /api/health. DNS and HTTPS are
 * measured separately because container networks often break one but not the
 * other, and that difference is what makes an OAuth callback hang.
 */
export async function probeDiscord({ timeout = 8000 } = {}) {
  let dns;
  const dnsStarted = Date.now();
  try {
    const addresses = await Promise.race([
      lookup('discord.com', { all: true }),
      new Promise((_, reject) => setTimeout(() => reject(new Error(`DNS lookup timed out after ${timeout}ms`)), timeout)),
    ]);
    dns = { ok: true, ms: Date.now() - dnsStarted, addresses: addresses.map((entry) => entry.address) };
  } catch (error) {
    dns = { ok: false, ms: Date.now() - dnsStarted, error: error?.message || String(error) };
  }

  const apiStarted = Date.now();
  try {
    const res = await fetch(`${API}/gateway`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(timeout),
    });
    return { dns, api: { ok: res.ok, status: res.status, ms: Date.now() - apiStarted } };
  } catch (error) {
    return {
      dns,
      api: {
        ok: false,
        ms: Date.now() - apiStarted,
        error: error?.name === 'TimeoutError' ? `timed out after ${timeout}ms` : error?.message || String(error),
      },
    };
  }
}

// ── OAuth2 ──────────────────────────────────────────────────────────────

export function buildAuthorizeUrl({ clientId, redirectUri, state }) {
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'identify guilds',
    state,
    prompt: 'consent',
  });
  return `https://discord.com/api/oauth2/authorize?${params.toString()}`;
}

export async function exchangeCode({ code, redirectUri }) {
  const body = new URLSearchParams({
    client_id: process.env.DISCORD_CLIENT_ID,
    client_secret: process.env.DISCORD_CLIENT_SECRET,
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri,
  });
  return discordFetch('/oauth2/token', { method: 'POST', body });
}

export function fetchOAuthUser(token) {
  return discordFetch('/users/@me', { token });
}

export function fetchOAuthGuilds(token) {
  return discordFetch('/users/@me/guilds', { token });
}

// ── Bot-token helpers ───────────────────────────────────────────────────

const CHANNEL_TYPES = {
  0: 'Text',
  2: 'Voice',
  4: 'Category',
  5: 'Announcement',
  10: 'Thread',
  11: 'Thread',
  12: 'Thread',
  13: 'Stage',
  15: 'Forum',
  16: 'Media',
};

export async function fetchGuildChannels(guildId) {
  if (!botConfigured()) return [];
  const key = `channels:${guildId}`;
  const cached = cacheGet(key);
  if (cached) return cached;
  try {
    const rows = await discordFetch(`/guilds/${guildId}/channels`, { bot: true });
    const channels = (rows || [])
      .map((c) => ({
        id: c.id,
        name: c.name,
        type: c.type,
        typeLabel: CHANNEL_TYPES[c.type] || 'Channel',
        parentId: c.parent_id || null,
        position: c.position ?? 0,
      }))
      .sort((a, b) => {
        // Categories first, then position.
        const aCat = a.type === 4 ? 0 : 1;
        const bCat = b.type === 4 ? 0 : 1;
        return aCat - bCat || a.position - b.position || a.name.localeCompare(b.name);
      });
    return cacheSet(key, channels, 60_000);
  } catch {
    return [];
  }
}

export async function fetchGuildRoles(guildId) {
  if (!botConfigured()) return [];
  const key = `roles:${guildId}`;
  const cached = cacheGet(key);
  if (cached) return cached;
  try {
    const rows = await discordFetch(`/guilds/${guildId}/roles`, { bot: true });
    const roles = (rows || [])
      .filter((r) => !r.managed)
      .map((r) => ({
        id: r.id,
        name: r.name,
        color: r.color,
        position: r.position ?? 0,
      }))
      .sort((a, b) => b.position - a.position || a.name.localeCompare(b.name));
    return cacheSet(key, roles, 60_000);
  } catch {
    return [];
  }
}

export async function fetchGuildSummary(guildId) {
  if (!botConfigured()) return null;
  const key = `guild:${guildId}`;
  const cached = cacheGet(key);
  if (cached) return cached;
  try {
    const guild = await discordFetch(`/guilds/${guildId}?with_counts=true`, { bot: true });
    const summary = {
      id: guild.id,
      name: guild.name,
      icon: guild.icon,
      memberCount: guild.approximate_member_count ?? guild.member_count ?? null,
      ownerId: guild.owner_id || null,
    };
    return cacheSet(key, summary, 60_000);
  } catch {
    return null;
  }
}

export async function fetchBotGuildIds() {
  if (!botConfigured()) return null;
  const key = 'bot-guilds';
  const cached = cacheGet(key);
  if (cached) return new Set(cached);
  try {
    const rows = await discordFetch('/users/@me/guilds', { bot: true });
    const ids = (rows || []).map((g) => g.id);
    cacheSet(key, ids, 30_000);
    return new Set(ids);
  } catch {
    return null;
  }
}

export async function fetchMemberRoleIds(guildId, userId) {
  if (!botConfigured()) return null;
  const key = `member:${guildId}:${userId}`;
  const cached = cacheGet(key);
  if (cached) return cached;
  try {
    const member = await discordFetch(`/guilds/${guildId}/members/${userId}`, { bot: true });
    const roles = member?.roles || [];
    return cacheSet(key, roles, 30_000);
  } catch {
    return null;
  }
}

export function channelLabel(channel) {
  const prefix = channel.type === 4 ? '▾' : channel.type === 2 ? '🔊' : '#';
  return `${prefix} ${channel.name}`;
}

export function roleLabel(role) {
  return `@${role.name}`;
}
