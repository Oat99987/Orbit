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
  const hostIsLocal = isLocalHostname(new URL(origin).hostname);

  if (!configured) return normalizePublicOAuthOrigin(origin);

  let configuredIsLocal = false;
  try {
    configuredIsLocal = isLocalHostname(new URL(configured).hostname);
  } catch {
    // Keep invalid configuration visible to the login route's URL validation.
  }
  if (configuredIsLocal && !hostIsLocal) {
    console.warn(
      `[orbit] DASHBOARD_URL is ${configured} but this request arrived at ${origin}. `
      + `Using ${origin} for the OAuth redirect; set DASHBOARD_URL=${origin} in your environment to make this permanent.`,
    );
    return normalizePublicOAuthOrigin(origin);
  }

  return normalizePublicOAuthOrigin(configured);
}

function isLocalHostname(hostname) {
  const normalized = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return normalized === 'localhost'
    || normalized === '127.0.0.1'
    || normalized === '::1';
}

function normalizePublicOAuthOrigin(base) {
  let url;
  try {
    url = new URL(base);
  } catch {
    return base;
  }
  if (url.protocol === 'http:' && !isLocalHostname(url.hostname)) {
    const appPort = process.env.PORT || '';
    const portIsAppPort = Boolean(appPort && url.port === appPort);
    if (!url.port || url.port === '80' || portIsAppPort) {
      if (portIsAppPort) url.port = '';
      url.protocol = 'https:';
      console.warn(
        `[orbit] OAuth redirect origin ${base} uses HTTP; using its HTTPS origin ${url.origin}.`,
      );
      return url.toString().replace(/\/+$/, '');
    }
    console.warn(
      `[orbit] OAuth redirect origin ${url.origin} uses HTTP on a custom port. Set DASHBOARD_URL to the public HTTPS address; `
      + 'the app port may not support HTTPS.',
    );
  }
  return base;
}
