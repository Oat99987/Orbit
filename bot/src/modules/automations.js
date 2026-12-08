import { MessageFlags } from 'discord.js';
import { applyPlaceholders, cronMatches, newId } from '@orbit/shared';
import { defineCommand } from '../core/commands.js';
import { baseEmbed } from '../core/embeds.js';
import { getChannel } from '../utils/discord.js';
import { replyError, replySuccess } from '../utils/responses.js';

const TRIGGERS = [
  { name: 'Member joins', value: 'memberJoin' },
  { name: 'Member leaves', value: 'memberLeave' },
  { name: 'Message keyword', value: 'keyword' },
  { name: 'Reaction added', value: 'reaction' },
  { name: 'Schedule (cron)', value: 'schedule' },
];

const ACTIONS = [
  { name: 'Send a channel message', value: 'message' },
  { name: 'DM the member', value: 'dm' },
  { name: 'Add a role', value: 'addRole' },
  { name: 'Remove a role', value: 'removeRole' },
  { name: 'React to the message', value: 'react' },
];

function render(text, context) {
  return applyPlaceholders(text || '', context);
}

async function runActions(ctx, guild, rule, context) {
  for (const action of rule.actions) {
    try {
      if (action.type === 'message' && action.channelId) {
        const channel = await getChannel(guild, action.channelId);
        if (channel?.isTextBased?.()) {
          await channel.send({
            content: render(action.message || '', context),
            allowedMentions: { parse: ['users', 'roles'] },
          });
        }
      } else if (action.type === 'dm' && context.user) {
        await context.user.send(render(action.message || 'Hello!', context)).catch(() => {});
      } else if ((action.type === 'addRole' || action.type === 'removeRole') && action.roleId && context.member) {
        const role = guild.roles.cache.get(action.roleId);
        if (!role) continue;
        if (role.position >= guild.members.me.roles.highest.position) continue;
        if (action.type === 'addRole') await context.member.roles.add(role, 'Automation').catch(() => {});
        else await context.member.roles.remove(role, 'Automation').catch(() => {});
      } else if (action.type === 'react' && action.emoji && context.message) {
        await context.message.react(action.emoji).catch(() => {});
      }
    } catch (err) {
      ctx.logger.debug(`Automation "${rule.name}" action ${action.type} failed`, err);
    }
  }
}

async function fire(ctx, guild, triggerType, context, matcher = () => true) {
  const rules = ctx.store.ensure(guild.id).data.automations || [];
  for (const rule of rules) {
    if (!rule.enabled || rule.trigger?.type !== triggerType) continue;
    if (!matcher(rule)) continue;
    await runActions(ctx, guild, rule, context);
  }
}

function minuteKey(date) {
  return `${date.getUTCFullYear()}-${date.getUTCMonth()}-${date.getUTCDate()}-${date.getUTCHours()}-${date.getUTCMinutes()}`;
}

