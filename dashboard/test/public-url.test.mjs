import test from 'node:test';
import assert from 'node:assert/strict';
import { resolvePublicBase } from '../src/lib/public-url.js';

function makeRequest(url, headers = {}) {
  return {
    url,
    headers: {
      get(name) {
        return headers[name] || null;
      },
    },
  };
}

test('upgrades the public HTTP domain to HTTPS without adding an app port', () => {
  const previous = process.env.DASHBOARD_URL;
  process.env.DASHBOARD_URL = 'http://orbitbot.wispbyte.org';
  const originalWarn = console.warn;
  console.warn = () => {};

  try {
    assert.equal(
      resolvePublicBase(makeRequest('http://internal:3000')),
      'https://orbitbot.wispbyte.org',
    );
  } finally {
    console.warn = originalWarn;
    if (previous === undefined) delete process.env.DASHBOARD_URL;
    else process.env.DASHBOARD_URL = previous;
  }
});

test('removes the HTTP app port before creating the public HTTPS OAuth origin', () => {
  const previousUrl = process.env.DASHBOARD_URL;
  const previousPort = process.env.PORT;
  process.env.DASHBOARD_URL = 'http://orbitbot.wispbyte.org:17433';
  process.env.PORT = '17433';
  const originalWarn = console.warn;
  console.warn = () => {};

  try {
    assert.equal(
      resolvePublicBase(makeRequest('http://internal:17433')),
      'https://orbitbot.wispbyte.org',
    );
  } finally {
    console.warn = originalWarn;
    if (previousUrl === undefined) delete process.env.DASHBOARD_URL;
    else process.env.DASHBOARD_URL = previousUrl;
    if (previousPort === undefined) delete process.env.PORT;
    else process.env.PORT = previousPort;
  }
});

test('does not upgrade a custom HTTP app port', () => {
  const previous = process.env.DASHBOARD_URL;
  const previousPort = process.env.PORT;
  process.env.DASHBOARD_URL = 'http://orbitbot.wispbyte.org:17433';
  process.env.PORT = '3000';
  const originalWarn = console.warn;
  console.warn = () => {};

  try {
    assert.equal(
      resolvePublicBase(makeRequest('http://internal:3000')),
      'http://orbitbot.wispbyte.org:17433',
    );
  } finally {
    console.warn = originalWarn;
    if (previous === undefined) delete process.env.DASHBOARD_URL;
    else process.env.DASHBOARD_URL = previous;
    if (previousPort === undefined) delete process.env.PORT;
    else process.env.PORT = previousPort;
  }
});

test('uses the forwarded HTTPS origin when DASHBOARD_URL is unset', () => {
  const previous = process.env.DASHBOARD_URL;
  delete process.env.DASHBOARD_URL;

  try {
    assert.equal(
      resolvePublicBase(makeRequest('http://internal:3000', {
        'x-forwarded-host': 'orbit.wispbyte.org',
        'x-forwarded-proto': 'https',
      })),
      'https://orbit.wispbyte.org',
    );
  } finally {
    if (previous !== undefined) process.env.DASHBOARD_URL = previous;
  }
});

test('keeps localhost HTTP for local OAuth development', () => {
  const previous = process.env.DASHBOARD_URL;
  process.env.DASHBOARD_URL = 'http://localhost:3000';

  try {
    assert.equal(
      resolvePublicBase(makeRequest('http://localhost:3000')),
      'http://localhost:3000',
    );
  } finally {
    if (previous === undefined) delete process.env.DASHBOARD_URL;
    else process.env.DASHBOARD_URL = previous;
  }
});
