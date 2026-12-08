import { REST, Routes } from 'discord.js';
import { GuildStore, createLogger } from '@orbit/shared';
import { config } from './core/config.js';
import { collectCommands } from './core/modules.js';
import { createCommandSync } from './core/commandSync.js';

const token = config.token;
const clientId = config.clientId;

if (!token || !clientId) {
  console.error('DISCORD_TOKEN and DISCORD_CLIENT_ID are required');
  process.exit(1);
}

const logger = createLogger('deploy');
const store = new GuildStore({ dataDir: config.dataDir, logger: logger.child('store') });
await store.init();

const commands = collectCommands();
const rest = new REST({ version: '10' }).setToken(token);
const sync = createCommandSync({
  token,
  clientId,
  store,
  commands,
  logger: logger.child('commands'),
});

try {
  const guilds = await rest.get(Routes.userGuilds()).catch((error) => {
    throw new Error(`Could not list the bot's servers: ${error.message}`);
  });
  const guildIds = new Set((guilds || []).map((guild) => guild.id));
  if (config.devGuildId) guildIds.add(config.devGuildId);

  await sync.clearGlobalCommands();

  let registered = 0;
  let skipped = 0;
  for (const guildId of guildIds) {
    try {
      const result = await sync.syncGuild(guildId, { force: true });
      if (result?.count != null) {
        registered += 1;
      } else {
        skipped += 1;
      }
    } catch (error) {
      console.error(`Could not register commands in ${guildId}: ${error.message}`);
    }
  }

  console.log(`Registered per-server command sets for ${registered} guild(s); ${skipped} skipped.`);
  console.log('Commands are filtered by each server\'s enabled modules and update automatically when toggles change.');
} catch (error) {
  console.error('Command registration failed', error);
  process.exitCode = 1;
} finally {
  sync.dispose();
  await store.flushAll().catch(() => {});
  await store.close().catch(() => {});
}
