import { MessageFlags } from 'discord.js';
import { defineCommand } from '../core/commands.js';
import { baseEmbed, addFields } from '../core/embeds.js';
import { createCase } from '../utils/moderation.js';
import { getChannel } from '../utils/discord.js';
import { pruneOlderThan, pruneWindows } from '../utils/memory.js';

const INVITE_RE = /(?:discord\.(?:gg|com\/invite|me)\/)[\w-]+/i;
const LINK_RE = /https?:\/\/[^\s]+/i;
const recentActions = new Map();

function exempt(ctx, message, settings) {
  if (message.member?.permissions?.has?.('ManageMessages')) return true;
  const roles = message.member?.roles?.cache;
  if (roles && (settings.exemptRoles || []).some((id) => roles.has(id))) return true;
  if ((settings.exemptChannels || []).includes(message.channelId)) return true;
  return false;
}

function spamLimiter(ctx) {
  if (!ctx.automodSpam) ctx.automodSpam = new Map();
  return ctx.automodSpam;
}

function checkSpam(ctx, message, settings) {
  const windowMs = (settings.spamWindowSeconds || 5) * 1000;
  const threshold = settings.spamThreshold || 5;
  const now = Date.now();
  const limiter = spamLimiter(ctx);
  if (limiter.size > 5000) pruneWindows(limiter, now - Math.max(windowMs, 60000));
  const key = `${message.guild.id}:${message.author.id}`;
  const hits = (limiter.get(key) || []).filter((t) => now - t < windowMs);
  hits.push(now);
  limiter.set(key, hits);
  return hits.length >= threshold;
}

function detectViolations(ctx, message, settings) {
  const text = message.content || '';
  const violations = [];
  if (settings.antiInvites && INVITE_RE.test(text)) violations.push('invite');
  if (settings.antiLinks && LINK_RE.test(text) && !INVITE_RE.test(text)) violations.push('link');
  if (settings.antiCaps && text.length >= 10) {
    const letters = text.replace(/[^a-zA-Z]/g, '');
    if (letters.length >= 8) {
      const upper = letters.replace(/[^A-Z]/g, '').length;
      if ((upper / letters.length) * 100 >= (settings.capsThreshold || 70)) violations.push('caps');
    }
  }
  if (settings.antiMentions) {
    const count = (message.mentions?.users?.size || 0) + (message.mentions?.roles?.size || 0);
    if (count >= (settings.mentionThreshold || 5)) violations.push('mentions');
  }
  const badWords = String(settings.badWords || '')
    .split(',')
    .map((w) => w.trim().toLowerCase())
    .filter((w) => w.length >= 2);
  if (badWords.some((word) => text.toLowerCase().includes(word))) violations.push('badword');
  if (settings.antiSpam && checkSpam(ctx, message, settings)) violations.push('spam');
  return violations;
}

async function applyAction(ctx, message, filter, settings) {
  const dedupeKey = `${message.guild.id}:${message.author.id}:${filter}`;
  const now = Date.now();
  if (now - (recentActions.get(dedupeKey) || 0) < 8000) return;
  if (recentActions.size > 5000) pruneOlderThan(recentActions, now - 60000);
  recentActions.set(dedupeKey, now);

  const member = message.member;
  const user = message.author;
  const action = settings.action || 'delete';
  const reason = `Auto-mod: ${filter}`;

  await message.delete().catch(() => {});

  if (member) {
    if (action === 'timeout') {
      await member.timeout((settings.timeoutMinutes || 10) * 60000, reason).catch(() => {});
    } else if (action === 'kick') {
      await member.kick(reason).catch(() => {});
    } else if (action === 'ban') {
      await message.guild.members.ban(user.id, { reason }).catch(() => {});
    }
  }

  await createCase(ctx, message.guild, {
    user,
    moderator: ctx.client.user,
    action: `automod-${filter}`,
    reason,
    dm: false,
    metadata: { messageId: message.id, channelId: message.channelId, detail: message.content?.slice(0, 500) },
  });

  const logChannel = await getChannel(message.guild, settings.logChannelId);
  if (logChannel?.isTextBased?.()) {
    const embed = baseEmbed('warn')
      .setTitle(`Auto-mod · ${filter}`)
      .setDescription(`**${user.tag}** in ${message.channel}\n\n${String(message.content || '').slice(0, 800) || '*no text*'}`)
      .addFields({ name: 'Action', value: action, inline: true });
    await logChannel.send({ embeds: [embed] }).catch(() => {});
  }
}

