import { NextResponse } from 'next/server';
import {
  APPEALABLE_ACTIONS, appealActionLabel, isAppealableAction, publicAppeal,
} from '@orbit/shared';
import { requireApiUser, badRequest, serverError } from '@/lib/api.js';
import { getStore } from '@/lib/store.js';
import { fetchGuildSummary } from '@/lib/discord.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_APPEAL_TEXT = 1500;
const MIN_APPEAL_TEXT = 10;
const MAX_STORED_APPEALS = 500;

function appealsOf(data) {
  if (!data.appeals || typeof data.appeals !== 'object') data.appeals = { items: {}, counter: 0 };
  if (!data.appeals.items || typeof data.appeals.items !== 'object') data.appeals.items = {};
  if (!Number.isFinite(data.appeals.counter)) data.appeals.counter = Object.keys(data.appeals.items).length;
  return data.appeals;
}

function latestForCase(appeals, caseId) {
  return Object.values(appeals.items)
    .filter((appeal) => appeal.caseId === caseId)
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0] || null;
}

function publicSettings(settings = {}) {
  return {
    allowWarnAppeals: settings.allowWarnAppeals !== false,
    allowTimeoutAppeals: settings.allowTimeoutAppeals !== false,
    allowKickAppeals: settings.allowKickAppeals !== false,
    allowBanAppeals: settings.allowBanAppeals !== false,
    cooldownHours: Math.max(0, Number(settings.cooldownHours) || 0),
    maxOpenAppeals: Math.max(1, Number(settings.maxOpenAppeals) || 2),
  };
}

