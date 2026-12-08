import './env.js';
import { getIronSession } from 'iron-session';
import { cookies } from 'next/headers';

const DEV_SECRET = 'orbit-development-session-secret-please-replace-me-0001';

const useSecureCookies = (process.env.DASHBOARD_URL || '').toLowerCase().startsWith('https://');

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