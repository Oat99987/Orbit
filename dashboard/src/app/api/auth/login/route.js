import { NextResponse } from 'next/server';
import { getSession } from '@/lib/session.js';
import { buildAuthorizeUrl, oauthConfigured } from '@/lib/discord.js';

function dashboardBase(request) {
  return (process.env.DASHBOARD_URL || new URL(request.url).origin).replace(/\/+$/, '');
}

export async function GET(request) {
  if (!oauthConfigured()) {
    return NextResponse.redirect(new URL('/login?error=config', request.url));
  }

  const redirectUri = `${dashboardBase(request)}/api/auth/callback`;
  const state = crypto.randomUUID();

  const session = await getSession();
  session.oauthState = state;
  session.oauthRedirect = redirectUri;
  await session.save();

  const url = buildAuthorizeUrl({
    clientId: process.env.DISCORD_CLIENT_ID,
    redirectUri,
    state,
  });
  return NextResponse.redirect(url);
}
