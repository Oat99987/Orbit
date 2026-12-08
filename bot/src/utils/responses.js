import { MessageFlags } from 'discord.js';
/** Reply helpers that work whether or not the interaction was deferred. */
export async function reply(interaction, payload) {
  if (interaction.deferred || interaction.replied) return interaction.followUp(payload);
  return interaction.reply(payload);
}

export async function replyError(interaction, message) {
  return reply(interaction, { content: `❌ ${message}`, flags: MessageFlags.Ephemeral });
}

export async function replySuccess(interaction, message) {
  return reply(interaction, { content: `✅ ${message}`, flags: MessageFlags.Ephemeral });
}

export async function replyInfo(interaction, payload) {
  return reply(interaction, payload);
}

/** Defer quietly when the handler will take more than ~2 seconds. */
export async function defer(interaction, ephemeral = true) {
  if (interaction.deferred || interaction.replied) return;
  await interaction.deferReply(ephemeral ? { flags: MessageFlags.Ephemeral } : {});
}
