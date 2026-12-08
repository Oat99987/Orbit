import { NextResponse } from 'next/server';
import { requireApiGuild, badRequest, serverError } from '@/lib/api.js';
import { getStore } from '@/lib/store.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function idList(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(
    value
      .map((entry) => String(entry || '').trim())
      .filter((entry) => /^\d{5,25}$/.test(entry)),
  )].slice(0, 50);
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

  const adminRoleIds = idList(body.adminRoleIds);
  const adminUserIds = idList(body.adminUserIds);

  try {
    const store = await getStore();
    const result = await store.mutate(guildId, (data) => {
      data.permissions = {
        ...data.permissions,
        adminRoleIds,
        adminUserIds,
      };
      return data.permissions;
    });
    store.recordAudit(guildId, 'dashboard-permissions', {
      by: auth.viewer.user.id,
      adminRoleIds,
      adminUserIds,
    });
    return NextResponse.json({ ok: true, permissions: result });
  } catch (error) {
    console.error('[orbit] permission save failed', error);
    return serverError('Could not save dashboard access.');
  }
}
