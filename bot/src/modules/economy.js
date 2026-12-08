import { MessageFlags } from 'discord.js';
import { ensureUser, newId } from '@orbit/shared';
import { defineCommand } from '../core/commands.js';
import { baseEmbed } from '../core/embeds.js';
import { hasPermission } from '../core/permissions.js';
import { replyError, replySuccess } from '../utils/responses.js';

function settingsOf(ctx, guildId) {
  return ctx.store.ensure(guildId).settings.economy;
}

function money(settings, amount) {
  return `${settings.currencySymbol || '🪙'} **${Number(amount).toLocaleString()}** ${settings.currencyName || 'coins'}`;
}

function emitBalance(ctx, guildId, userId, balance) {
  ctx.client.emit('orbit:balance', { guildId, userId, balance });
}

async function changeBalance(ctx, guildId, userId, delta) {
  const result = await ctx.store.mutate(guildId, (data) => {
    const user = ensureUser(data, userId);
    user.balance = Math.max(0, user.balance + delta);
    return { balance: user.balance };
  });
  emitBalance(ctx, guildId, userId, result.balance);
  return result.balance;
}

export default {
  key: 'economy',
  commands: [
    defineCommand({
      name: 'balance',
      description: 'Show a member’s balance',
      category: 'Engagement',
      feature: 'economy',
      cooldown: 3,
      options: (b) => b.addUserOption((o) => o.setName('user').setDescription('Defaults to you')),
      async run(ctx, interaction) {
        const user = interaction.options.getUser('user') || interaction.user;
        const data = ctx.store.ensure(interaction.guildId);
        const record = ensureUser(data, user.id);
        const settings = data.settings.economy;
        return interaction.reply({
          embeds: [baseEmbed('cyan').setTitle(`${user.tag}’s balance`).setThumbnail(user.displayAvatarURL({ size: 128 }))
            .setDescription(money(settings, record.balance))],
        });
      },
    }),
    defineCommand({
      name: 'daily',
      description: 'Claim your daily reward (streak bonus included)',
      category: 'Engagement',
      feature: 'economy',
      cooldown: 5,
      async run(ctx, interaction) {
        const settings = settingsOf(ctx, interaction.guildId);
        const result = await ctx.store.mutate(interaction.guildId, (data) => {
          const user = ensureUser(data, interaction.user.id);
          const now = Date.now();
          if (now - (user.lastDaily || 0) < 20 * 3600000) {
            return { tooSoon: true, remaining: 20 * 3600000 - (now - user.lastDaily) };
          }
          const streak = now - (user.lastDaily || 0) < 48 * 3600000 ? (user.dailyStreak || 0) + 1 : 1;
          const amount = Math.round((settings.dailyAmount || 100) * (1 + Math.min(streak - 1, 6) * 0.1));
          user.dailyStreak = streak;
          user.lastDaily = now;
          user.balance += amount;
          return { amount, streak, balance: user.balance };
        });
        if (result.tooSoon) {
          return replyError(interaction, `You already claimed today. Try again <t:${Math.floor((Date.now() + result.remaining) / 1000)}:R>.`);
        }
        emitBalance(ctx, interaction.guildId, interaction.user.id, result.balance);
        return interaction.reply({
          embeds: [baseEmbed('success').setTitle('Daily reward').setDescription(`${money(settings, result.amount)}\n🔥 Streak: **${result.streak}** · Balance: ${money(settings, result.balance)}`)],
        });
      },
    }),
    defineCommand({
      name: 'work',
      description: 'Work for some currency',
      category: 'Engagement',
      feature: 'economy',
      cooldown: 5,
      async run(ctx, interaction) {
        const settings = settingsOf(ctx, interaction.guildId);
        const result = await ctx.store.mutate(interaction.guildId, (data) => {
          const user = ensureUser(data, interaction.user.id);
          const now = Date.now();
          const cooldown = (settings.workCooldownHours || 1) * 3600000;
          if (now - (user.lastWork || 0) < cooldown) return { tooSoon: true, remaining: cooldown - (now - user.lastWork) };
          const min = Math.min(settings.workMin || 20, settings.workMax || 60);
          const max = Math.max(settings.workMin || 20, settings.workMax || 60);
          const amount = Math.floor(Math.random() * (max - min + 1)) + min;
          user.lastWork = now;
          user.balance += amount;
          return { amount, balance: user.balance };
        });
        if (result.tooSoon) return replyError(interaction, `You are tired. Work again <t:${Math.floor((Date.now() + result.remaining) / 1000)}:R>.`);
        emitBalance(ctx, interaction.guildId, interaction.user.id, result.balance);
        return interaction.reply({ content: `💼 You worked and earned ${money(settings, result.amount)}. Balance: ${money(settings, result.balance)}` });
      },
    }),
    defineCommand({
      name: 'gamble',
      description: 'Bet some currency on a coin flip or dice roll',
      category: 'Engagement',
      feature: 'economy',
      cooldown: 5,
      options: (b) => b
        .addIntegerOption((o) => o.setName('amount').setDescription('How much to bet').setRequired(true).setMinValue(10))
        .addStringOption((o) => o.setName('game').setDescription('Game to play').setRequired(true)
          .addChoices({ name: 'Coin flip (x2)', value: 'coinflip' }, { name: 'Dice guess (x5)', value: 'dice' }))
        .addIntegerOption((o) => o.setName('guess').setDescription('Dice only: guess 1-6').setMinValue(1).setMaxValue(6)),
      async run(ctx, interaction) {
        const settings = settingsOf(ctx, interaction.guildId);
        const amount = interaction.options.getInteger('amount', true);
        const game = interaction.options.getString('game', true);
        const guess = interaction.options.getInteger('guess');
        if (amount > (settings.gambleMax || 1000)) return replyError(interaction, `The maximum bet is ${money(settings, settings.gambleMax || 1000)}.`);
        if (game === 'dice' && !guess) return replyError(interaction, 'Pick a number from 1 to 6 for the dice game.');

        const outcome = await ctx.store.mutate(interaction.guildId, (data) => {
          const user = ensureUser(data, interaction.user.id);
          if (user.balance < amount) return { broke: true };
          user.balance -= amount;
          let won = false;
          let detail = '';
          if (game === 'coinflip') {
            won = Math.random() < 0.48;
            detail = won ? 'Heads — you won!' : 'Tails — you lost.';
          } else {
            const roll = Math.floor(Math.random() * 6) + 1;
            won = roll === guess;
            detail = `You guessed **${guess}**, rolled **${roll}**.`;
          }
          if (won) user.balance += amount * (game === 'dice' ? 5 : 2);
          return { balance: user.balance, won, detail, payout: won ? amount * (game === 'dice' ? 5 : 2) : 0 };
        });
        if (outcome.broke) return replyError(interaction, 'You do not have enough currency for that bet.');
        emitBalance(ctx, interaction.guildId, interaction.user.id, outcome.balance);
        return interaction.reply({
          embeds: [baseEmbed(outcome.won ? 'success' : 'error')
            .setTitle(outcome.won ? '🎉 You won!' : '💸 You lost')
            .setDescription(`${outcome.detail}\nBalance: ${money(settings, outcome.balance)}`)],
        });
      },
    }),
    defineCommand({
      name: 'pay',
      description: 'Send currency to another member',
      category: 'Engagement',
      feature: 'economy',
      cooldown: 5,
      options: (b) => b
        .addUserOption((o) => o.setName('user').setDescription('Recipient').setRequired(true))
        .addIntegerOption((o) => o.setName('amount').setDescription('Amount').setRequired(true).setMinValue(1)),
      async run(ctx, interaction) {
        const target = interaction.options.getUser('user', true);
        const amount = interaction.options.getInteger('amount', true);
        if (target.id === interaction.user.id) return replyError(interaction, 'You cannot pay yourself.');
        if (target.bot) return replyError(interaction, 'Bots do not need currency.');
        const settings = settingsOf(ctx, interaction.guildId);
        const result = await ctx.store.mutate(interaction.guildId, (data) => {
          const from = ensureUser(data, interaction.user.id);
          const to = ensureUser(data, target.id);
          if (from.balance < amount) return { broke: true };
          from.balance -= amount;
          to.balance += amount;
          return { balance: from.balance };
        });
        if (result.broke) return replyError(interaction, 'You do not have that much currency.');
        emitBalance(ctx, interaction.guildId, interaction.user.id, result.balance);
        emitBalance(ctx, interaction.guildId, target.id, 0);
        return replySuccess(interaction, `Sent ${money(settings, amount)} to ${target}.`);
      },
    }),
    defineCommand({
      name: 'shop',
      description: 'Browse or manage the server shop',
      category: 'Engagement',
      feature: 'economy',
      cooldown: 3,
      options: (b) => b
        .addSubcommand((s) => s.setName('list').setDescription('Show the shop'))
        .addSubcommand((s) => s.setName('add').setDescription('Add an item (staff only)')
          .addStringOption((o) => o.setName('name').setDescription('Item name').setRequired(true))
          .addIntegerOption((o) => o.setName('price').setDescription('Price').setRequired(true).setMinValue(1))
          .addStringOption((o) => o.setName('description').setDescription('Description'))
          .addRoleOption((o) => o.setName('role').setDescription('Role granted on purchase'))
          .addIntegerOption((o) => o.setName('stock').setDescription('Limited stock (empty = unlimited)')))
        .addSubcommand((s) => s.setName('remove').setDescription('Remove an item (staff only)')
          .addStringOption((o) => o.setName('item').setDescription('Item ID').setRequired(true))),
      async run(ctx, interaction) {
        const sub = interaction.options.getSubcommand();
        const data = ctx.store.ensure(interaction.guildId);
        const settings = data.settings.economy;
        const shop = data.data.economy.shop || [];

        if (sub === 'list') {
          const embed = baseEmbed('cyan').setTitle('🛒 Server shop');
          if (!shop.length) embed.setDescription('The shop is empty. Staff can add items with `/shop add`.');
          else embed.setDescription(shop.map((item) => `**${item.name}** · ${money(settings, item.price)}\n> ${item.description || 'No description'}${item.stock !== null && item.stock !== undefined ? ` · stock: ${item.stock}` : ''}\n\`${item.id}\``).join('\n\n'));
          return interaction.reply({ embeds: [embed] });
        }

        if (!hasPermission(ctx, interaction, 'admin')) return replyError(interaction, 'You need **Manage Server** to manage the shop.');
        if (sub === 'add') {
          const item = {
            id: newId('item'),
            name: interaction.options.getString('name', true),
            price: interaction.options.getInteger('price', true),
            description: interaction.options.getString('description') || '',
            roleId: interaction.options.getRole('role')?.id || null,
            stock: interaction.options.getInteger('stock'),
            createdAt: Date.now(),
          };
          await ctx.store.mutate(interaction.guildId, (d) => {
            d.data.economy.shop.push(item);
          });
          return replySuccess(interaction, `Added **${item.name}** for ${money(settings, item.price)} (\`${item.id}\`).`);
        }
        const itemId = interaction.options.getString('item', true);
        await ctx.store.mutate(interaction.guildId, (d) => {
          d.data.economy.shop = d.data.economy.shop.filter((i) => i.id !== itemId && i.name.toLowerCase() !== itemId.toLowerCase());
        });
        return replySuccess(interaction, 'Item removed from the shop.');
      },
    }),
    defineCommand({
      name: 'buy',
      description: 'Buy an item from the shop',
      category: 'Engagement',
      feature: 'economy',
      cooldown: 3,
      options: (b) => b.addStringOption((o) => o.setName('item').setDescription('Item name or ID').setRequired(true).setAutocomplete(true)),
      async autocomplete(ctx, interaction) {
        const query = interaction.options.getFocused().toLowerCase();
        const shop = ctx.store.ensure(interaction.guildId).data.economy.shop || [];
        return shop
          .filter((i) => i.name.toLowerCase().includes(query) || i.id.includes(query))
          .slice(0, 25)
          .map((i) => ({ name: `${i.name} — ${i.price}`, value: i.id }));
      },
      async run(ctx, interaction) {
        const query = interaction.options.getString('item', true);
        const settings = settingsOf(ctx, interaction.guildId);
        const result = await ctx.store.mutate(interaction.guildId, (data) => {
          const shop = data.data.economy.shop || [];
          const item = shop.find((i) => i.id === query) || shop.find((i) => i.name.toLowerCase() === query.toLowerCase());
          if (!item) return { missing: true };
          if (item.stock !== null && item.stock !== undefined && item.stock <= 0) return { outOfStock: true };
          const user = ensureUser(data, interaction.user.id);
          if (user.balance < item.price) return { broke: true };
          user.balance -= item.price;
          user.inventory[item.id] = (user.inventory[item.id] || 0) + 1;
          if (item.stock !== null && item.stock !== undefined) item.stock -= 1;
          return { item, balance: user.balance };
        });
        if (result.missing) return replyError(interaction, 'That item is not in the shop.');
        if (result.outOfStock) return replyError(interaction, 'That item is out of stock.');
        if (result.broke) return replyError(interaction, 'You cannot afford that item.');
        if (result.item.roleId) {
          const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
          await member?.roles.add(result.item.roleId, 'Shop purchase').catch(() => {});
        }
        emitBalance(ctx, interaction.guildId, interaction.user.id, result.balance);
        return replySuccess(interaction, `Bought **${result.item.name}** for ${money(settings, result.item.price)}. Balance: ${money(settings, result.balance)}`);
      },
    }),
    defineCommand({
      name: 'inventory',
      description: 'Show a member’s inventory',
      category: 'Engagement',
      feature: 'economy',
      options: (b) => b.addUserOption((o) => o.setName('user').setDescription('Defaults to you')),
      async run(ctx, interaction) {
        const user = interaction.options.getUser('user') || interaction.user;
        const data = ctx.store.ensure(interaction.guildId);
        const record = ensureUser(data, user.id);
        const shop = data.data.economy.shop || [];
        const lines = Object.entries(record.inventory)
          .filter(([, qty]) => qty > 0)
          .map(([id, qty]) => {
            const item = shop.find((i) => i.id === id);
            return `• **${item?.name || id}** × ${qty}`;
          });
        return interaction.reply({
          embeds: [baseEmbed('cyan').setTitle(`${user.tag}’s inventory`).setDescription(lines.join('\n') || 'Empty — visit `/shop`.')],
          flags: MessageFlags.Ephemeral,
        });
      },
    }),
    defineCommand({
      name: 'eco',
      description: 'Add or remove currency (staff only)',
      category: 'Engagement',
      feature: 'economy',
      permission: 'admin',
      options: (b) => b
        .addSubcommand((s) => s.setName('add').setDescription('Give currency').addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true)).addIntegerOption((o) => o.setName('amount').setDescription('Amount').setRequired(true).setMinValue(1)))
        .addSubcommand((s) => s.setName('remove').setDescription('Take currency').addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true)).addIntegerOption((o) => o.setName('amount').setDescription('Amount').setRequired(true).setMinValue(1))),
      async run(ctx, interaction) {
        const sub = interaction.options.getSubcommand();
        const user = interaction.options.getUser('user', true);
        const amount = interaction.options.getInteger('amount', true);
        const balance = await changeBalance(ctx, interaction.guildId, user.id, sub === 'add' ? amount : -amount);
        const settings = settingsOf(ctx, interaction.guildId);
        return replySuccess(interaction, `${user.tag} now has ${money(settings, balance)}.`);
      },
    }),
  ],
};
