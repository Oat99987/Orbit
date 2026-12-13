import { NextResponse } from 'next/server';
import { CLAN_PERKS, ensureClanShape } from '@orbit/shared';
import { requireApiGuild, badRequest, serverError } from '@/lib/api.js';
import { getStore } from '@/lib/store.js';
import { publicClan } from '@/lib/clan.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_RANKS = 50;
const MAX_MEDALS = 50;
const AUTO_TYPES = new Set(['xp', 'points', 'messages', 'voiceMinutes']);
const PERK_KEYS = new Set(CLAN_PERKS.map((perk) => perk.key));

const isId = (value) => /^\d{5,25}$/.test(String(value || ''));

function text(value, max, fallback = '') {
  if (value === undefined || value === null) return fallback;
  return String(value).slice(0, max);
}

function number(value, fallback = 0, min = 0, max = 1_000_000) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(parsed)));
}

function hex(value, fallback = '#22D3EE') {
  return /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(String(value || '')) ? String(value) : fallback;
}

function slug(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24);
}

function sanitiseRanks(raw) {
  if (!Array.isArray(raw)) throw new Error('Ranks must be an array.');
  const seen = new Set();
  const ranks = [];
  for (const entry of raw.slice(0, MAX_RANKS)) {
    if (!entry || typeof entry !== 'object') continue;
    const name = text(entry.name, 40).trim();
    if (!name) continue;
    let id = text(entry.id, 60).trim();
    if (!id || seen.has(id)) {
      const base = `rank_${slug(name) || 'rank'}`;
      id = base;
      let counter = 2;
      while (seen.has(id)) {
        id = `${base}_${counter}`;
        counter += 1;
      }
    }
    seen.add(id);
    ranks.push({
      id,
      name,
      order: number(entry.order, ranks.length, 0, 1000),
      roleId: isId(entry.roleId) ? String(entry.roleId) : null,
      minXp: number(entry.minXp, 0, 0, 10_000_000),
      minPoints: number(entry.minPoints, 0, 0, 10_000_000),
      color: hex(entry.color),
      description: text(entry.description, 200),
    });
  }
  if (!ranks.length) throw new Error('Keep at least one rank.');
  return ranks.sort((a, b) => a.order - b.order || a.minXp - b.minXp);
}

function sanitiseMedals(raw) {
  if (!Array.isArray(raw)) throw new Error('Medals must be an array.');
  const seen = new Set();
  const medals = [];
  for (const entry of raw.slice(0, MAX_MEDALS)) {
    if (!entry || typeof entry !== 'object') continue;
    const name = text(entry.name, 40).trim();
    if (!name) continue;
    let id = text(entry.id, 60).trim();
    if (!id || seen.has(id)) {
      const base = `medal_${slug(name) || 'medal'}`;
      id = base;
      let counter = 2;
      while (seen.has(id)) {
        id = `${base}_${counter}`;
        counter += 1;
      }
    }
    seen.add(id);
    let autoRule = null;
    if (entry.autoRule && AUTO_TYPES.has(entry.autoRule.type)) {
      autoRule = {
        type: entry.autoRule.type,
        threshold: number(entry.autoRule.threshold, 0, 0, 100_000_000),
      };
    }
    medals.push({
      id,
      name,
      icon: text(entry.icon, 8) || '🎖️',
      description: text(entry.description, 200),
      roleId: isId(entry.roleId) ? String(entry.roleId) : null,
      autoRule,
    });
  }
  return medals;
}

