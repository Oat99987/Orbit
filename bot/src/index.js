import { config } from './core/config.js';
import { ShardingManager } from 'discord.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const token = config.token;

if (!token) {
  console.error('DISCORD_TOKEN is required');
  process.exit(1);
}

const totalShards = config.shardCount;

const manager = new ShardingManager(path.join(__dirname, 'shard.js'), {
  token,
  totalShards,
  respawn: true,
});

manager.on('shardCreate', (shard) => {
  console.log(`[orbit] launched shard ${shard.id}`);
  shard.on('death', () => console.error(`[orbit] shard ${shard.id} died`));
});

manager.spawn({ timeout: 120_000 }).catch((err) => {
  console.error('[orbit] failed to spawn shards', err);
  process.exit(1);
});

const shutdown = () => {
  for (const shard of manager.shards.values()) shard.kill();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
