import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle, MessageFlags } from 'discord.js';
import { defineCommand } from '../core/commands.js';
import { baseEmbed } from '../core/embeds.js';
import { getChannel } from '../utils/discord.js';
import { replyError, replySuccess } from '../utils/responses.js';
import { pruneOlderThan } from '../utils/memory.js';

const pendingCaptchas = new Map();

function makeCode(length = 5) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}

async function postPanel(ctx, guild, values) {
  const channel = await getChannel(guild, values.channelId);
  if (!channel?.isTextBased?.()) throw new Error('Verification channel not found or is not text based.');
  const embed = baseEmbed('cyan')
    .setTitle(values.title || 'Verify to get access')
    .setDescription(values.message || 'Click below to verify.');
  const components = [];
  if (values.mode === 'button' || values.mode === 'captcha') {
    components.push(new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('verify:start').setLabel('Verify').setEmoji('✅').setStyle(ButtonStyle.Success),
    ));
  }
  const sent = await channel.send({ embeds: [embed], components });
  if (values.mode === 'reaction') {
    await sent.react(values.emoji || '✅').catch(() => {});
  }
  await ctx.store.mutate(guild.id, (data) => {
    data.data.verify = { ...values, messageId: sent.id, createdAt: Date.now() };
    data.settings.verify.channelId = values.channelId;
    data.settings.verify.mode = values.mode;
    data.settings.verify.roleId = values.roleId;
  });
  return sent;
}

async function grantRole(ctx, interaction) {
  const data = ctx.store.ensure(interaction.guildId);
  const roleId = data.data.verify?.roleId || data.settings.verify.roleId;
  if (!roleId) return replyError(interaction, 'No verification role is configured. Ask a server manager to run `/verify setup`.');
  const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
  if (!member) return replyError(interaction, 'Could not find your membership in this server.');
  if (member.roles.cache.has(roleId)) {
    return interaction.reply({ content: '✅ You are already verified.', flags: MessageFlags.Ephemeral }).catch(() => {});
  }
  const role = interaction.guild.roles.cache.get(roleId);
  if (!role) return replyError(interaction, 'The verification role no longer exists.');
  await member.roles.add(role, 'Passed verification').catch(() => {});
  return interaction.reply({ content: `✅ Verified! You now have **${role.name}**.`, flags: MessageFlags.Ephemeral }).catch(() => {});
}

export default {
  key: 'verify',
  events: {
    async messageReactionAdd(ctx, reaction, user) {
      if (user.bot || !reaction.message.guild) return;
      const guild = reaction.message.guild;
      const data = ctx.store.ensure(guild.id);
      const verify = data.data.verify;
      if (!verify?.messageId || verify.messageId !== reaction.message.id || verify.mode !== 'reaction') return;
      const expected = verify.emoji || '✅';
      if (String(reaction.emoji) !== expected && reaction.emoji.name !== expected) return;
      const member = await guild.members.fetch(user.id).catch(() => null);
      if (!member || !verify.roleId) return;
      if (!member.roles.cache.has(verify.roleId)) {
        await member.roles.add(verify.roleId, 'Reaction verification').catch(() => {});
      }
      await reaction.users.remove(user.id).catch(() => {});
    },
  },
  interactions: {
    async 'verify:start'(ctx, interaction) {
      const data = ctx.store.ensure(interaction.guildId);
      const verify = data.data.verify;
      if (verify?.mode === 'captcha') {
        const code = makeCode(data.settings.verify.captchaLength || 5);
        if (pendingCaptchas.size > 5000) {
          pruneOlderThan(pendingCaptchas, Date.now(), (value) => value?.expires);
        }
        pendingCaptchas.set(`${interaction.guildId}:${interaction.user.id}`, { code, expires: Date.now() + 5 * 60000 });
        const modal = new ModalBuilder().setCustomId('verify:submit').setTitle('Verification');
        modal.addComponents(new ActionRowBuilder().addComponents(
          new TextInputBuilder()
            .setCustomId('code')
            .setLabel(`Type the code: ${code}`)
            .setStyle(TextInputStyle.Short)
            .setMinLength(3)
            .setMaxLength(12)
            .setRequired(true),
        ));
        return interaction.showModal(modal);
      }
      return grantRole(ctx, interaction);
    },
    async 'verify:submit'(ctx, interaction) {
      const key = `${interaction.guildId}:${interaction.user.id}`;
      const pending = pendingCaptchas.get(key);
      const code = interaction.fields.getTextInputValue('code').trim().toUpperCase();
      if (!pending || pending.expires < Date.now() || pending.code !== code) {
        pendingCaptchas.delete(key);
        return replyError(interaction, 'That code is incorrect or has expired. Click Verify to try again.');
      }
      pendingCaptchas.delete(key);
      return grantRole(ctx, interaction);
    },
  },
  commands: [
    defineCommand({
      name: 'verify',
      description: 'Set up the verification panel',
      category: 'Moderation',
      feature: 'verify',
      permission: 'admin',
      options: (b) => b
        .addSubcommand((s) => s.setName('setup').setDescription('Post the verification panel')
          .addChannelOption((o) => o.setName('channel').setDescription('Channel to post in').setRequired(true))
          .addRoleOption((o) => o.setName('role').setDescription('Role granted on verification').setRequired(true))
          .addStringOption((o) => o.setName('mode').setDescription('Verification method').setRequired(true)
            .addChoices({ name: 'Button', value: 'button' }, { name: 'Captcha', value: 'captcha' }, { name: 'Reaction', value: 'reaction' }))
          .addStringOption((o) => o.setName('title').setDescription('Panel title'))
          .addStringOption((o) => o.setName('message').setDescription('Panel description')))
        .addSubcommand((s) => s.setName('status').setDescription('Show the current verification setup')),
      async run(ctx, interaction) {
        const sub = interaction.options.getSubcommand();
        const data = ctx.store.ensure(interaction.guildId);
        if (sub === 'status') {
          const v = data.data.verify || {};
          return interaction.reply({
            embeds: [baseEmbed('cyan').setTitle('Verification').addFields(
              { name: 'Mode', value: v.mode || data.settings.verify.mode, inline: true },
              { name: 'Role', value: v.roleId ? `<@&${v.roleId}>` : 'not set', inline: true },
              { name: 'Channel', value: v.channelId ? `<#${v.channelId}>` : 'not set', inline: true },
            )],
            flags: MessageFlags.Ephemeral,
          });
        }
        const channel = interaction.options.getChannel('channel', true);
        const role = interaction.options.getRole('role', true);
        const mode = interaction.options.getString('mode', true);
        const settings = data.settings.verify;
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const sent = await postPanel(ctx, interaction.guild, {
          channelId: channel.id,
          roleId: role.id,
          mode,
          title: interaction.options.getString('title') || settings.title,
          message: interaction.options.getString('message') || settings.message,
          emoji: settings.reactionEmoji || '✅',
        });
        return interaction.editReply({ content: `✅ Verification panel posted in ${sent.channel} (${mode}).` });
      },
    }),
  ],
};
