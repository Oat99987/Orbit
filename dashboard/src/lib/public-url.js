/**
 * Work out which public origin Discord should send the browser back to.
 *
 * `DASHBOARD_URL` is the source of truth, but a leftover
 * `http://localhost:3000` on a hosted deployment sends Discord back to the
 * visitor's own machine, where the callback can never finish. When the request
 * clearly arrived through a public proxy, fall back to that origin instead and
 * log the misconfiguration.
 */
export function resolvePublicBase(request) {
  const configured = (process.env.DASHBOARD_URL || '').replace(/\/+$/, '');
  const url = new URL(request.url);
  const host = request.headers.get('x-forwarded-host')
    || request.headers.get('host')
    || url.host;
  const proto = request.headers.get('x-forwarded-proto')
    || url.protocol.replace(':', '');
  const origin = `${proto}://${host}`.replace(/\/+$/, '');
  const hostname = host.split(':')[0].toLowerCase();
  const hostIsLocal = hostname === 'localhost'
    || hostname === '127.0.0.1'
    || hostname === '::1'
    || hostname === '[::1]';

  if (!configured) return origin;

  const configuredIsLocal = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(configured);
  if (configuredIsLocal && !hostIsLocal) {
    console.warn(
      `[orbit] DASHBOARD_URL is ${configured} but this request arrived at ${origin}. `
      + `Using ${origin} for the OAuth redirect; set DASHBOARD_URL=${origin} in your environment to make this permanent.`,
    );
    return origin;
  }

  return configured;
}
