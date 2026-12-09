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

test('upgrades a configured public HTTP origin for Discord OAuth', () => {
  const previous = process.env.DASHBOARD_URL;
  process.env.DASHBOARD_URL = 'http://orbit.wispbyte.org';
  const originalWarn = console.warn;
  console.warn = () => {};

  try {
    assert.equal(
      resolvePublicBase(makeRequest('http://internal:3000')),
      'https://orbit.wispbyte.org',
    );
  } finally {
    console.warn = originalWarn;
    if (previous === undefined) delete process.env.DASHBOARD_URL;
    else process.env.DASHBOARD_URL = previous;
  }
});

test('upgrades a forwarded public HTTP origin when DASHBOARD_URL is unset', () => {
  const previous = process.env.DASHBOARD_URL;
  delete process.env.DASHBOARD_URL;
  const originalWarn = console.warn;
  console.warn = () => {};

  try {
    assert.equal(
      resolvePublicBase(makeRequest('http://internal:3000', {
        'x-forwarded-host': 'orbit.wispbyte.org',
        'x-forwarded-proto': 'http',
      })),
      'https://orbit.wispbyte.org',
    );
  } finally {
    console.warn = originalWarn;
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
