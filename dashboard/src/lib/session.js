import './env.js';
import { getIronSession } from 'iron-session';
import { cookies } from 'next/headers';
import {
  createServerSession,
  deleteServerSession,
  readServerSession,
} from './session-store.js';

const DEV_SECRET = 'orbit-development-session-secret-please-replace-me-0001';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30;

const dashboardUrl = process.env.DASHBOARD_URL || '';
const cookieSecureOverride = (process.env.COOKIE_SECURE || '').toLowerCase();
let dashboardIsLocal = false;
try {
  const hostname = new URL(dashboardUrl).hostname.toLowerCase().replace(/^\[|\]$/g, '');
  dashboardIsLocal = ['localhost', '127.0.0.1', '::1'].includes(hostname);
} catch {
  dashboardIsLocal = false;
}
const useSecureCookies = cookieSecureOverride === 'true'
  || (cookieSecureOverride !== 'false' && (
    dashboardUrl.toLowerCase().startsWith('https://')
    || process.env.NODE_ENV === 'production'
    || Boolean(dashboardUrl && !dashboardIsLocal)
  ));

/**
 * Dashboard session options. The cookie is encrypted with iron-session and
 * only ever stored httpOnly. In production you must provide SESSION_SECRET
 * (32+ characters) via the environment.
 */
export const sessionOptions = {
  cookieName: 'orbit_dashboard_session',
  password: process.env.SESSION_SECRET || DEV_SECRET,
  ttl: SESSION_TTL_SECONDS,
  cookieOptions: {
    secure: useSecureCookies,
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_TTL_SECONDS - 60,
  },
};

export async function getSession() {
  const cookieStore = await cookies();
  return getIronSession(cookieStore, sessionOptions);
}

/**
 * Resolve the signed-in viewer from the small cookie + the server-side session
 * record. Legacy cookies that still inline `user`/`guilds` are accepted so an
 * existing sign-in survives the upgrade.
 */
export async function getSessionData() {
  const session = await getSession();
  if (session.sid) {
    const record = readServerSession(session.sid);
    if (record) {
      return {
        user: record.user,
        guilds: record.guilds || [],
        loggedInAt: record.loggedInAt || null,
        sid: session.sid,
        session,
      };
    }
    // The server record expired or was pruned: force a fresh login.
    delete session.sid;
    return null;
  }
  if (session.user) {
    return {
      user: session.user,
      guilds: session.guilds || [],
      loggedInAt: session.loggedInAt || null,
      sid: null,
      session,
    };
  }
  return null;
}

/**
 * Store the profile and guild list server-side and leave only a random id in
 * the encrypted cookie. Keeps the cookie tiny regardless of how many servers
 * the user can manage.
 */
export async function setSessionData(session, { user, guilds, loggedInAt = Date.now() }) {
  if (session.sid) await deleteServerSession(session.sid);
  const sid = await createServerSession({ user, guilds, loggedInAt });
  session.sid = sid;
  delete session.user;
  delete session.guilds;
  delete session.loggedInAt;
  return sid;
}

export async function clearSessionData(session) {
  if (session.sid) await deleteServerSession(session.sid);
  delete session.sid;
  delete session.user;
  delete session.guilds;
  delete session.loggedInAt;
}

export async function getSessionUser() {
  const data = await getSessionData();
  return data?.user || null;
}