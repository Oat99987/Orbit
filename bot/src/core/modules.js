import { modules } from '../modules/index.js';

function guildIdFromArgs(args) {
  for (const arg of args) {
    if (!arg) continue;
    if (arg.guild?.id) return arg.guild.id;
    if (arg.guildId) return arg.guildId;
    if (arg.id && arg.name && typeof arg.memberCount === 'number') return arg.id; // Guild
  }
  return null;
}

/**
 * Load every feature module:
 *  - collect slash commands, component handlers, job handlers and crons
 *  - subscribe event handlers behind a per-guild feature-flag guard
 */
export async function loadModules(ctx) {
  ctx.commands = new Map();
  ctx.interactions = new Map();
  ctx.jobHandlers = new Map();
  ctx.crons = [];

  for (const mod of modules) {
    for (const command of mod.commands || []) {
      if (ctx.commands.has(command.name)) {
        ctx.logger.warn(`Duplicate command "${command.name}" (module ${mod.key})`);
        continue;
      }
      ctx.commands.set(command.name, command);
    }

    for (const [key, fn] of Object.entries(mod.interactions || {})) {
      ctx.interactions.set(key, { fn, feature: mod.key });
    }

    for (const [type, fn] of Object.entries(mod.jobs || {})) {
      ctx.jobHandlers.set(type, { fn, feature: mod.key });
    }

    for (const entry of mod.crons || []) {
      ctx.crons.push({ ...entry, feature: mod.key });
    }

    for (const [event, handler] of Object.entries(mod.events || {})) {
      ctx.client.on(event, (...args) => {
        try {
          const guildId = guildIdFromArgs(args);
          if (guildId && !ctx.store.isEnabled(guildId, mod.key)) return;
          Promise.resolve(handler(ctx, ...args)).catch((err) => {
            ctx.logger.error(`[${mod.key}] ${event} handler failed`, err);
          });
        } catch (err) {
          ctx.logger.error(`[${mod.key}] ${event} guard failed`, err);
        }
      });
    }

    if (mod.init) {
      await mod.init(ctx);
    }
  }

  ctx.logger.info(`Loaded ${modules.length} modules, ${ctx.commands.size} commands, ${ctx.interactions.size} component handlers`);
}

/** Used by the deploy script. */
export function collectCommands() {
  const map = new Map();
  for (const mod of modules) {
    for (const command of mod.commands || []) {
      if (!map.has(command.name)) map.set(command.name, command);
    }
  }
  return map;
}
