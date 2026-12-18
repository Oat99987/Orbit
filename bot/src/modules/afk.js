import { MessageFlags } from 'discord.js';
import { defineCommand } from '../core/commands.js';
import { replySuccess } from '../utils/responses.js';
import { pruneOlderThan } from '../utils/memory.js';

const mentionReplies = new Map();

function afkStore(data) {
  if (!data.afk || typeof data.afk !== 'object') data.afk = {};
  return data.afk;
}

function mentionCooldownKey(guildId, afkUserId, authorId) {
  return `${guildId}:${afkUserId}:${authorId}`;
}

export default {
  key: 'afk',
  crons: [
    {
      name: 'afk-expiry',
      schedule: '15 * * * *',
      async handler(ctx, guild) {
        const record = ctx.store.ensure(guild.id);
        const settings = record.settings.afk || {};
        const hours = Math.max(0, Number(settings.autoClearHours) || 0);
        if (!hours) return;
        const cutoff = Date.now() - hours * 3600000;
        const current = record.data.afk || {};
        if (!Object.values(current).some((entry) => !entry?.since || entry.since < cutoff)) return;
        await ctx.store.mutate(guild.id, (data) => {
          const store = afkStore(data.data);
          for (const [userId, entry] of Object.entries(store)) {
            if (!entry?.since || entry.since < cutoff) delete store[userId];
          }
        }).catch(() => {});
      },
    },
  ],

  events: {
    async messageCreate(ctx, message) {
      if (!message.inGuild() || message.author.bot || message.system) return;
      const settings = ctx.store.ensure(message.guild.id).settings.afk || {};
      const store = message.guild ? ctx.store.ensure(message.guild.id).data.afk : null;

      // Speaking again clears your own AFK note.
      if (settings.clearOnMessage !== false && store?.[message.author.id]) {
        await ctx.store.mutate(message.guild.id, (data) => {
          delete afkStore(data.data)[message.author.id];
        }).catch(() => {});
      }

      if (settings.replyOnMention === false || !message.mentions?.users?.size) return;
      const mentioned = [...message.mentions.users.values()]
        .filter((user) => !user.bot && user.id !== message.author.id)
        .map((user) => ({ user, entry: store?.[user.id] }))
        .filter(({ entry }) => entry);
      if (!mentioned.length) return;

      const cooldownMs = Math.max(0, Number(settings.replyCooldownMinutes) || 0) * 60000;
      const now = Date.now();
      if (mentionReplies.size > 5000) pruneOlderThan(mentionReplies, now - Math.max(cooldownMs, 3600000));
      const fresh = mentioned.filter(({ user }) => {
        if (cooldownMs <= 0) return true;
        const key = mentionCooldownKey(message.guild.id, user.id, message.author.id);
        if (now - (mentionReplies.get(key) || 0) < cooldownMs) return false;
        mentionReplies.set(key, now);
        return true;
      });
      if (!fresh.length) return;

      const lines = fresh.map(({ user, entry }) => (
        `💤 **${user.username}** ${entry.message || settings.defaultMessage || 'is AFK right now.'}`
      ));
      await message.reply({
        content: lines.join('\n'),
        allowedMentions: { repliedUser: false, parse: [] },
      }).catch(() => {});
    },
  },

  commands: [
    defineCommand({
      name: 'afk',
      description: 'Set an AFK note, or clear it by running the command again',
      category: 'Community',
      feature: 'afk',
      cooldown: 3,
      options: (b) => b.addStringOption((o) => (
        o.setName('message').setDescription('What should Orbit tell people? Leave empty to clear or use the default.').setMaxLength(500)
      )),
      async run(ctx, interaction) {
        const record = ctx.store.ensure(interaction.guildId);
        const settings = record.settings.afk || {};
        const existing = record.data.afk?.[interaction.user.id];
        const raw = interaction.options.getString('message');

        if (raw === null && existing) {
          await ctx.store.mutate(interaction.guildId, (data) => {
            delete afkStore(data.data)[interaction.user.id];
          });
          return replySuccess(interaction, `Welcome back — your AFK note was cleared.`);
        }

        const maxLength = Math.max(20, Number(settings.maxLength) || 160);
        const text = String(raw || settings.defaultMessage || 'is AFK right now.').trim().slice(0, maxLength);
        await ctx.store.mutate(interaction.guildId, (data) => {
          afkStore(data.data)[interaction.user.id] = { message: text, since: Date.now() };
        });
        return interaction.reply({
          content: `💤 You are now AFK: **${text}**\nUse \`/afk\` again to clear it.`,
          flags: MessageFlags.Ephemeral,
        });
      },
    }),
  ],
};
