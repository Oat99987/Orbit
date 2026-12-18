import { Client, GatewayIntentBits, Options, Partials, ActivityType } from 'discord.js';
import { GuildStore, createLogger } from '@orbit/shared';
import { config } from './config.js';
import { loadModules } from './modules.js';
import { registerInteractionHandler } from './commands.js';
import { createCommandSync } from './commandSync.js';
import { startScheduler } from '../jobs/scheduler.js';
import { writeCommandCatalog } from '../jobs/catalog.js';

const INTENTS = [
  GatewayIntentBits.Guilds,
  GatewayIntentBits.GuildMembers,
  GatewayIntentBits.GuildModeration,
  GatewayIntentBits.GuildMessages,
  GatewayIntentBits.MessageContent,
  GatewayIntentBits.GuildMessageReactions,
  GatewayIntentBits.GuildVoiceStates,
  GatewayIntentBits.GuildEmojisAndStickers,
  GatewayIntentBits.GuildInvites,
  GatewayIntentBits.DirectMessages,
];

/**
 * Boot one shard: open the guild store, load every module, connect to Discord
 * and start the scheduler. Each shard owns a disjoint set of guilds, so
 * per-guild jobs never run twice.
 */
export async function boot() {
  const logger = createLogger('bot');
  const store = new GuildStore({ dataDir: config.dataDir, logger: logger.child('store') });
  await store.init();

  const client = new Client({
    intents: INTENTS,
    partials: [Partials.Channel, Partials.Message, Partials.Reaction, Partials.User, Partials.GuildMember],
    // Keep the caches modules rely on (guilds, channels, roles, members,
    // presences) but cap the ones that otherwise grow with chat volume or
    // server invite churn. Messages are still fetched on demand.
    makeCache: Options.cacheWithLimits({
      ...Options.DefaultMakeCacheSettings,
      MessageManager: 50,
      ReactionUserManager: 100,
      GuildInviteManager: 100,
    }),
    sweepers: {
      ...Options.DefaultSweeperSettings,
      messages: { interval: 300, lifetime: 900 },
      invites: { interval: 3600, lifetime: 3600 },
    },
  });

  const ctx = {
    client,
    store,
    config,
    logger,
    startedAt: Date.now(),
  };

  await loadModules(ctx);
  registerInteractionHandler(ctx);

  const commandSync = createCommandSync({
    token: config.token,
    clientId: config.clientId,
    store,
    commands: ctx.commands,
    logger: logger.child('commands'),
    guildExists: (guildId) => client.guilds.cache.has(guildId),
    listGuilds: () => [...client.guilds.cache.keys()],
  });
  ctx.commandSync = commandSync;

  client.once('ready', async () => {
    logger.info(`Logged in as ${client.user.tag} (${client.guilds.cache.size} guilds)`);
    client.user.setPresence({
      activities: [{ name: '/help · orbit', type: ActivityType.Watching }],
      status: 'online',
    });

    for (const guild of client.guilds.cache.values()) {
      const data = store.ensure(guild.id);
      if (data.name !== guild.name) {
        store.mutate(guild.id, (d) => {
          d.name = guild.name;
        }).catch((err) => logger.debug(`Could not store name for ${guild.id}`, err));
      }
    }

    // Global commands would show disabled modules in every server, so move
    // registration to per-guild sets. Only shard 0 needs to clear the global
    // list; every shard syncs the guilds it owns.
    if (!client.shard || client.shard.ids.includes(0)) {
      await commandSync.clearGlobalCommands();
    }
    let synced = 0;
    for (const guild of client.guilds.cache.values()) {
      try {
        const result = await commandSync.syncGuild(guild.id);
        if (result?.count != null) synced += 1;
      } catch (err) {
        logger.warn(`Could not register commands for guild ${guild.id}`, err);
      }
    }
    logger.info(`Command sync complete; ${synced} guild(s) updated`);
    store.on('changed', commandSync.handleStoreChange);
    commandSync.startPolling();

    await writeCommandCatalog(ctx).catch((err) => logger.warn('Could not write command catalog', err));
    startScheduler(ctx);
  });

  client.on('guildCreate', async (guild) => {
    logger.info(`Joined guild ${guild.name} (${guild.id})`);
    await store.mutate(guild.id, (d) => {
      d.name = guild.name;
    }).catch((err) => logger.error('Failed to initialise guild', err));
    await commandSync.syncGuild(guild.id).catch((err) => {
      logger.warn(`Could not register commands for new guild ${guild.id}`, err);
    });
  });

  client.on('guildDelete', (guild) => {
    // Settings are retained so a re-invite restores the server's configuration.
    logger.info(`Removed from guild ${guild.name || guild.id}; data retained`);
    commandSync.forget(guild.id);
  });

  client.on('warn', (info) => logger.warn('Discord warning', info));
  client.on('error', (err) => logger.error('Discord client error', err));

  await client.login(config.token);

  const shutdown = async (signal) => {
    logger.info(`${signal} received, flushing pending writes`);
    commandSync.dispose();
    try {
      await store.flushAll();
      await store.close();
    } catch (err) {
      logger.error('Shutdown flush failed', err);
    }
    client.destroy();
    process.exit(0);
  };
  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));

  return { client, store };
}