export default {
  key: 'automations',
  init(ctx) {
    ctx.automationRuns = ctx.automationRuns || new Set();
  },
  events: {
    async guildMemberAdd(ctx, member) {
      if (member.user.bot) return;
      await fire(ctx, member.guild, 'memberJoin', { member, user: member.user, guild: member.guild });
    },
    async guildMemberRemove(ctx, member) {
      if (member.user.bot) return;
      await fire(ctx, member.guild, 'memberLeave', { member, user: member.user, guild: member.guild });
    },
    async messageCreate(ctx, message) {
      if (!message.inGuild() || message.author.bot || message.system) return;
      const content = (message.content || '').toLowerCase();
      await fire(
        ctx,
        message.guild,
        'keyword',
        { member: message.member, user: message.author, guild: message.guild, message, channel: message.channel },
        (rule) => content.includes(String(rule.trigger.keyword || '').toLowerCase()),
      );
    },
    async messageReactionAdd(ctx, reaction, user) {
      if (user.bot || !reaction.message.guild) return;
      const guild = reaction.message.guild;
      const emoji = String(reaction.emoji);
      const member = await guild.members.fetch(user.id).catch(() => null);
      await fire(
        ctx,
        guild,
        'reaction',
        { member, user, guild, message: reaction.message, channel: reaction.message.channel },
        (rule) => rule.trigger.emoji === emoji || rule.trigger.emoji === reaction.emoji.name,
      );
    },
  },
  crons: [
    {
      name: 'automations-schedule',
      schedule: '* * * * *',
      async handler(ctx, guild) {
        if (!ctx.store.setting(guild.id, 'automations', 'allowScheduleTriggers', true)) return;
        const now = new Date();
        const key = minuteKey(now);
        const rules = ctx.store.ensure(guild.id).data.automations || [];
        for (const rule of rules) {
          if (!rule.enabled || rule.trigger?.type !== 'schedule') continue;
          if (!rule.trigger.cron || !cronMatches(rule.trigger.cron, now)) continue;
          const dedupe = `${guild.id}:${rule.id}:${key}`;
          if (ctx.automationRuns.has(dedupe)) continue;
          ctx.automationRuns.add(dedupe);
          if (ctx.automationRuns.size > 2000) ctx.automationRuns.clear();
          await runActions(ctx, guild, rule, { guild, extra: {} });
        }
      },
    },
  ],
  commands: [
    defineCommand({
      name: 'automation',
      description: 'Create trigger → action automations',
      category: 'Automation & Tools',
      feature: 'automations',
      permission: 'admin',
      options: (b) => b
        .addSubcommand((s) => s.setName('create').setDescription('Create an automation')
          .addStringOption((o) => o.setName('name').setDescription('Automation name').setRequired(true).setMaxLength(80))
          .addStringOption((o) => o.setName('trigger').setDescription('When should it run?').setRequired(true).addChoices(...TRIGGERS))
          .addStringOption((o) => o.setName('action').setDescription('What should it do?').setRequired(true).addChoices(...ACTIONS))
          .addStringOption((o) => o.setName('message').setDescription('Message to send (supports placeholders)').setMaxLength(1500))
          .addChannelOption((o) => o.setName('channel').setDescription('Channel for the message action'))
          .addRoleOption((o) => o.setName('role').setDescription('Role for add/remove role actions'))
          .addStringOption((o) => o.setName('keyword').setDescription('Keyword for the keyword trigger').setMaxLength(200))
          .addStringOption((o) => o.setName('emoji').setDescription('Emoji for reaction triggers/actions').setMaxLength(80))
          .addStringOption((o) => o.setName('schedule').setDescription('Cron expression (e.g. 0 9 * * *)').setMaxLength(80)))
        .addSubcommand((s) => s.setName('list').setDescription('List automations'))
        .addSubcommand((s) => s.setName('toggle').setDescription('Enable or disable an automation')
          .addStringOption((o) => o.setName('id').setDescription('Automation ID').setRequired(true).setAutocomplete(true)))
        .addSubcommand((s) => s.setName('delete').setDescription('Delete an automation')
          .addStringOption((o) => o.setName('id').setDescription('Automation ID').setRequired(true).setAutocomplete(true))),
      async autocomplete(ctx, interaction) {
        const query = interaction.options.getFocused().toLowerCase();
        const rules = ctx.store.ensure(interaction.guildId).data.automations || [];
        return rules
          .filter((r) => r.name.toLowerCase().includes(query) || r.id.includes(query))
          .slice(0, 25)
          .map((r) => ({ name: `${r.enabled ? '🟢' : '⚪'} ${r.name}`, value: r.id }));
      },
      async run(ctx, interaction) {
        const sub = interaction.options.getSubcommand();
        const data = ctx.store.ensure(interaction.guildId);

        if (sub === 'list') {
          const rules = data.data.automations || [];
          return interaction.reply({
            embeds: [baseEmbed('cyan').setTitle('Automations').setDescription(rules.length
              ? rules.map((r) => `${r.enabled ? '🟢' : '⚪'} **${r.name}** · \`${r.id}\`\n> ${r.trigger.type} → ${r.actions.map((a) => a.type).join(', ')}`).join('\n\n')
              : 'No automations yet. Create one with `/automation create`.')],
            flags: MessageFlags.Ephemeral,
          });
        }

        if (sub === 'create') {
          const name = interaction.options.getString('name', true);
          const triggerType = interaction.options.getString('trigger', true);
          const actionType = interaction.options.getString('action', true);
          const message = interaction.options.getString('message') || '';
          const channel = interaction.options.getChannel('channel');
          const role = interaction.options.getRole('role');
          const keyword = interaction.options.getString('keyword');
          const emoji = interaction.options.getString('emoji');
          const schedule = interaction.options.getString('schedule');

          const trigger = { type: triggerType };
          if (triggerType === 'keyword') {
            if (!keyword) return replyError(interaction, 'The keyword trigger needs a `keyword`.');
            trigger.keyword = keyword;
          }
          if (triggerType === 'reaction') {
            if (!emoji) return replyError(interaction, 'The reaction trigger needs an `emoji`.');
            trigger.emoji = emoji;
          }
          if (triggerType === 'schedule') {
            if (!schedule) return replyError(interaction, 'The schedule trigger needs a cron `schedule`.');
            trigger.cron = schedule;
          }

          const action = { type: actionType, message: message || undefined };
          if (actionType === 'message') {
            const channelId = channel?.id || data.settings.automations?.channelId;
            if (!channelId) return replyError(interaction, 'The message action needs a `channel`.');
            action.channelId = channelId;
          }
          if (actionType === 'addRole' || actionType === 'removeRole') {
            if (!role) return replyError(interaction, 'Role actions need a `role`.');
            action.roleId = role.id;
          }
          if (actionType === 'react') {
            if (!emoji) return replyError(interaction, 'The react action needs an `emoji`.');
            action.emoji = emoji;
          }

          const rule = {
            id: newId('auto'),
            name,
            enabled: true,
            trigger,
            actions: [action],
            createdBy: interaction.user.id,
            createdAt: Date.now(),
          };
          await ctx.store.mutate(interaction.guildId, (d) => {
            d.data.automations.push(rule);
          });
          return replySuccess(interaction, `Created automation **${name}** (\`${rule.id}\`).`);
        }

        const id = interaction.options.getString('id', true);
        const rule = (data.data.automations || []).find((r) => r.id === id);
        if (!rule) return replyError(interaction, 'No automation found with that ID.');

        if (sub === 'toggle') {
          await ctx.store.mutate(interaction.guildId, (d) => {
            const live = d.data.automations.find((r) => r.id === id);
            if (live) live.enabled = !live.enabled;
          });
          return replySuccess(interaction, `**${rule.name}** is now ${rule.enabled ? 'disabled' : 'enabled'}.`);
        }

        await ctx.store.mutate(interaction.guildId, (d) => {
          d.data.automations = d.data.automations.filter((r) => r.id !== id);
        });
        return replySuccess(interaction, `Deleted automation **${rule.name}**.`);
      },
    }),
  ],
};
