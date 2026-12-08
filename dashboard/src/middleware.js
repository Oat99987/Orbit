import { NextResponse } from 'next/server';

/**
 * Cheap edge gate: page routes under /dashboard and /servers require the
 * encrypted session cookie before they render at all. The pages and API
 * handlers still perform the real permission checks with Discord data, so a
 * forged or stale cookie gets no further than a redirect to /login.
 *
 * API routes are intentionally excluded: they return JSON 401/403 responses
 * via `requireApiGuild` instead of HTML redirects.
 */
export function middleware(request) {
  if (request.cookies.has('orbit_dashboard_session')) {
    return NextResponse.next();
  }

  const url = request.nextUrl.clone();
  url.pathname = '/login';
  url.search = '';
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ['/servers', '/dashboard/:path*'],
};
