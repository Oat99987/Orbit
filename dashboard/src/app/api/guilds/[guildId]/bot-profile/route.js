import { NextResponse } from 'next/server';
import { requireApiGuild, badRequest, serverError } from '@/lib/api.js';
import { getStore } from '@/lib/store.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const IMAGE_PATTERN = /^data:image\/(png|jpe?g|webp);base64,([a-z0-9+/=\s]+)$/i;

function image(value, label) {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  const match = IMAGE_PATTERN.exec(String(value));
  if (!match) throw new Error(`${label} must be a PNG, JPEG or WebP image.`);
  const bytes = Buffer.from(match[2], 'base64');
  if (!bytes.length) throw new Error(`${label} is empty.`);
  if (bytes.length > MAX_IMAGE_BYTES) throw new Error(`${label} must be smaller than 2 MB.`);
  return String(value);
}

function text(value, max) {
  if (value === undefined) return undefined;
  return String(value || '').slice(0, max);
}

export async function GET(request, context) {
  const { guildId } = await context.params;
  const auth = await requireApiGuild(guildId);
  if (auth.response) return auth.response;

  const store = await getStore();
  const record = store.ensure(guildId);
  return NextResponse.json(
    { ok: true, profile: record.data.botProfile || {} },
    { headers: { 'cache-control': 'no-store' } },
  );
}

export async function PATCH(request, context) {
  const { guildId } = await context.params;
  const auth = await requireApiGuild(guildId);
  if (auth.response) return auth.response;

  let body;
  try {
    body = await request.json();
  } catch {
    return badRequest('Expected a JSON body');
  }

  const store = await getStore();
  const record = store.ensure(guildId);
  if (record.features.botProfile === false) return badRequest('Enable the Bot Profile feature first.');
  const settings = record.settings.botProfile || {};

  let avatar;
  let banner;
  try {
    if (body.avatar !== undefined && settings.allowAvatar === false) {
      return badRequest('Per-server bot avatars are disabled.');
    }
    if (body.banner !== undefined && settings.allowBanner === false) {
      return badRequest('Per-server bot banners are disabled.');
    }
    avatar = image(body.avatar, 'Avatar');
    banner = image(body.banner, 'Banner');
  } catch (error) {
    return badRequest(error.message);
  }

  const nickname = settings.allowNickname === false ? undefined : text(body.nickname, 32);
  const bio = settings.allowBio === false ? undefined : text(body.bio, 190);

  try {
    const profile = await store.mutate(guildId, (data) => {
      const live = data.data.botProfile || {};
      if (avatar !== undefined) live.avatar = avatar;
      if (banner !== undefined) live.banner = banner;
      if (nickname !== undefined) live.nickname = nickname.trim();
      if (bio !== undefined) live.bio = bio.trim();
      live.updatedAt = Date.now();
      live.updatedBy = auth.viewer.user.id;
      live.lastError = null;
      data.data.botProfile = live;
      return live;
    }, { immediate: true });

    const job = await store.addJob(guildId, {
      type: 'bot_profile',
      payload: { action: 'apply', by: auth.viewer.user.id },
      runAt: Date.now(),
    });
    store.recordAudit(guildId, 'bot-profile', {
      by: auth.viewer.user.id,
      avatar: Boolean(profile.avatar),
      banner: Boolean(profile.banner),
      jobId: job.id,
    });
    return NextResponse.json({ ok: true, profile, job });
  } catch (error) {
    console.error('[orbit] bot profile save failed', error);
    return serverError('Could not save the bot profile.');
  }
}

export async function DELETE(request, context) {
  const { guildId } = await context.params;
  const auth = await requireApiGuild(guildId);
  if (auth.response) return auth.response;

  try {
    const store = await getStore();
    const profile = await store.mutate(guildId, (data) => {
      const live = data.data.botProfile || {};
      live.avatar = null;
      live.banner = null;
      live.nickname = '';
      live.bio = '';
      live.updatedAt = Date.now();
      live.updatedBy = auth.viewer.user.id;
      live.lastError = null;
      data.data.botProfile = live;
      return live;
    }, { immediate: true });

    const job = await store.addJob(guildId, {
      type: 'bot_profile',
      payload: { action: 'reset', by: auth.viewer.user.id },
      runAt: Date.now(),
    });
    store.recordAudit(guildId, 'bot-profile-reset', { by: auth.viewer.user.id, jobId: job.id });
    return NextResponse.json({ ok: true, profile, job });
  } catch (error) {
    console.error('[orbit] bot profile reset failed', error);
    return serverError('Could not reset the bot profile.');
  }
}
