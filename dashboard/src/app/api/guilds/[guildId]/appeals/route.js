import { NextResponse } from 'next/server';
import { appealActionLabel, appealStatusLabel, isOpenAppeal } from '@orbit/shared';
import { requireApiGuild, badRequest, serverError } from '@/lib/api.js';
import { getStore } from '@/lib/store.js';
import { resolvePublicBase } from '@/lib/public-url.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_RESPONSE = 1000;

function appealsOf(data) {
  if (!data.appeals || typeof data.appeals !== 'object') data.appeals = { items: {}, counter: 0 };
  if (!data.appeals.items || typeof data.appeals.items !== 'object') data.appeals.items = {};
  if (!Number.isFinite(data.appeals.counter)) data.appeals.counter = Object.keys(data.appeals.items).length;
  return data.appeals;
}

function adminAppeal(appeal) {
  return {
    id: appeal.id,
    number: appeal.number || null,
    userId: appeal.userId,
    caseId: appeal.caseId,
    caseNumber: appeal.caseNumber || null,
    action: appeal.action,
    actionLabel: appealActionLabel(appeal.action),
    caseReason: appeal.caseReason || '',
    text: appeal.text || '',
    status: appeal.status || 'pending',
    statusLabel: appealStatusLabel(appeal.status),
    response: appeal.response || '',
    createdAt: appeal.createdAt || null,
    decidedAt: appeal.decidedAt || null,
    decidedBy: appeal.decidedBy || null,
    unbanned: Boolean(appeal.unbanned),
  };
}

export async function GET(request, context) {
  const { guildId } = await context.params;
  const auth = await requireApiGuild(guildId);
  if (auth.response) return auth.response;

  try {
    const store = await getStore();
    const record = store.ensure(guildId);
    const settings = record.settings.appeals || {};
    const items = Object.values(appealsOf(record.data).items)
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    const counts = items.reduce((acc, appeal) => {
      acc[appeal.status] = (acc[appeal.status] || 0) + 1;
      return acc;
    }, { pending: 0, approved: 0, denied: 0, expired: 0 });
    const base = resolvePublicBase(request);
    return NextResponse.json({
      ok: true,
      appeals: items.slice(0, 200).map(adminAppeal),
      counts,
      settings: {
        reviewChannelId: settings.reviewChannelId || null,
        reviewRoleId: settings.reviewRoleId || null,
        autoUnbanOnApprove: settings.autoUnbanOnApprove !== false,
        dmDecisions: settings.dmDecisions !== false,
        autoCloseDays: Number(settings.autoCloseDays) || 0,
      },
      publicUrl: `${base}/appeal/${guildId}`,
      featureEnabled: record.features.appeals !== false,
    }, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    console.error('[orbit] appeals list failed', error);
    return serverError('Could not load appeals right now.');
  }
}

export async function PATCH(request, context) {
  const { guildId } = await context.params;
  const auth = await requireApiGuild(guildId);
  if (auth.response) return auth.response;

  let body;
  try {
    body = await request.json();
  } catch {
    return badRequest('Expected a JSON body.');
  }

  const appealId = String(body.appealId || '');
  const decision = String(body.decision || '');
  if (!appealId) return badRequest('Choose an appeal.');
  if (!['approved', 'denied'].includes(decision)) return badRequest('Decide whether to approve or deny the appeal.');
  const response = String(body.response || '').slice(0, MAX_RESPONSE);

  try {
    const store = await getStore();
    const record = store.ensure(guildId);
    if (record.features.appeals === false) return badRequest('Enable the Appeals feature before reviewing appeals.');
    const appeal = appealsOf(record.data).items[appealId];
    if (!appeal) return badRequest('That appeal no longer exists.');
    if (!isOpenAppeal(appeal)) return badRequest(`That appeal is already ${appealStatusLabel(appeal.status).toLowerCase()}.`);

    const job = await store.addJob(guildId, {
      type: 'appeal_decision',
      payload: {
        appealId,
        decision,
        response,
        by: auth.viewer.user.id,
      },
      runAt: Date.now(),
    });
    store.recordAudit(guildId, 'appeal-decision', {
      appealId,
      decision,
      jobId: job.id,
      by: auth.viewer.user.id,
    });
    return NextResponse.json({ ok: true, job });
  } catch (error) {
    console.error('[orbit] appeal decision failed', error);
    return serverError('Could not queue that decision.');
  }
}
