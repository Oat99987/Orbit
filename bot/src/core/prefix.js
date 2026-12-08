import { ApplicationCommandOptionType, MessageFlags } from 'discord.js';
import { buildSlashData, handleCommand } from './commands.js';

const TRUE_VALUES = new Set(['true', 'yes', 'y', 'on', '1']);
const FALSE_VALUES = new Set(['false', 'no', 'n', 'off', '0']);

/** Split a prefix-command argument string, honouring single and double quotes. */
export function tokenize(input) {
  const tokens = [];
  let current = '';
  let quote = null;
  let touched = false;

  for (let index = 0; index < String(input ?? '').length; index += 1) {
    const char = input[index];
    if (quote) {
      if (char === quote) {
        quote = null;
      } else if (char === '\\' && index + 1 < input.length) {
        index += 1;
        current += input[index];
      } else {
        current += char;
      }
      touched = true;
      continue;
    }

    if (char === '"' || char === "'") {
      quote = char;
      touched = true;
      continue;
    }

    if (/\s/.test(char)) {
      if (touched || current) {
        tokens.push(current);
        current = '';
        touched = false;
      }
      continue;
    }

    current += char;
    touched = true;
  }

  if (touched || current) tokens.push(current);
  return tokens;
}

function mentionId(token, kind) {
  const patterns = {
    user: /^<@!?(\d{15,25})>$/,
    role: /^<@&(\d{15,25})>$/,
    channel: /^<#(\d{15,25})>$/,
  };
  const match = patterns[kind]?.exec(String(token || ''));
  return match ? match[1] : null;
}

function rawId(token) {
  const value = String(token || '');
  return /^\d{15,25}$/.test(value) ? value : null;
}

function optionLabel(option) {
  return option.name;
}

function failure(message) {
  return { error: message };
}

function validateNumber(option, value) {
  if (typeof option.min_value === 'number' && value < option.min_value) {
    return `\`${optionLabel(option)}\` must be at least ${option.min_value}.`;
  }
  if (typeof option.max_value === 'number' && value > option.max_value) {
    return `\`${optionLabel(option)}\` must be at most ${option.max_value}.`;
  }
  return null;
}

function matchChoice(option, token) {
  const needle = String(token ?? '').toLowerCase();
  return (option.choices || []).find((choice) => (
    String(choice.value).toLowerCase() === needle
    || String(choice.name).toLowerCase() === needle
  ));
}

async function resolveMember(message, token, { search = true } = {}) {
  const id = mentionId(token, 'user') || rawId(token);
  if (id) {
    const member = await message.guild.members.fetch(id).catch(() => null);
    if (member) return member;
    const user = await message.client.users.fetch(id).catch(() => null);
    return user ? { user, id: user.id } : null;
  }

  const needle = String(token || '').replace(/^@/, '').toLowerCase();
  if (!needle) return null;

  const cached = message.guild.members.cache.find((member) => (
    member.user.username.toLowerCase() === needle
    || member.user.tag.toLowerCase() === needle
    || member.displayName.toLowerCase() === needle
  ));
  if (cached || !search) return cached || null;

  try {
    const results = await message.guild.members.fetch({ query: needle, limit: 5 });
    return results.find((member) => (
      member.user.username.toLowerCase() === needle
      || member.displayName.toLowerCase() === needle
    )) || results.first() || null;
  } catch {
    return null;
  }
}

