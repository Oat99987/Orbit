import { applyPlaceholders } from '@orbit/shared';
import { defineCommand } from '../core/commands.js';
import { hasPermission } from '../core/permissions.js';
import { baseEmbed, truncate } from '../core/embeds.js';
import { replyError, replySuccess } from '../utils/responses.js';
import { pruneOlderThan } from '../utils/memory.js';

const MAX_RULES = 100;
const cooldowns = new Map();

function rulesOf(data) {
  if (!Array.isArray(data.autoresponders)) data.autoresponders = [];
  return data.autoresponders;
}

function matches(rule, content, settings) {
  const haystack = settings.caseSensitive ? content : content.toLowerCase();
  const trigger = settings.caseSensitive ? rule.trigger : rule.trigger.toLowerCase();
  switch (rule.match) {
    case 'exact': return haystack === trigger;
    case 'startswith': return haystack.startsWith(trigger);
    default: return haystack.includes(trigger);
  }
}

function cooldownKey(guildId, userId, ruleId) {
  return `${guildId}:${userId}:${ruleId}`;
}

export default {
  key: 'autoresponder',
  events: {
    async messageCreate(ctx, message) {
      if (!message.inGuild() || message.author.bot || message.system) return;
      const content = String(message.content || '').trim();
      if (!content) return;

      const record = ctx.store.ensure(message.guild.id);
      const settings = record.settings.autoresponder || {};
      if (message.channel?.isThread?.() && settings.replyInThreads === false) return;
      const rules = rulesOf(record.data);
      if (!rules.length) return;

      const minLength = Math.max(1, Number(settings.minTriggerLength) || 2);
      const maxReplies = Math.max(1, Math.min(5, Number(settings.maxRepliesPerMessage) || 1));
      const cooldownMs = Math.max(0, Number(settings.cooldownSeconds) || 0) * 1000;
      const now = Date.now();
      if (cooldowns.size > 5000) pruneOlderThan(cooldowns, now - Math.max(cooldownMs, 3600000));
      let sent = 0;

      for (const rule of rules) {
        if (sent >= maxReplies) break;
        if (!rule?.trigger || rule.trigger.length < minLength || !rule.response) continue;
        if (!matches(rule, content, settings)) continue;

        const key = cooldownKey(message.guild.id, message.author.id, rule.id);
        if (now - (cooldowns.get(key) || 0) < cooldownMs) continue;
        if (cooldownMs > 0) cooldowns.set(key, now);

        const output = applyPlaceholders(rule.response, {
          user: message.author,
          member: message.member,
          guild: message.guild,
          extra: { channel: message.channel, count: message.guild.memberCount },
        }).slice(0, 1900);
        await message.reply({
          content: output,
          allowedMentions: { repliedUser: false, parse: [] },
        }).catch(() => {});
        sent += 1;
      }
    },
  },

  commands: [
    defineCommand({
      name: 'autoresponder',
      description: 'Manage automatic replies that trigger on message keywords',
      category: 'Automation',
      feature: 'autoresponder',
      cooldown: 3,
      options: (b) => b
        .addSubcommand((s) => s.setName('add').setDescription('Add or replace an auto-reply (staff)')
          .addStringOption((o) => o.setName('trigger').setDescription('Word or phrase to look for').setRequired(true).setMaxLength(80))
          .addStringOption((o) => o.setName('match').setDescription('How to match the trigger')
            .addChoices(
              { name: 'Contains the phrase', value: 'contains' },
              { name: 'Exactly equals the message', value: 'exact' },
              { name: 'Starts with the phrase', value: 'startswith' },
            ))
          .addStringOption((o) => o.setName('response').setDescription('Reply text; supports {user}, {username}, {server}, {channel}').setRequired(true).setMaxLength(1500)))
        .addSubcommand((s) => s.setName('remove').setDescription('Remove an auto-reply (staff)')
          .addStringOption((o) => o.setName('trigger').setDescription('Trigger phrase').setRequired(true).setAutocomplete(true)))
        .addSubcommand((s) => s.setName('list').setDescription('List every auto-reply'))
        .addSubcommand((s) => s.setName('clear').setDescription('Remove every auto-reply (staff)')),
      async autocomplete(ctx, interaction) {
        const needle = String(interaction.options.getFocused(true).value || '').toLowerCase();
        return rulesOf(ctx.store.ensure(interaction.guildId).data)
          .filter((rule) => !needle || rule.trigger.toLowerCase().includes(needle))
          .slice(0, 25)
          .map((rule) => ({ name: `${rule.trigger} → ${truncate(rule.response, 60)}`, value: rule.trigger }));
      },
      async run(ctx, interaction) {
        const sub = interaction.options.getSubcommand();
        const guildId = interaction.guildId;

        if (sub === 'list') {
          const rules = rulesOf(ctx.store.ensure(guildId).data);
          if (!rules.length) return replySuccess(interaction, 'No auto-replies configured yet.');
          const embed = baseEmbed('cyan')
            .setTitle('💬 Auto Responder rules')
            .setDescription(rules.map((rule, index) => (
              `**${index + 1}.** \`${rule.trigger}\` *(${rule.match || 'contains'})*\n> ${truncate(rule.response, 160)}`
            )).join('\n\n'))
            .setFooter({ text: `${rules.length} rule(s) · /autoresponder add` });
          return interaction.reply({ embeds: [embed] });
        }

        if (!hasPermission(ctx, interaction, 'staff')) {
          return replyError(interaction, 'You need staff permissions to change auto-replies.');
        }

        if (sub === 'clear') {
          const removed = rulesOf(ctx.store.ensure(guildId).data).length;
          await ctx.store.mutate(guildId, (data) => { data.data.autoresponders = []; });
          return replySuccess(interaction, `Removed **${removed}** auto-reply rule(s).`);
        }

        const trigger = interaction.options.getString('trigger', true).trim();

        if (sub === 'remove') {
          const outcome = await ctx.store.mutate(guildId, (data) => {
            const rules = rulesOf(data.data);
            const rule = rules.find((entry) => entry.trigger.toLowerCase() === trigger.toLowerCase());
            if (!rule) return { error: `No auto-reply uses the trigger \`${trigger}\`.` };
            data.data.autoresponders = rules.filter((entry) => entry.id !== rule.id);
            return { rule };
          });
          if (outcome?.error) return replyError(interaction, outcome.error);
          return replySuccess(interaction, `Removed the auto-reply for \`${outcome.rule.trigger}\`.`);
        }

        const response = interaction.options.getString('response', true).trim();
        if (!trigger || !response) return replyError(interaction, 'A trigger and a response are required.');
        const match = interaction.options.getString('match') || 'contains';

        const outcome = await ctx.store.mutate(guildId, (data) => {
          const rules = rulesOf(data.data);
          const existing = rules.find((entry) => entry.trigger.toLowerCase() === trigger.toLowerCase());
          const rule = {
            id: existing?.id || `ar_${crypto.randomUUID().slice(0, 8)}`,
            trigger: trigger.slice(0, 80),
            response: response.slice(0, 1500),
            match,
            createdBy: existing?.createdBy || interaction.user.id,
            createdAt: existing?.createdAt || Date.now(),
            updatedAt: Date.now(),
          };
          data.data.autoresponders = [...rules.filter((entry) => entry.id !== rule.id), rule].slice(-MAX_RULES);
          return { rule, replaced: Boolean(existing) };
        });
        return replySuccess(
          interaction,
          `${outcome.replaced ? 'Updated' : 'Added'} the auto-reply for \`${outcome.rule.trigger}\` (${outcome.rule.match}).`,
        );
      },
    }),
  ],
};
