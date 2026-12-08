import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { REST, Routes } from 'discord.js';
import { buildSlashData } from './commands.js';

function shortHash(value) {
  return createHash('sha256').update(String(value)).digest('hex').slice(0, 24);
}

/**
 * Build the slash command payload for one guild. Commands belonging to a
 * disabled module are omitted, which is what hides them from Discord's slash
 * command picker for that server.
 */
export function buildGuildCommandBody(store, commands, guildId) {
  const body = [];
  for (const command of commands.values()) {
    if (command.feature && !store.isEnabled(guildId, command.feature)) continue;
    body.push(buildSlashData(command));
  }
  return body.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Keep per-guild slash command registrations in step with feature flags.
 *
 * Discord has no per-feature visibility flag, so the only way to make disabled
 * modules disappear from the picker is to register commands per guild. Global
 * commands are cleared once, then each guild gets its own filtered set.
 *
 * Discord limits how often guild command sets can be overwritten, so the last
 * successful signature is cached on disk. Restarting the bot therefore does
 * not spend a request unless the commands or feature flags actually changed.
 */
export function createCommandSync({
  token,
  clientId,
  store,
  commands,
  logger,
  guildExists = () => true,
  listGuilds = () => [],
}) {
  const rest = new REST({ version: '10' }).setToken(token);
  const signatures = new Map();
  const timers = new Map();
  const inFlight = new Map();
  let pollTimer = null;
  let persistChain = Promise.resolve();

  const signatureFile = path.join(store.dataDir, 'command-signatures.json');
  // Only features that own slash commands affect the registered command set.
  // Toggling a feature with no commands (prefix commands, logging, analytics)
  // should not spend a rate-limited command update.
  const commandFeatures = [...new Set(
    [...commands.values()].map((command) => command.feature).filter(Boolean),
  )].sort();
  const schemaHash = shortHash(
    [...commands.values()].map((command) => JSON.stringify(buildSlashData(command))).join('\n'),
  );

  try {
    const saved = JSON.parse(fs.readFileSync(signatureFile, 'utf8'));
    for (const [guildId, signature] of Object.entries(saved)) {
      if (typeof signature === 'string') signatures.set(guildId, signature);
    }
  } catch {
    /* first run or unreadable cache — every guild will be synced */
  }

  function featureSignature(guildId) {
    const guild = store.ensure(guildId);
    const bits = commandFeatures
      .map((key) => (guild.features[key] === false ? '0' : '1'))
      .join('');
    return `${schemaHash}:${bits}`;
  }

  function persistSignatures() {
    const snapshot = Object.fromEntries(signatures);
    persistChain = persistChain
      .then(async () => {
        await fsp.mkdir(path.dirname(signatureFile), { recursive: true });
        const tmp = `${signatureFile}.${process.pid}.${Date.now()}.tmp`;
        await fsp.writeFile(tmp, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');
        await fsp.rename(tmp, signatureFile);
      })
      .catch((error) => logger.debug('Could not persist command signatures', error));
    return persistChain;
  }

  function forget(guildId) {
    signatures.delete(guildId);
    const timer = timers.get(guildId);
    if (timer) clearTimeout(timer);
    timers.delete(guildId);
    persistSignatures();
  }

  async function clearGlobalCommands() {
    try {
      const existing = await rest.get(Routes.applicationCommands(clientId));
      if (!Array.isArray(existing) || existing.length === 0) return 0;
      await rest.put(Routes.applicationCommands(clientId), { body: [] });
      logger.info(`Cleared ${existing.length} global command(s); commands are now registered per server`);
      return existing.length;
    } catch (error) {
      logger.warn('Could not clear global commands', error);
      return 0;
    }
  }

  async function syncGuild(guildId, { force = false } = {}) {
    if (!guildId) return { skipped: true, count: null };
    if (!guildExists(guildId)) {
      forget(guildId);
      return { skipped: true, count: null };
    }

    let signature = featureSignature(guildId);
    if (!force && signatures.get(guildId) === signature) {
      return { skipped: true, count: null };
    }

    // Serialize writes for the same guild; a fast pair of toggles should end
    // with the last state, not race each other.
    const pending = inFlight.get(guildId);
    if (pending) await pending.catch(() => {});
    if (!guildExists(guildId)) {
      forget(guildId);
      return { skipped: true, count: null };
    }

    signature = featureSignature(guildId);
    if (!force && signatures.get(guildId) === signature) {
      return { skipped: true, count: null };
    }

    const body = buildGuildCommandBody(store, commands, guildId);
    const task = rest
      .put(Routes.applicationGuildCommands(clientId, guildId), { body })
      .then(async () => {
        signatures.set(guildId, signature);
        logger.debug(`Registered ${body.length} command(s) for guild ${guildId}`);
        await persistSignatures();
        return { skipped: false, count: body.length };
      })
      .finally(() => {
        inFlight.delete(guildId);
      });

    inFlight.set(guildId, task);
    return task;
  }

  function schedule(guildId, delay = 900) {
    if (!guildId || !guildExists(guildId)) return;
    const existing = timers.get(guildId);
    if (existing) clearTimeout(existing);
    const timer = setTimeout(() => {
      timers.delete(guildId);
      syncGuild(guildId).catch((error) => {
        logger.warn(`Could not update commands for guild ${guildId}`, error);
      });
    }, delay);
    timer.unref?.();
    timers.set(guildId, timer);
  }

  function handleStoreChange(event = {}) {
    const { guildId, source } = event;
    if (!guildId) return;
    if (source === 'delete' || !guildExists(guildId)) {
      forget(guildId);
      return;
    }
    try {
      if (featureSignature(guildId) !== signatures.get(guildId)) {
        logger.debug(`Command-relevant features changed for guild ${guildId}; scheduling sync`);
        schedule(guildId);
      }
    } catch (error) {
      logger.debug(`Could not compare command signature for guild ${guildId}`, error);
    }
  }

  /**
   * Safety net for file watching. On some platforms an external dashboard
   * write can be missed (atomic rename, watcher coalescing), so compare the
   * stored signature with the current feature flags on a slow interval too.
   */
  function startPolling(intervalMs = 5000) {
    if (pollTimer) return;
    pollTimer = setInterval(() => {
      for (const guildId of listGuilds()) {
        syncGuild(guildId).catch((error) => {
          logger.debug(`Could not poll commands for guild ${guildId}`, error);
        });
      }
    }, intervalMs);
    pollTimer.unref?.();
  }

  function dispose() {
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = null;
    for (const timer of timers.values()) clearTimeout(timer);
    timers.clear();
  }

  return {
    buildGuildCommandBody: (guildId) => buildGuildCommandBody(store, commands, guildId),
    clearGlobalCommands,
    syncGuild,
    schedule,
    handleStoreChange,
    forget,
    startPolling,
    dispose,
  };
}
