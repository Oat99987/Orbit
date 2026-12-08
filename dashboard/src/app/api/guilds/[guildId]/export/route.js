import { NextResponse } from 'next/server';
import { requireApiGuild, serverError } from '@/lib/api.js';
import { getStore } from '@/lib/store.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_request, context) {
  const { guildId } = await context.params;
  const auth = await requireApiGuild(guildId);
  if (auth.response) return auth.response;

  try {
    const store = await getStore();
    const payload = store.exportGuild(guildId);
    const stamp = new Date().toISOString().slice(0, 10);
    return new NextResponse(JSON.stringify(payload, null, 2), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="orbit-${guildId}-${stamp}.json"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    console.error('[orbit] export failed', error);
    return serverError('Could not export this server.');
  }
}
