import { NextResponse } from 'next/server';
import { getSession } from '@/lib/session.js';

export async function GET(request) {
  const session = await getSession();
  session.destroy();
  return NextResponse.redirect(new URL('/login?loggedout=1', request.url));
}