export async function GET(request, context) {
  const { guildId } = await context.params;
  const auth = await requireApiGuild(guildId);
  if (auth.response) return auth.response;

  const store = await getStore();
  const record = store.ensure(guildId);
  return NextResponse.json(
    { ok: true, clan: publicClan(record.data.clan || {}, { rosterLimit: 75 }) },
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

  let ranks;
  let medals;
  try {
    ranks = sanitiseRanks(body.ranks);
    medals = sanitiseMedals(body.medals);
  } catch (error) {
    return badRequest(error.message);
  }

  try {
    const store = await getStore();
    const clan = await store.mutate(guildId, (record) => {
      const live = ensureClanShape(record.data.clan || {});
      live.name = text(body.name, 80).trim() || null;
      live.motto = text(body.motto, 200).trim();
      live.ranks = ranks;
      live.medals = medals;
      // Keep member rank references valid after a rename/delete.
      const valid = new Set(ranks.map((rank) => rank.id));
      const fallback = ranks[0].id;
      for (const member of Object.values(live.members || {})) {
        if (!valid.has(member.rankId)) member.rankId = fallback;
      }
      return live;
    }, { immediate: true });

    store.recordAudit(guildId, 'clan-config', {
      by: auth.viewer.user.id,
      ranks: ranks.length,
      medals: medals.length,
    });
    return NextResponse.json({ ok: true, clan: publicClan(clan, { rosterLimit: 75 }) });
  } catch (error) {
    console.error('[orbit] clan config save failed', error);
    return serverError('Could not save the clan configuration.');
  }
}

const MEMBER_ACTIONS = new Set(['promote', 'demote', 'set_rank', 'award_medal', 'points', 'note', 'kick']);
const CLAN_ACTIONS = new Set(['start_war', 'end_war', 'rotate_quests', 'buy_perk', 'snapshot']);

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

  const action = String(body.action || '');
  if (!MEMBER_ACTIONS.has(action) && !CLAN_ACTIONS.has(action)) {
    return badRequest('That clan action is not allowed.');
  }

  const store = await getStore();
  const record = store.ensure(guildId);
  if (record.features.clan === false) return badRequest('Enable the Clan feature before managing it.');

  const payload = {
    action,
    by: auth.viewer.user.id,
    reason: text(body.reason, 200),
  };

  if (MEMBER_ACTIONS.has(action)) {
    const userId = String(body.userId || '');
    if (!isId(userId)) return badRequest('Choose a valid member.');
    payload.userId = userId;
  }

  if (action === 'promote' || action === 'set_rank' || action === 'demote') {
    const clan = record.data.clan || {};
    if (action === 'promote' || action === 'set_rank') {
      const rankId = String(body.rankId || '');
      if (!(clan.ranks || []).some((rank) => rank.id === rankId)) return badRequest('Choose a valid rank.');
      payload.rankId = rankId;
    }
  } else if (action === 'award_medal') {
    const medalId = String(body.medalId || '');
    if (!(record.data.clan?.medals || []).some((medal) => medal.id === medalId)) return badRequest('Choose a valid medal.');
    payload.medalId = medalId;
  } else if (action === 'points') {
    const amount = Math.trunc(Number(body.amount));
    if (!Number.isFinite(amount) || amount === 0 || Math.abs(amount) > 1_000_000) {
      return badRequest('Enter a point amount between -1,000,000 and 1,000,000.');
    }
    payload.amount = amount;
  } else if (action === 'note') {
    payload.note = text(body.note, 500);
  } else if (action === 'start_war') {
    payload.name = text(body.name, 80).trim() || 'Clan war';
    payload.target = number(body.target, 3000, 100, 1_000_000);
    payload.hours = number(body.hours, 72, 1, 720);
    payload.pointsPerUnit = number(body.pointsPerUnit, 1, 0, 100);
    payload.treasuryReward = number(body.treasuryReward, 150, 0, 1_000_000);
    if (record.data.clan?.war) return badRequest('A war is already running. End it before starting another.');
  } else if (action === 'buy_perk') {
    const perk = String(body.perk || '');
    if (!PERK_KEYS.has(perk)) return badRequest('Choose a valid clan perk.');
    payload.perk = perk;
  }

  try {
    const job = await store.addJob(guildId, {
      type: 'clan_action',
      payload,
      runAt: Date.now(),
    });
    store.recordAudit(guildId, 'clan-action', { action, jobId: job.id, by: auth.viewer.user.id });
    return NextResponse.json({ ok: true, job });
  } catch (error) {
    console.error('[orbit] clan action queue failed', error);
    return serverError('Could not queue that clan action.');
  }
}