export async function GET(request, context) {
  const auth = await requireApiUser();
  if (auth.response) return auth.response;
  const { guildId } = await context.params;
  if (!/^\d{5,25}$/.test(String(guildId))) return badRequest('That is not a valid server.');

  try {
    const store = await getStore();
    if (!store.exists(guildId)) {
      return NextResponse.json({ error: 'This server does not use Orbit.' }, { status: 404 });
    }
    const record = store.ensure(guildId);
    if (record.features.appeals === false) {
      return NextResponse.json({ error: 'Appeals are disabled on this server.' }, { status: 403 });
    }

    const [summary] = await Promise.all([fetchGuildSummary(guildId)]);
    const appeals = appealsOf(record.data);
    const items = Object.values(appeals.items)
      .filter((appeal) => appeal.userId === auth.viewer.user.id)
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    const open = items.filter((appeal) => appeal.status === 'pending');
    const settings = record.settings.appeals || {};
    const lastCreated = items.reduce((max, appeal) => Math.max(max, appeal.createdAt || 0), 0);
    const cooldownMs = Math.max(0, Number(settings.cooldownHours) || 0) * 3600000;

    const cases = Object.values(record.data.cases || {})
      .filter((entry) => entry.userId === auth.viewer.user.id)
      .filter((entry) => APPEALABLE_ACTIONS.includes(entry.action))
      .filter((entry) => isAppealableAction(entry.action, settings))
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
      .slice(0, 25)
      .map((entry) => {
        const appeal = latestForCase(appeals, entry.id);
        return {
          id: entry.id,
          number: entry.number,
          action: entry.action,
          actionLabel: appealActionLabel(entry.action),
          reason: String(entry.reason || '').slice(0, 1000),
          createdAt: entry.createdAt,
          expiresAt: entry.expiresAt || null,
          appeal: appeal ? publicAppeal(appeal) : null,
        };
      });

    return NextResponse.json({
      ok: true,
      guild: {
        id: guildId,
        name: summary?.name || record.name || 'this server',
        icon: summary?.icon || null,
      },
      viewer: { id: auth.viewer.user.id, username: auth.viewer.user.username },
      settings: publicSettings(settings),
      openAppeals: open.length,
      maxOpenAppeals: Math.max(1, Number(settings.maxOpenAppeals) || 2),
      nextAllowedAt: cooldownMs ? lastCreated + cooldownMs : 0,
      cases,
      appeals: items.slice(0, 25).map(publicAppeal),
    }, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    console.error('[orbit] appeal page load failed', error);
    return serverError('Could not load your appeals right now.');
  }
}

export async function POST(request, context) {
  const auth = await requireApiUser();
  if (auth.response) return auth.response;
  const { guildId } = await context.params;
  if (!/^\d{5,25}$/.test(String(guildId))) return badRequest('That is not a valid server.');

  let body;
  try {
    body = await request.json();
  } catch {
    return badRequest('Expected a JSON body.');
  }

  const caseId = String(body.caseId || '');
  const text = String(body.text || '').trim();
  if (!/^case-\d+$/.test(caseId)) return badRequest('Choose a moderation case to appeal.');
  if (text.length < MIN_APPEAL_TEXT) return badRequest(`Please write at least ${MIN_APPEAL_TEXT} characters explaining your side.`);
  if (text.length > MAX_APPEAL_TEXT) return badRequest(`Keep your appeal under ${MAX_APPEAL_TEXT} characters.`);

  try {
    const store = await getStore();
    if (!store.exists(guildId)) return badRequest('This server does not use Orbit.');
    const record = store.ensure(guildId);
    if (record.features.appeals === false) return badRequest('Appeals are disabled on this server.');
    const settings = record.settings.appeals || {};
    const targetCase = record.data.cases?.[caseId];
    if (!targetCase || targetCase.userId !== auth.viewer.user.id) {
      return badRequest('That case does not belong to you.');
    }
    if (!APPEALABLE_ACTIONS.includes(targetCase.action) || !isAppealableAction(targetCase.action, settings)) {
      return badRequest('That action cannot be appealed.');
    }

    const appeals = appealsOf(record.data);
    const mine = Object.values(appeals.items).filter((appeal) => appeal.userId === auth.viewer.user.id);
    const open = mine.filter((appeal) => appeal.status === 'pending');
    if (open.some((appeal) => appeal.caseId === caseId)) {
      return badRequest('You already have an open appeal for that case.');
    }
    const maxOpen = Math.max(1, Number(settings.maxOpenAppeals) || 2);
    if (open.length >= maxOpen) {
      return badRequest(`You already have ${maxOpen} open appeal(s). Wait for staff to review those first.`);
    }
    const lastCreated = mine.reduce((max, appeal) => Math.max(max, appeal.createdAt || 0), 0);
    const cooldownMs = Math.max(0, Number(settings.cooldownHours) || 0) * 3600000;
    if (cooldownMs && Date.now() - lastCreated < cooldownMs) {
      const waitMs = lastCreated + cooldownMs - Date.now();
      const hours = Math.max(1, Math.ceil(waitMs / 3600000));
      return badRequest(`Please wait about ${hours} more hour(s) before submitting another appeal.`);
    }

    const created = await store.mutate(guildId, (data) => {
      const live = appealsOf(data.data);
      live.counter += 1;
      const number = live.counter;
      const appeal = {
        id: `appeal-${number}`,
        number,
        userId: auth.viewer.user.id,
        caseId,
        caseNumber: targetCase.number || null,
        action: targetCase.action,
        caseReason: String(targetCase.reason || '').slice(0, 1000),
        text,
        status: 'pending',
        decision: '',
        response: '',
        createdAt: Date.now(),
        updatedAt: Date.now(),
        decidedAt: null,
        decidedBy: null,
        unbanned: false,
      };
      live.items[appeal.id] = appeal;

      // Cap history without ever trimming a pending appeal.
      const all = Object.values(live.items);
      if (all.length > MAX_STORED_APPEALS) {
        const removable = all
          .filter((entry) => entry.status !== 'pending')
          .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
        for (const entry of removable.slice(0, all.length - MAX_STORED_APPEALS)) {
          delete live.items[entry.id];
        }
      }
      return appeal;
    }, { immediate: true });

    const job = await store.addJob(guildId, {
      type: 'appeal_review',
      payload: { appealId: created.id },
      runAt: Date.now(),
    });
    store.recordAudit(guildId, 'appeal-submitted', {
      appealId: created.id,
      caseId,
      userId: auth.viewer.user.id,
      jobId: job.id,
    });

    return NextResponse.json({
      ok: true,
      appeal: publicAppeal(created),
      url: `/appeal/${guildId}?case=${encodeURIComponent(caseId)}`,
    });
  } catch (error) {
    console.error('[orbit] appeal submission failed', error);
    return serverError('Could not submit your appeal. Please try again.');
  }
}
