import { NextResponse } from 'next/server';
import { requireApiGuild, badRequest, serverError } from '@/lib/api.js';
import { getStore } from '@/lib/store.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function DELETE(request, context) {
  const { guildId } = await context.params;
  const auth = await requireApiGuild(guildId);
  if (auth.response) return auth.response;

  const confirm = new URL(request.url).searchParams.get('confirm');
  if (confirm !== 'DELETE') {
    return badRequest('Type DELETE to confirm removing all stored data.');
  }

  try {
    const store = await getStore();
    store.recordAudit(guildId, 'dashboard-delete', { by: auth.viewer.user.id });
    await store.deleteGuild(guildId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('[orbit] guild delete failed', error);
    return serverError('Could not delete this server’s data.');
  }
}
