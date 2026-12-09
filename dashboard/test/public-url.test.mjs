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

test('preserves the configured public HTTPS origin without adding the app port', () => {
  const previous = process.env.DASHBOARD_URL;
  process.env.DASHBOARD_URL = 'https://orbit.wispbyte.org';

  try {
    assert.equal(
      resolvePublicBase(makeRequest('http://internal:3000')),
      'https://orbit.wispbyte.org',
    );
  } finally {
    if (previous === undefined) delete process.env.DASHBOARD_URL;
    else process.env.DASHBOARD_URL = previous;
  }
});

test('does not guess HTTPS on a public app port that is configured as HTTP', () => {
  const previous = process.env.DASHBOARD_URL;
  process.env.DASHBOARD_URL = 'http://orbit.wispbyte.org:15910';
  const originalWarn = console.warn;
  console.warn = () => {};

  try {
    assert.equal(
      resolvePublicBase(makeRequest('http://internal:3000')),
      'http://orbit.wispbyte.org:15910',
    );
  } finally {
    console.warn = originalWarn;
    if (previous === undefined) delete process.env.DASHBOARD_URL;
    else process.env.DASHBOARD_URL = previous;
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
