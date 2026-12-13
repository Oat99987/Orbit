/**
 * Per-server bot profile.
 *
 * Discord lets an application edit its own guild member record, including a
 * guild-specific avatar, banner, nickname and bio. Server admins configure the
 * values from the dashboard; this module applies them with `editMe`.
 */

function dataUrlToBuffer(value) {
  const match = /^data:image\/[a-z0-9.+-]+;base64,(.+)$/i.exec(String(value || ''));
  if (!match) return null;
  try {
    return Buffer.from(match[1], 'base64');
  } catch {
    return null;
  }
}

function cleanNickname(value) {
  const text = String(value || '').trim();
  return text ? text.slice(0, 32) : null;
}

async function applyProfile(ctx, guild) {
  const record = ctx.store.ensure(guild.id);
  const settings = record.settings.botProfile || {};
  const profile = record.data.botProfile || {};
  const options = {};

  if (settings.allowNickname !== false) options.nick = cleanNickname(profile.nickname);
  if (settings.allowBio !== false) options.bio = String(profile.bio || '').trim().slice(0, 190) || null;
  if (settings.allowAvatar !== false) options.avatar = dataUrlToBuffer(profile.avatar);
  if (settings.allowBanner !== false) options.banner = dataUrlToBuffer(profile.banner);

  try {
    await guild.members.editMe({
      ...options,
      reason: 'Bot profile updated from the dashboard',
    });
    await ctx.store.mutate(guild.id, (data) => {
      const live = data.data.botProfile || {};
      live.appliedAt = Date.now();
      live.lastError = null;
    });
  } catch (err) {
    await ctx.store.mutate(guild.id, (data) => {
      const live = data.data.botProfile || {};
      live.lastError = String(err?.message || err).slice(0, 400);
    }).catch(() => {});
    throw err;
  }
}

export default {
  key: 'botProfile',
  events: {
    async guildCreate(ctx, guild) {
      const profile = ctx.store.ensure(guild.id).data.botProfile || {};
      if (!profile.avatar && !profile.banner && !profile.nickname && !profile.bio) return;
      await applyProfile(ctx, guild).catch((err) => {
        ctx.logger.warn(`Could not re-apply bot profile in ${guild.id}: ${err.message}`);
      });
    },
  },
  jobs: {
    async bot_profile(ctx, job, guild) {
      await applyProfile(ctx, guild);
    },
  },
};
