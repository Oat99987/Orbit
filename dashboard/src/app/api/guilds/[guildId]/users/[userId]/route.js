import { NextResponse } from 'next/server';
import { requireApiGuild, badRequest, serverError } from '@/lib/api.js';
import { getStore } from '@/lib/store.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function DELETE(_request, context) {
  const { guildId, userId } = await context.params;
  const auth = await requireApiGuild(guildId);
  if (auth.response) return auth.response;

  if (!/^\d{5,25}$/.test(String(userId))) {
    return badRequest('That is not a valid user ID.');
  }

  try {
    const store = await getStore();
    const record = store.ensure(guildId);
    const existed = Boolean(record.data.users?.[userId]);
    await store.deleteUser(guildId, userId);
    store.recordAudit(guildId, 'dashboard-delete-user', { by: auth.viewer.user.id, userId, existed });
    return NextResponse.json({ ok: true, existed });
  } catch (error) {
    console.error('[orbit] user delete failed', error);
    return serverError('Could not delete that user’s data.');
  }
}
