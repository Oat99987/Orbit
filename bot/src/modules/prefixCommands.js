import { executePrefixCommand, tokenize } from '../core/prefix.js';

function normalisePrefix(value) {
  const prefix = String(value ?? '!').replace(/\s+/g, '');
  return prefix.slice(0, 5) || '!';
}

/**
 * Per-guild prefix settings cache.
 *
 * The vast majority of messages are not commands, so hitting the JSON store on
 * every message just to learn the prefix is wasted work. The cache is dropped
 * whenever the store reports a change (local flush or an external dashboard
 * write), so prefix edits still take effect within a second.
 */
const cache = new Map();

function settingsFor(ctx, guildId) {
  let entry = cache.get(guildId);
  if (!entry) {
    const settings = ctx.store.ensure(guildId).settings.prefixCommands || {};
    entry = {
      prefix: normalisePrefix(settings.prefix),
      deleteInvocation: Boolean(settings.deleteInvocation),
    };
    cache.set(guildId, entry);
  }
  return entry;
}

export default {
  key: 'prefixCommands',
  init(ctx) {
    ctx.store.on('changed', (event = {}) => {
      if (event.guildId) cache.delete(event.guildId);
      else cache.clear();
    });
  },
  events: {
    async messageCreate(ctx, message) {
      if (!message.inGuild() || message.author.bot || message.system) return;
      // Cheap check first: no store access and no regex for ordinary chat.
      const content = message.content || '';
      if (!content) return;

      const settings = settingsFor(ctx, message.guild.id);
      if (!content.startsWith(settings.prefix)) return;

      const after = content.slice(settings.prefix.length).trimStart();
      if (!after) return;

      const match = after.match(/^(\S+)(?:\s+([\s\S]*))?$/);
      if (!match) return;

      const commandName = match[1].toLowerCase();
      if (!ctx.commands.has(commandName)) return;

      const tokens = tokenize(match[2] || '');
      try {
        await executePrefixCommand(ctx, message, commandName, tokens, {
          prefix: settings.prefix,
          deleteInvocation: settings.deleteInvocation,
        });
      } catch (err) {
        ctx.logger.error(`Prefix command ${commandName} failed`, err);
        await message.channel.send({
          content: '⚠️ Something went wrong while running that command. Please try again in a moment.',
        }).catch(() => {});
      }
    },
  },
};
