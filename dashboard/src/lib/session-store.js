import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { resolveDataDir } from './store.js';

/**
 * Server-side dashboard sessions.
 *
 * The iron-session cookie only stores an opaque random `sid`. The user profile
 * and the (potentially very large) list of manageable guilds live here, on
 * disk, so the cookie never approaches the browser's ~4 KB limit. This was the
 * root cause of the OAuth callback failing with
 * "iron-session: Cookie length is too big".
 *
 * The file lives beside the guild store so the single-container deployment
 * keeps everything on the same persistent volume. It is intentionally
 * independent of SQLite: sessions must be readable even while the guild store
 * is still opening.
 */

const TTL_MS = 60 * 60 * 24 * 7 * 1000; // one week, matches the cookie ttl
const MAX_SESSIONS = 10_000;
const FILE_NAME = 'dashboard-sessions.json';

const globalRef = globalThis;

function state() {
  if (!globalRef.__orbitSessions) {
    globalRef.__orbitSessions = {
      loaded: false,
      sessions: new Map(),
      chain: Promise.resolve(),
    };
  }
  return globalRef.__orbitSessions;
}

function sessionFile() {
  return path.join(resolveDataDir(), FILE_NAME);
}

function ensureLoaded() {
  const current = state();
  if (current.loaded) return current;
  current.loaded = true;
  try {
    const parsed = JSON.parse(fs.readFileSync(sessionFile(), 'utf8'));
    const now = Date.now();
    for (const [id, record] of Object.entries(parsed?.sessions || {})) {
      if (record && typeof record === 'object' && record.expiresAt > now) {
        current.sessions.set(id, record);
      }
    }
  } catch {
    /* first run, unreadable file, or a corrupt cache — start empty */
  }
  return current;
}

function prune(current) {
  const now = Date.now();
  for (const [id, record] of current.sessions) {
    if (!record || record.expiresAt <= now) current.sessions.delete(id);
  }
  if (current.sessions.size > MAX_SESSIONS) {
    const ordered = [...current.sessions.entries()]
      .sort((a, b) => (a[1].updatedAt || 0) - (b[1].updatedAt || 0));
    const remove = ordered.length - MAX_SESSIONS;
    for (let index = 0; index < remove; index += 1) {
      current.sessions.delete(ordered[index][0]);
    }
  }
}

function snapshot() {
  const current = ensureLoaded();
  const sessions = {};
  for (const [id, record] of current.sessions) sessions[id] = record;
  return { version: 1, sessions };
}

function persist() {
  const current = ensureLoaded();
  const payload = JSON.stringify(snapshot());
  current.chain = current.chain
    .then(async () => {
      const file = sessionFile();
      await fsp.mkdir(path.dirname(file), { recursive: true });
      const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
      await fsp.writeFile(tmp, payload, 'utf8');
      await fsp.rename(tmp, file);
    })
    .catch(() => {
      /* a failed session write must never break sign-in */
    });
  return current.chain;
}

export async function createServerSession({ user, guilds, loggedInAt = Date.now() }) {
  const current = ensureLoaded();
  const id = `sess_${crypto.randomBytes(24).toString('base64url')}`;
  const now = Date.now();
  current.sessions.set(id, {
    user,
    guilds: Array.isArray(guilds) ? guilds : [],
    loggedInAt,
    createdAt: now,
    updatedAt: now,
    expiresAt: now + TTL_MS,
  });
  prune(current);
  await persist();
  return id;
}

export function readServerSession(id) {
  if (!id) return null;
  const current = ensureLoaded();
  const record = current.sessions.get(id);
  if (!record) return null;
  if (record.expiresAt <= Date.now()) {
    current.sessions.delete(id);
    persist();
    return null;
  }
  return record;
}

export async function updateServerSession(id, patch) {
  if (!id) return null;
  const current = ensureLoaded();
  const record = current.sessions.get(id);
  if (!record) return null;
  Object.assign(record, patch, { updatedAt: Date.now() });
  await persist();
  return record;
}

export async function deleteServerSession(id) {
  if (!id) return;
  const current = ensureLoaded();
  if (current.sessions.delete(id)) await persist();
}
