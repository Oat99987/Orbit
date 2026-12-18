import { NextResponse } from 'next/server';
import { requireApiGuild, badRequest, serverError } from '@/lib/api.js';
import { getStore } from '@/lib/store.js';
import { sanitizeStudioPayload } from '@/lib/embed-studio.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ALLOWED_JOBS = new Set(['send_embed', 'send_embed_studio', 'backup_create', 'restore_backup']);
const JOB_FEATURE = {
  send_embed: 'embeds',
  send_embed_studio: 'embedStudio',
  backup_create: 'backups',
  restore_backup: 'backups',
};

function sanitizeEmbed(raw) {
  if (!raw || typeof raw !== 'object') return {};
  const embed = {};
  if (raw.title) embed.title = String(raw.title).slice(0, 256);
  if (raw.description) embed.description = String(raw.description).slice(0, 4000);
  if (raw.color && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(String(raw.color))) embed.color = String(raw.color);
  if (raw.footer) embed.footer = String(raw.footer).slice(0, 2048);
  if (raw.image && /^https?:\/\//i.test(String(raw.image))) embed.image = String(raw.image).slice(0, 2048);
  if (raw.thumbnail && /^https?:\/\//i.test(String(raw.thumbnail))) embed.thumbnail = String(raw.thumbnail).slice(0, 2048);
  if (Array.isArray(raw.fields)) {
    embed.fields = raw.fields.slice(0, 25).map((field) => ({
      name: String(field?.name || '\u200b').slice(0, 256),
      value: String(field?.value || '\u200b').slice(0, 1024),
      inline: Boolean(field?.inline),
    }));
  }
  return embed;
}

export async function POST(request, context) {
  const { guildId } = await context.params;
  const auth = await requireApiGuild(guildId);
  if (auth.response) return auth.response;

  let body;
  try {
    body = await request.json();
  } catch {
    return badRequest('Expected a JSON body');
  }

  const type = String(body.type || '');
  if (!ALLOWED_JOBS.has(type)) return badRequest('That job type is not allowed from the dashboard.');

  const store = await getStore();
  const record = store.ensure(guildId);

  const requiredFeature = JOB_FEATURE[type];
  if (requiredFeature && record.features[requiredFeature] === false) {
    return badRequest(`Enable the ${requiredFeature} feature for this server before queuing that action.`);
  }

  let payload = {};

  if (type === 'send_embed') {
    const channelId = String(body.payload?.channelId || '');
    if (!/^\d{5,25}$/.test(channelId)) return badRequest('Choose a valid channel.');
    const embed = sanitizeEmbed(body.payload?.embed);
    if (!embed.title && !embed.description && !embed.fields?.length) {
      return badRequest('Add a title, description or at least one field.');
    }
    const componentsV2 = typeof body.payload?.componentsV2 === 'boolean' ? body.payload.componentsV2 : undefined;
    payload = { channelId, embed, ...(componentsV2 === undefined ? {} : { componentsV2 }) };
  } else if (type === 'send_embed_studio') {
    const channelId = String(body.payload?.channelId || '');
    if (!/^\d{5,25}$/.test(channelId)) return badRequest('Choose a valid channel.');
    const messageIdRaw = String(body.payload?.messageId || '');
    const messageId = messageIdRaw ? messageIdRaw : undefined;
    if (messageId && !/^\d{5,25}$/.test(messageId)) return badRequest('That message ID is not valid.');
    const { content, embeds, componentsV2 } = sanitizeStudioPayload(body.payload);
    if (!content && !embeds.length) {
      return badRequest('Add message content or at least one embed.');
    }
    payload = {
      channelId,
      content,
      embeds,
      messageId,
      ...(componentsV2 === undefined ? {} : { componentsV2 }),
    };
  } else if (type === 'backup_create') {
    payload = { kind: 'manual', createdBy: auth.viewer.user.id };
  } else if (type === 'restore_backup') {
    const backupId = String(body.payload?.backupId || '');
    const exists = (record.data.backups || []).some((backup) => backup.id === backupId);
    if (!exists) return badRequest('That backup does not exist.');
    payload = { backupId };
  }

  try {
    const job = await store.addJob(guildId, {
      type,
      payload,
      runAt: Date.now(),
    });
    store.recordAudit(guildId, 'dashboard-job', { type, jobId: job.id, by: auth.viewer.user.id });
    return NextResponse.json({ ok: true, job });
  } catch (error) {
    console.error('[orbit] job queue failed', error);
    return serverError('Could not queue that action.');
  }
}
