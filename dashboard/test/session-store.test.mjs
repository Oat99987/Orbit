import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const previousDataDir = process.env.DATA_DIR;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-session-store-'));
process.env.DATA_DIR = dataDir;

const { createServerSession, readServerSession } = await import('../src/lib/session-store.js');

test.after(() => {
  if (previousDataDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = previousDataDir;
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('refreshes cached sessions after another worker writes the session file', () => {
  const id = 'sess_other_worker';
  const file = path.join(dataDir, 'dashboard-sessions.json');
  assert.equal(readServerSession(id), null);

  fs.writeFileSync(file, JSON.stringify({
    version: 1,
    sessions: {
      [id]: {
        user: { id: 'discord-user' },
        guilds: [],
        expiresAt: Date.now() + 60_000,
      },
    },
  }));
  const later = new Date(Date.now() + 2000);
  fs.utimesSync(file, later, later);

  assert.equal(readServerSession(id)?.user.id, 'discord-user');
});

test('keeps a session valid beyond the previous one-week expiry', async (t) => {
  const originalNow = Date.now;
  const createdAt = originalNow();
  Date.now = () => createdAt;
  t.after(() => {
    Date.now = originalNow;
  });

  const id = await createServerSession({
    user: { id: 'discord-user' },
    guilds: [],
  });

  Date.now = () => createdAt + 8 * 24 * 60 * 60 * 1000;
  assert.equal(readServerSession(id)?.user.id, 'discord-user');
});
