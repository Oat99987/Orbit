import { boot } from './core/client.js';

boot().catch((err) => {
  console.error('[orbit] shard failed to start', err);
  process.exit(1);
});
