import { NextResponse } from 'next/server';
import { getSession } from '@/lib/session.js';
import { exchangeCode, fetchOAuthUser, fetchOAuthGuilds } from '@/lib/discord.js';
import { getStore } from '@/lib/store.js';
import { hasManagePermission } from '@/lib/auth.js';

export async function GET(request) {
  const url = new URL(request.url);
  const base = (process.env.DASHBOARD_URL || url.origin).replace(/\/+$/, '');

  const oauthError = url.searchParams.get('error');
  if (oauthError) {
    return NextResponse.redirect(new URL(`/login?error=${encodeURIComponent(oauthError)}`, base));
  }

  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  if (!code) return NextResponse.redirect(new URL('/login?error=missing-code', base));

  const session = await getSession();
  if (!state || state !== session.oauthState) {
    return NextResponse.redirect(new URL('/login?error=state', base));
  }

  try {
    const redirectUri = session.oauthRedirect || `${base}/api/auth/callback`;
    const token = await exchangeCode({ code, redirectUri });
    const [user, guilds] = await Promise.all([
      fetchOAuthUser(token.access_token),
      fetchOAuthGuilds(token.access_token),
    ]);

    session.user = {
      id: user.id,
      username: user.username,
      globalName: user.global_name || null,
      discriminator: user.discriminator || '0',
      avatar: user.avatar || null,
    };
    const mappedGuilds = (guilds || []).map((guild) => ({
      id: guild.id,
      name: guild.name,
      icon: guild.icon || null,
      owner: Boolean(guild.owner),
      permissions: guild.permissions || '0',
    }));

    // Keep the session cookie small (and the server picker focused) by storing
    // only guilds the user can actually manage. Guilds that grant access via an
    // Orbit admin role are included too; role membership is verified when the
    // dashboard is opened.
    const visible = mappedGuilds.filter(hasManagePermission);
    const seen = new Set(visible.map((guild) => guild.id));
    try {
      const store = await getStore();
      for (const candidate of mappedGuilds) {
        if (seen.has(candidate.id)) continue;
        if (!store.exists(candidate.id)) continue;
        let record;
        try {
          record = store.ensure(candidate.id);
        } catch {
          continue;
        }
        const permissions = record.permissions || {};
        if ((permissions.adminRoleIds || []).length || (permissions.adminUserIds || []).includes(user.id)) {
          visible.push(candidate);
          seen.add(candidate.id);
        }
      }
    } catch (error) {
      console.error('[orbit] could not inspect Orbit admin roles for the session', error);
    }

    session.guilds = visible;
    session.loggedInAt = Date.now();
    delete session.oauthState;
    delete session.oauthRedirect;
    await session.save();

    return NextResponse.redirect(new URL('/servers', base));
  } catch (error) {
    console.error('[orbit] OAuth callback failed', error);
    return NextResponse.redirect(new URL('/login?error=oauth', base));
  }
}
