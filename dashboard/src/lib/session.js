import './env.js';
import { getIronSession } from 'iron-session';
import { cookies } from 'next/headers';

const DEV_SECRET = 'orbit-development-session-secret-please-replace-me-0001';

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
  ttl: 60 * 60 * 24 * 7, // one week
  cookieOptions: {
    secure: useSecureCookies,
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
  },
};

export async function getSession() {
  const cookieStore = await cookies();
  return getIronSession(cookieStore, sessionOptions);
}

export async function getSessionUser() {
  const session = await getSession();
  return session.user || null;
}