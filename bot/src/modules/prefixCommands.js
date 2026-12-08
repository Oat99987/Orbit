import { executePrefixCommand, tokenize } from '../core/prefix.js';

function normalisePrefix(value) {
  const prefix = String(value ?? '!').replace(/\s+/g, '');
  return prefix.slice(0, 5) || '!';
}

export default {
  key: 'prefixCommands',
  events: {
    async messageCreate(ctx, message) {
      if (!message.inGuild() || message.author.bot || message.system) return;

      const settings = ctx.store.ensure(message.guild.id).settings.prefixCommands;
      const prefix = normalisePrefix(settings.prefix);
      const content = message.content || '';
      if (!content.startsWith(prefix)) return;

      const after = content.slice(prefix.length).trimStart();
      if (!after) return;

      const match = after.match(/^(\S+)(?:\s+([\s\S]*))?$/);
      if (!match) return;

      const commandName = match[1].toLowerCase();
      if (!ctx.commands.has(commandName)) return;

      const tokens = tokenize(match[2] || '');
      try {
        await executePrefixCommand(ctx, message, commandName, tokens, { ...settings, prefix });
      } catch (err) {
        ctx.logger.error(`Prefix command ${commandName} failed`, err);
        await message.channel.send({
          content: '⚠️ Something went wrong while running that command. Please try again in a moment.',
        }).catch(() => {});
      }
    },
  },
};
