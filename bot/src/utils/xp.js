import { ensureUser, levelFromXp } from '@orbit/shared';

/**
 * Add XP to a user, update their level and return the result.
 * Emits `orbit:levelUp` so achievements (and anything else) can react.
 */
export async function grantXp(ctx, guildId, userId, amount) {
  if (!amount) return { xp: 0, level: 0, leveledUp: false, previousLevel: 0 };
  const result = await ctx.store.mutate(guildId, (data) => {
    const user = ensureUser(data, userId);
    const previousLevel = user.level;
    user.xp = Math.max(0, user.xp + amount);
    const level = levelFromXp(user.xp);
    user.level = Math.max(level, 0);
    return { xp: user.xp, level: user.level, previousLevel, leveledUp: user.level > previousLevel };
  });
  if (result.leveledUp) {
    ctx.client.emit('orbit:levelUp', { guildId, userId, level: result.level, previousLevel: result.previousLevel });
  }
  return result;
}

/** Increment the user's lifetime message counter (used by achievements). */
export async function countMessage(ctx, guildId, userId, channelId) {
  const result = await ctx.store.mutate(guildId, (data) => {
    const user = ensureUser(data, userId);
    user.messages += 1;
    return { messages: user.messages };
  });
  ctx.client.emit('orbit:message', { guildId, userId, channelId, messages: result.messages });
  return result.messages;
}

/** XP reward formula for levels, exported for docs/UI. */
export { xpForLevel, xpToNext, levelProgress } from '@orbit/shared';
