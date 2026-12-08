import dotenv from 'dotenv';
import path from 'node:path';

const cwd = process.cwd();
// `npm run dev -w bot` runs with cwd = bot/, while the documented .env lives
// at the repository root. Load the root file first, then any local override.
const repoRoot = ['bot', 'dashboard'].includes(path.basename(cwd))
  ? path.join(cwd, '..')
  : cwd;

dotenv.config({
  path: [path.join(repoRoot, '.env'), path.join(cwd, '.env')],
});

// Relative DATA_DIR values are resolved against the repository root so the bot
// and dashboard always share one folder, whichever workspace they run from.
const defaultDataDir = path.join(repoRoot, 'data');

export const config = {
  token: process.env.DISCORD_TOKEN || '',
  clientId: process.env.DISCORD_CLIENT_ID || '',
  dataDir: path.resolve(repoRoot, process.env.DATA_DIR || defaultDataDir),
  devGuildId: process.env.DEV_GUILD_ID || null,
  shardCount: process.env.SHARD_COUNT ? Number(process.env.SHARD_COUNT) : 'auto',
  tickSeconds: Number(process.env.JOB_TICK_SECONDS || 20),
  dashboardUrl: (process.env.DASHBOARD_URL || 'http://localhost:3000').replace(/\/+$/, ''),
  logLevel: process.env.LOG_LEVEL || 'info',
};

if (!config.token) {
  console.error('[orbit] DISCORD_TOKEN is missing. Copy .env.example to .env and fill it in.');
}
