import { NextResponse } from 'next/server';
import { getViewer, canManageGuild } from './auth.js';

/**
 * Guard for guild-scoped API routes. Returns `{ viewer }` when allowed or
 * `{ response }` with a ready-to-return error.
 */
export async function requireApiGuild(guildId) {
  const viewer = await getViewer();
  if (!viewer) {
    return { response: NextResponse.json({ error: 'You need to sign in first.' }, { status: 401 }) };
  }
  if (!(await canManageGuild(viewer, guildId))) {
    return {
      response: NextResponse.json(
        { error: 'You need Manage Server (or a configured Orbit admin role) to change this server.' },
        { status: 403 },
      ),
    };
  }
  return { viewer };
}

/**
 * Guard for endpoints that only need a signed-in Discord user (for example the
 * public appeals flow). Guild management is not required.
 */
export async function requireApiUser() {
  const viewer = await getViewer();
  if (!viewer) {
    return { response: NextResponse.json({ error: 'You need to sign in with Discord first.' }, { status: 401 }) };
  }
  return { viewer };
}

export function badRequest(message) {
  return NextResponse.json({ error: message }, { status: 400 });
}

export function serverError(message = 'Something went wrong. Please try again.') {
  return NextResponse.json({ error: message }, { status: 500 });
}