export default {
  key: 'automod',
  events: {
    async messageCreate(ctx, message) {
      if (!message.inGuild() || message.author.bot || message.system) return;
      const settings = ctx.store.setting(message.guild.id, 'automod', undefined) || ctx.store.ensure(message.guild.id).settings.automod;
      if (exempt(ctx, message, settings)) return;
      const violations = detectViolations(ctx, message, settings);
      for (const filter of violations) {
        await applyAction(ctx, message, filter, settings);
      }
    },
  },
  commands: [
    defineCommand({
      name: 'automod',
      description: 'Inspect the auto-moderation configuration',
      category: 'Moderation',
      feature: 'automod',
      permission: 'mod',
      options: (b) => b.addSubcommand((s) => s.setName('status').setDescription('Show the active filters'))
        .addSubcommand((s) => s.setName('test').setDescription('Test a message against the filters')
          .addStringOption((o) => o.setName('text').setDescription('Message to test').setRequired(true))),
      async run(ctx, interaction) {
        const settings = ctx.store.ensure(interaction.guildId).settings.automod;
        const sub = interaction.options.getSubcommand();
        if (sub === 'test') {
          const text = interaction.options.getString('text', true);
          const fake = { content: text, mentions: { users: { size: (text.match(/<@!?\d+>/g) || []).length }, roles: { size: (text.match(/<@&\d+>/g) || []).length } } };
          const violations = [];
          if (settings.antiInvites && INVITE_RE.test(text)) violations.push('invite');
          if (settings.antiLinks && LINK_RE.test(text) && !INVITE_RE.test(text)) violations.push('link');
          if (settings.antiMentions && fake.mentions.users.size + fake.mentions.roles.size >= (settings.mentionThreshold || 5)) violations.push('mentions');
          const badWords = String(settings.badWords || '').split(',').map((w) => w.trim().toLowerCase()).filter(Boolean);
          if (badWords.some((w) => text.toLowerCase().includes(w))) violations.push('badword');
          return interaction.reply({
            content: violations.length ? `🚩 Would trigger: **${violations.join(', ')}** → action: **${settings.action}**` : '✅ No filters would trigger.',
            flags: MessageFlags.Ephemeral,
          });
        }
        const embed = baseEmbed('cyan').setTitle('Auto-moderation');
        addFields(embed, [
          { name: 'Action', value: settings.action, inline: true },
          { name: 'Anti-spam', value: settings.antiSpam ? `${settings.spamThreshold} / ${settings.spamWindowSeconds}s` : 'off', inline: true },
          { name: 'Anti-caps', value: settings.antiCaps ? `${settings.capsThreshold}%` : 'off', inline: true },
          { name: 'Anti-links', value: settings.antiLinks ? 'on' : 'off', inline: true },
          { name: 'Anti-invites', value: settings.antiInvites ? 'on' : 'off', inline: true },
          { name: 'Mass mentions', value: settings.antiMentions ? `≥ ${settings.mentionThreshold}` : 'off', inline: true },
          { name: 'Bad words', value: String(settings.badWords || 'none').slice(0, 500) },
          { name: 'Exempt roles', value: (settings.exemptRoles || []).map((id) => `<@&${id}>`).join(', ') || 'none' },
          { name: 'Exempt channels', value: (settings.exemptChannels || []).map((id) => `<#${id}>`).join(', ') || 'none' },
        ]);
        return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      },
    }),
  ],
};
