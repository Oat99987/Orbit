import { NextResponse } from 'next/server';
import { requireApiGuild, badRequest, serverError } from '@/lib/api.js';
import { getStore } from '@/lib/store.js';
import { sanitizeStudioPayload } from '@/lib/embed-studio.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_TEMPLATES = 100;

function cleanName(raw) {
  const name = String(raw ?? '').trim().replace(/\s+/g, ' ').slice(0, 60);
  return name || null;
}

function publicTemplate(template) {
  return {
    id: template.id,
    name: template.name,
    payload: template.payload || {},
    createdBy: template.createdBy || null,
    updatedAt: template.updatedAt || template.createdAt || null,
  };
}

export async function GET(request, context) {
  const { guildId } = await context.params;
  const auth = await requireApiGuild(guildId);
  if (auth.response) return auth.response;

  const store = await getStore();
  const record = store.ensure(guildId);
  const templates = (record.data.embedStudioTemplates || []).map(publicTemplate);
  return NextResponse.json({ ok: true, templates }, { headers: { 'cache-control': 'no-store' } });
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

  const name = cleanName(body.name);
  if (!name) return badRequest('Give the template a name.');

  const payload = sanitizeStudioPayload(body.payload || {});
  if (!payload.content && !payload.embeds.length) {
    return badRequest('Add message content or at least one embed before saving.');
  }

  try {
    const store = await getStore();
    const saved = await store.mutate(guildId, (record) => {
      const templates = Array.isArray(record.data.embedStudioTemplates) ? record.data.embedStudioTemplates : [];
      const existing = templates.find((template) => template.id === body.id)
        || templates.find((template) => String(template.name).toLowerCase() === name.toLowerCase());
      const entry = {
        id: existing?.id || `studio_${crypto.randomUUID().slice(0, 8)}`,
        name,
        payload,
        createdBy: existing?.createdBy || auth.viewer.user.id,
        createdAt: existing?.createdAt || Date.now(),
        updatedAt: Date.now(),
      };
      record.data.embedStudioTemplates = [
        ...templates.filter((template) => template.id !== entry.id),
        entry,
      ].slice(-MAX_TEMPLATES);
      return entry;
    }, { immediate: true });

    store.recordAudit(guildId, 'embed-studio-template', { id: saved.id, name: saved.name, by: auth.viewer.user.id });
    return NextResponse.json({ ok: true, template: publicTemplate(saved) });
  } catch (error) {
    console.error('[orbit] embed studio template save failed', error);
    return serverError('Could not save that template.');
  }
}

export async function DELETE(request, context) {
  const { guildId } = await context.params;
  const auth = await requireApiGuild(guildId);
  if (auth.response) return auth.response;

  const url = new URL(request.url);
  let id = url.searchParams.get('id');
  if (!id) {
    try {
      const body = await request.json();
      id = body?.id;
    } catch {
      /* no body */
    }
  }
  id = String(id || '');
  if (!id) return badRequest('Which template should be removed?');

  try {
    const store = await getStore();
    const removed = await store.mutate(guildId, (record) => {
      const templates = Array.isArray(record.data.embedStudioTemplates) ? record.data.embedStudioTemplates : [];
      const target = templates.find((template) => template.id === id || String(template.name) === id);
      record.data.embedStudioTemplates = templates.filter((template) => template !== target);
      return target || null;
    }, { immediate: true });

    if (!removed) return badRequest('That template does not exist.');
    store.recordAudit(guildId, 'embed-studio-template-delete', { id: removed.id, name: removed.name, by: auth.viewer.user.id });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('[orbit] embed studio template delete failed', error);
    return serverError('Could not delete that template.');
  }
}