async function resolveChannel(message, token) {
  const id = mentionId(token, 'channel') || rawId(token);
  if (id) {
    const channel = message.guild.channels.cache.get(id)
      || await message.guild.channels.fetch(id).catch(() => null);
    return channel || null;
  }

  const needle = String(token || '').replace(/^#/, '').toLowerCase();
  if (!needle) return null;
  return message.guild.channels.cache.find((channel) => channel.name?.toLowerCase() === needle) || null;
}

function resolveRole(message, token) {
  const id = mentionId(token, 'role') || rawId(token);
  if (id) return message.guild.roles.cache.get(id) || null;

  const needle = String(token || '').replace(/^@/, '').toLowerCase();
  if (!needle) return null;
  return message.guild.roles.cache.find((role) => role.name.toLowerCase() === needle) || null;
}

function resolveAttachment(message, token) {
  if (/^(attachment|file)$/i.test(String(token || '')) && message.attachments?.size) {
    return message.attachments.first();
  }
  if (!/^https?:\/\//i.test(String(token || ''))) return null;
  return {
    url: token,
    proxyURL: token,
    name: String(token).split('/').pop()?.split('?')[0] || 'file',
    size: 0,
    contentType: null,
  };
}

async function resolveValue(message, option, token) {
  switch (option.type) {
    case ApplicationCommandOptionType.String: {
      if (option.choices?.length) {
        const choice = matchChoice(option, token);
        return choice ? { value: choice.value } : failure(`\`${optionLabel(option)}\` must be one of: ${option.choices.map((c) => c.value).join(', ')}.`);
      }
      return { value: token };
    }
    case ApplicationCommandOptionType.Integer: {
      const value = Number(token);
      if (!Number.isInteger(value)) return failure(`\`${optionLabel(option)}\` must be a whole number.`);
      const problem = validateNumber(option, value);
      return problem ? failure(problem) : { value };
    }
    case ApplicationCommandOptionType.Number: {
      const value = Number(token);
      if (!Number.isFinite(value)) return failure(`\`${optionLabel(option)}\` must be a number.`);
      const problem = validateNumber(option, value);
      return problem ? failure(problem) : { value };
    }
    case ApplicationCommandOptionType.Boolean: {
      const value = String(token || '').toLowerCase();
      if (TRUE_VALUES.has(value)) return { value: true };
      if (FALSE_VALUES.has(value)) return { value: false };
      return failure(`\`${optionLabel(option)}\` must be true or false.`);
    }
    case ApplicationCommandOptionType.User: {
      const member = await resolveMember(message, token, { search: Boolean(option.required) });
      if (!member) return failure(`Could not find a member matching \`${token}\`.`);
      return { value: member.user || member };
    }
    case ApplicationCommandOptionType.Channel: {
      const channel = await resolveChannel(message, token);
      return channel ? { value: channel } : failure(`Could not find a channel matching \`${token}\`.`);
    }
    case ApplicationCommandOptionType.Role: {
      const role = resolveRole(message, token);
      return role ? { value: role } : failure(`Could not find a role matching \`${token}\`.`);
    }
    case ApplicationCommandOptionType.Mentionable: {
      const role = resolveRole(message, token);
      if (role) return { value: role };
      const member = await resolveMember(message, token);
      return member ? { value: member.user || member } : failure(`Could not find a member or role matching \`${token}\`.`);
    }
    case ApplicationCommandOptionType.Attachment: {
      const attachment = resolveAttachment(message, token);
      return attachment ? { value: attachment } : failure('Attachments must be a file URL (or attach a file and use `attachment`).');
    }
    default:
      return { value: token };
  }
}

function subcommandNames(options) {
  return options
    .filter((option) => option.type === ApplicationCommandOptionType.Subcommand)
    .map((option) => option.name);
}

export async function parsePrefixArguments(message, command, tokens) {
  const schema = buildSlashData(command).options || [];
  let group = null;
  let subcommand = null;
  let options = schema;
  const args = [...tokens];

  const groups = schema.filter((option) => option.type === ApplicationCommandOptionType.SubcommandGroup);
  if (groups.length) {
    const groupName = String(args.shift() || '').toLowerCase();
    const selectedGroup = groups.find((option) => option.name === groupName);
    if (!selectedGroup) {
      return failure(`Choose a group: ${groups.map((option) => option.name).join(', ')}.`);
    }
    group = selectedGroup.name;
    const subName = String(args.shift() || '').toLowerCase();
    const selected = (selectedGroup.options || [])
      .find((option) => option.type === ApplicationCommandOptionType.Subcommand && option.name === subName);
    if (!selected) {
      return failure(`Choose a subcommand: ${subcommandNames(selectedGroup.options || []).join(', ')}.`);
    }
    subcommand = selected.name;
    options = selected.options || [];
  } else if (schema.some((option) => option.type === ApplicationCommandOptionType.Subcommand)) {
    const subName = String(args.shift() || '').toLowerCase();
    const selected = schema.find((option) => (
      option.type === ApplicationCommandOptionType.Subcommand && option.name === subName
    ));
    if (!selected) {
      return failure(`Choose a subcommand: ${subcommandNames(schema).join(', ')}.`);
    }
    subcommand = selected.name;
    options = selected.options || [];
  }

  const values = new Map();
  for (let index = 0; index < options.length; index += 1) {
    const option = options[index];
    const isLast = index === options.length - 1;

    if (!args.length) {
      if (option.required) return failure(`Missing \`${optionLabel(option)}\`.`);
      continue;
    }

    // A trailing free-text option swallows the rest of the line so users do
    // not have to quote a whole reason.
    if (
      isLast
      && option.type === ApplicationCommandOptionType.String
      && !option.choices?.length
      && !option.autocomplete
    ) {
      values.set(option.name, args.splice(0).join(' '));
      continue;
    }

    const token = args.shift();
    const resolved = await resolveValue(message, option, token);
    if (resolved.error) {
      // Optional options are best-effort: if the token does not fit, leave it
      // for the next option instead of failing the whole command.
      if (option.required) return resolved;
      args.unshift(token);
      continue;
    }
    values.set(option.name, resolved.value);
  }

  if (args.length) return failure(`Too many arguments: ${args.join(' ')}`);

  return { values, subcommand, group };
}

function cleanPayload(payload) {
  const cleaned = { ...(payload || {}) };
  delete cleaned.ephemeral;
  delete cleaned.fetchReply;
  if (cleaned.flags !== undefined) {
    const flags = Number(cleaned.flags);
    if (!Number.isFinite(flags) || flags === 0 || (flags & MessageFlags.Ephemeral)) {
      delete cleaned.flags;
    }
  }
  return cleaned;
}

/**
 * Minimal ChatInputCommandInteraction-compatible object for prefix commands.
 * It covers the surface Orbit's command handlers use: options, replies,
 * deferral, guild/user/member/channel context and permission checks.
 */
export class PrefixInteraction {
  constructor({ message, commandName, values, subcommand, group }) {
    this.message = message;
    this.client = message.client;
    this.guild = message.guild;
    this.guildId = message.guild.id;
    this.channel = message.channel;
    this.channelId = message.channel.id;
    this.user = message.author;
    this.member = message.member;
    this.commandName = commandName;
    this.createdTimestamp = message.createdTimestamp;
    this.deferred = false;
    this.replied = false;
    this.initialMessage = null;

    const lookup = (name, required) => {
      const value = values.get(name);
      if (value === undefined && required) throw new Error(`Missing required option ${name}`);
      return value === undefined ? null : value;
    };

    this.options = {
      getSubcommand: () => subcommand,
      getSubcommandGroup: () => group,
      getString: (name, required) => lookup(name, required),
      getInteger: (name, required) => lookup(name, required),
      getNumber: (name, required) => lookup(name, required),
      getBoolean: (name, required) => lookup(name, required),
      getUser: (name, required) => lookup(name, required),
      getMember: (name, required) => lookup(name, required),
      getChannel: (name, required) => lookup(name, required),
      getRole: (name, required) => lookup(name, required),
      getMentionable: (name, required) => lookup(name, required),
      getAttachment: (name, required) => lookup(name, required),
      getFocused: () => '',
    };
  }

  isChatInputCommand() {
    return true;
  }

  isRepliable() {
    return true;
  }

  inGuild() {
    return true;
  }

  async send(payload) {
    const sent = await this.channel.send(cleanPayload(payload));
    this.initialMessage = sent;
    this.replied = true;
    return sent;
  }

  async reply(payload) {
    return this.send(payload);
  }

  async deferReply() {
    this.deferred = true;
    await this.channel.sendTyping().catch(() => {});
  }

  async editReply(payload) {
    if (this.initialMessage) {
      return this.initialMessage.edit(cleanPayload(payload));
    }
    return this.send(payload);
  }

  async followUp(payload) {
    return this.send(payload);
  }

  async showModal() {
    return this.send({
      content: `That action uses a Discord modal. Run \`/${this.commandName}\` instead.`,
    });
  }
}

export async function executePrefixCommand(ctx, message, commandName, tokens, settings = {}) {
  const command = ctx.commands.get(commandName);
  if (!command) return false;

  const parsed = await parsePrefixArguments(message, command, tokens);
  if (parsed.error) {
    const prefix = String(settings.prefix || '!').slice(0, 5);
    await message.channel.send({
      content: `${parsed.error}\nTry \`${prefix}help ${command.name}\` or \`/${command.name}\` for usage.`,
    }).catch(() => {});
    return true;
  }

  if (settings.deleteInvocation) {
    await message.delete().catch(() => {});
  }

  const interaction = new PrefixInteraction({
    message,
    commandName,
    values: parsed.values,
    subcommand: parsed.subcommand,
    group: parsed.group,
  });

  await handleCommand(ctx, interaction);
  return true;
}
