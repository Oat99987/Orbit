import { NextResponse } from 'next/server';
import { getSession } from '@/lib/session.js';
import { buildAuthorizeUrl } from '@/lib/discord.js';
import { resolvePublicBase } from '@/lib/public-url.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request) {
  console.log('[orbit] oauth login: start');

  const base = resolvePublicBase(request);
  const clientId = process.env.DISCORD_CLIENT_ID;
  // A same-origin path to return to after sign-in (used by the appeals page).
  const requestedNext = new URL(request.url).searchParams.get('next') || '';
  const next = /^\/(?!\/)[^\s]{0,300}$/.test(requestedNext) ? requestedNext : null;

  if (!clientId || !process.env.DISCORD_CLIENT_SECRET) {
    console.log('[orbit] oauth login: missing DISCORD_CLIENT_ID or DISCORD_CLIENT_SECRET');
    return NextResponse.redirect(new URL('/login?error=config', base));
  }

  const redirectUri = `${base}/api/auth/callback`;
  const state = crypto.randomUUID();

  // This line is the fastest way to spot a redirect-URI mismatch: the exact
  // value must also be listed in Discord Developer Portal → OAuth2 → Redirects.
  console.log(`[orbit] oauth login: redirect_uri=${redirectUri}`);
  try {
    const parsed = new URL(redirectUri);
    if (parsed.pathname !== '/api/auth/callback') {
      console.warn('[orbit] oauth login: DASHBOARD_URL contains a path. Use only the origin, for example https://orbit.example.com');
    }
    if (parsed.protocol !== 'https:' && !/^(localhost|127\.0\.0\.1)$/i.test(parsed.hostname)) {
      console.warn('[orbit] oauth login: Discord expects an HTTPS redirect URI outside localhost. Use the host\'s HTTPS subdomain, not a raw http:// address.');
    }
  } catch {
    console.warn(`[orbit] oauth login: DASHBOARD_URL is not a valid URL: ${base}`);
  }

  console.log('[orbit] oauth login: getting session');
  const session = await getSession();
  session.oauthState = state;
  session.oauthRedirect = redirectUri;
  if (next) session.oauthNext = next;
  else delete session.oauthNext;

  console.log('[orbit] oauth login: saving session');
  await session.save();

  console.log('[orbit] oauth login: redirecting to Discord');
  return NextResponse.redirect(buildAuthorizeUrl({ clientId, redirectUri, state }));
}
