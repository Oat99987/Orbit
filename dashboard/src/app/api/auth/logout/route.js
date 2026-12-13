import { NextResponse } from 'next/server';
import { getSession, clearSessionData } from '@/lib/session.js';

export async function POST(request) {
  const session = await getSession();
  await clearSessionData(session);
  session.destroy();
  return NextResponse.redirect(new URL('/login?loggedout=1', request.url), 303);
}
