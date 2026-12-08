import path from 'node:path';
import { GuildStore } from '@orbit/shared';

/**
 * Resolve the shared data directory the same way the bot does. Both processes
 * usually run from their workspace folder, so the default is `<root>/data`.
 */
export function resolveDataDir() {
  const cwd = process.cwd();
  const repoRoot = ['bot', 'dashboard'].includes(path.basename(cwd))
    ? path.join(cwd, '..')
    : cwd;
  // Relative DATA_DIR values are resolved against the repository root so the
  // bot and dashboard always share one folder.
  if (process.env.DATA_DIR) return path.resolve(repoRoot, process.env.DATA_DIR);
  return path.join(repoRoot, 'data');
}

/**
 * Return a process-wide GuildStore. Kept on globalThis so Next's dev server
 * does not open a new SQLite handle on every hot reload.
 */
export function getStore() {
  const globalRef = globalThis;
  if (!globalRef.__orbitStore) {
    globalRef.__orbitStore = (async () => {
      const store = new GuildStore({
        dataDir: resolveDataDir(),
        watch: true,
      });
      await store.init();
      return store;
    })().catch((err) => {
      globalRef.__orbitStore = null;
      throw err;
    });
  }
  return globalRef.__orbitStore;
}
