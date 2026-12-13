import '@/lib/env.js';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { constants as fsConstants } from 'node:fs';
import { NextResponse } from 'next/server';
import { FEATURES } from '@orbit/shared';
import { probeDiscord } from '@/lib/discord.js';
import { resolveDataDir } from '@/lib/store.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function isSet(name) {
  const value = process.env[name];
  return Boolean(value && !/^(your-|replace-me|changeme)/i.test(value));
}

function cookieShouldBeSecure() {
  if (process.env.COOKIE_SECURE === 'true') return true;
  if (process.env.COOKIE_SECURE === 'false') return false;
  const url = process.env.DASHBOARD_URL || '';
  if (url.startsWith('https://')) return true;
  if (url.startsWith('http://')) return false;
  return process.env.NODE_ENV === 'production';
}

async function dataStatus() {
  const dataDir = resolveDataDir();
  try {
    await fsp.access(dataDir, fsConstants.W_OK);
    const guildDir = path.join(dataDir, 'guilds');
    const files = await fsp.readdir(guildDir).catch(() => []);
    return {
      ok: true,
      dir: dataDir,
      guildFiles: files.filter((name) => name.endsWith('.json')).length,
      catalog: await fsp.access(path.join(dataDir, 'command-catalog.json')).then(() => true).catch(() => false),
    };
  } catch (error) {
    return { ok: false, dir: dataDir, error: error?.message || String(error) };
  }
}

export async function GET() {
  const started = Date.now();
  const dashboardUrl = process.env.DASHBOARD_URL || '';
  const sessionSecret = process.env.SESSION_SECRET || '';
  const oauthConfigured = isSet('DISCORD_CLIENT_ID') && isSet('DISCORD_CLIENT_SECRET');
  const sessionSecretOk = sessionSecret.length >= 32;

  let dashboardUrlParts = null;
  try {
    dashboardUrlParts = dashboardUrl ? new URL(dashboardUrl) : null;
  } catch {
    dashboardUrlParts = null;
  }

  const [data, discord] = await Promise.all([
    dataStatus(),
    probeDiscord({ timeout: 8000 }),
  ]);
  const buildId = await fsp.readFile(path.join(process.cwd(), '.next', 'BUILD_ID'), 'utf8')
    .then((value) => value.trim() || null)
    .catch(() => null);

  const checks = {
    oauthConfigured,
    botTokenSet: isSet('DISCORD_TOKEN'),
    sessionSecretOk,
    dataWritable: data.ok,
    discordReachable: discord.api.ok,
    dashboardUrlSet: Boolean(dashboardUrl),
    dashboardUrlValid: Boolean(dashboardUrlParts),
    dashboardUrlIsHttps: dashboardUrlParts?.protocol === 'https:',
    dashboardUrlIsLocalhost: /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(dashboardUrl),
    dashboardUrlHasPath: Boolean(dashboardUrlParts && !['/', ''].includes(dashboardUrlParts.pathname)),
    cookieSecure: cookieShouldBeSecure(),
  };

  const ok = checks.oauthConfigured
    && checks.dataWritable
    && checks.discordReachable
    && checks.sessionSecretOk
    && checks.dashboardUrlSet
    && !checks.dashboardUrlIsLocalhost;

  return NextResponse.json({
    ok,
    elapsedMs: Date.now() - started,
    now: new Date().toISOString(),
    node: process.version,
    env: {
      nodeEnv: process.env.NODE_ENV || null,
      port: process.env.PORT || null,
      dashboardUrl: dashboardUrl || null,
      dataDir: data.dir,
      discordRequestTimeoutMs: Number(process.env.DISCORD_REQUEST_TIMEOUT_MS) || 12000,
    },
    build: {
      id: buildId,
      features: FEATURES.length,
      clanModule: FEATURES.some((feature) => feature.key === 'clan'),
    },
    checks,
    data,
    discord,
  }, {
    status: ok ? 200 : 503,
    headers: { 'cache-control': 'no-store' },
  });
}
