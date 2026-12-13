import { NextResponse } from 'next/server';
import { getSession, setSessionData } from '@/lib/session.js';
import { exchangeCode, fetchOAuthUser, fetchOAuthGuilds } from '@/lib/discord.js';
import { getStore } from '@/lib/store.js';
import { hasManagePermission } from '@/lib/auth.js';
import { resolvePublicBase } from '@/lib/public-url.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request) {
  const url = new URL(request.url);
  const base = resolvePublicBase(request);
  const started = Date.now();
  const stage = (name) => console.log(`[orbit] oauth callback: ${name} (+${Date.now() - started}ms)`);

  stage('start');

  const oauthError = url.searchParams.get('error');
  if (oauthError) {
    console.log(`[orbit] oauth callback: Discord returned error=${oauthError}`);
    return NextResponse.redirect(new URL(`/login?error=${encodeURIComponent(oauthError)}`, base));
  }

  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  if (!code) return NextResponse.redirect(new URL('/login?error=missing-code', base));

  const session = await getSession();
  if (!state || state !== session.oauthState) {
    console.warn('[orbit] oauth callback: state did not match the session cookie. The cookie was probably not stored, or the login link expired.');
    return NextResponse.redirect(new URL('/login?error=state', base));
  }

  try {
    const redirectUri = session.oauthRedirect || `${base}/api/auth/callback`;
    stage('exchanging code');
    const token = await exchangeCode({ code, redirectUri });
    stage('code exchanged');

    const [user, guilds] = await Promise.all([
      fetchOAuthUser(token.access_token),
      fetchOAuthGuilds(token.access_token),
    ]);
    stage(`profile loaded (${guilds?.length || 0} guilds)`);

    const profile = {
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
    // Opening the shared store must never hold the OAuth callback hostage on a
    // slow or busy host. Guilds the user can manage directly are already in
    // `visible`; admin-role guilds are a best-effort addition.
    const storePromise = getStore().catch((error) => {
      console.error('[orbit] oauth callback: could not open the local store', error);
      return null;
    });
    const store = await Promise.race([
      storePromise,
      new Promise((resolve) => setTimeout(() => resolve(null), 2500).unref?.()),
    ]);
    if (store) {
      stage('local store opened');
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
    } else {
      stage('local store skipped (slow or unavailable)');
    }

    // The guild list is stored server-side, so the cookie stays tiny no matter
    // how many servers this user can manage.
    const next = session.oauthNext;
    await setSessionData(session, { user: profile, guilds: visible, loggedInAt: Date.now() });
    delete session.oauthState;
    delete session.oauthRedirect;
    delete session.oauthNext;
    const cookieBytes = JSON.stringify(session).length;
    if (cookieBytes > 3500) {
      console.warn(`[orbit] oauth callback: cookie payload is ${cookieBytes} bytes; browsers may reject cookies over ~4096 bytes.`);
    }
    await session.save();
    stage(`session saved (${visible.length} manageable guilds, ${cookieBytes} cookie bytes)`);

    const destination = next && next.startsWith('/') && !next.startsWith('//') ? next : '/servers';
    return NextResponse.redirect(new URL(destination, base));
  } catch (error) {
    const ms = Date.now() - started;
    console.error(`[orbit] oauth callback failed after ${ms}ms:`, error);
    const reason = error?.code === 'timeout' ? 'timeout' : 'oauth';
    return NextResponse.redirect(new URL(`/login?error=${reason}`, base));
  }
}
