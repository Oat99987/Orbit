import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CLAN_PERKS,
  activePerk,
  advanceQuests,
  clanPrestige,
  ensureClanShape,
  generateQuests,
  isoWeekKey,
  perkCost,
  perkMultiplier,
  publicClan,
  rankForMember,
  nextRankFor,
  recordWeek,
  rotateQuests,
  snapshotDay,
  streakMultiplier,
  touchStreak,
  warSummary,
} from '../src/index.js';

const ranks = [
  { id: 'r1', name: 'Recruit', order: 0, minXp: 0, minPoints: 0 },
  { id: 'r2', name: 'Member', order: 1, minXp: 500, minPoints: 100 },
  { id: 'r3', name: 'Veteran', order: 2, minXp: 2500, minPoints: 500 },
];

const now = Date.UTC(2026, 5, 15, 12, 0, 0);

function baseClan(extra = {}) {
  return ensureClanShape({
    xp: 600,
    points: 1200,
    weeklyPoints: 300,
    weekKey: '2026-W24',
    ranks,
    medals: [{ id: 'm1', name: 'Founder', icon: '🎖️' }],
    members: {
      '111111111111111111': {
        id: '111111111111111111',
        rankId: 'r2',
        xp: 600,
        points: 1200,
        weeklyPoints: 300,
        messages: 40,
        voiceMinutes: 10,
        lastActive: now,
        medals: [{ medalId: 'm1' }],
      },
    },
    ...extra,
  });
}

test('ensureClanShape fills the expanded clan and member fields', () => {
  const clan = ensureClanShape({ members: { '123456789012345678': { points: 5 } } });
  for (const key of ['treasury', 'wars', 'quests', 'questHistory', 'history', 'weeks', 'promotions', 'ledger']) {
    assert.ok(key in clan, `${key} should exist`);
  }
  assert.ok(Array.isArray(clan.quests));
  assert.deepEqual(clan.perks, {});
  const member = clan.members['123456789012345678'];
  assert.equal(member.points, 5);
  assert.deepEqual(member.streak, { days: 0, best: 0, lastDay: null });
  assert.deepEqual(member.medals, []);
});

test('daily streaks progress, break and feed a capped multiplier', () => {
  const member = { streak: { days: 0, best: 0, lastDay: null } };
  const first = touchStreak(member, now);
  assert.equal(first.days, 1);
  assert.equal(first.changed, true);
  assert.equal(touchStreak(member, now + 3600_000).changed, false);
  assert.equal(touchStreak(member, now + 86400_000).days, 2);
  assert.equal(touchStreak(member, now + 3 * 86400_000).days, 1);

  assert.equal(streakMultiplier(1), 1);
  assert.equal(streakMultiplier(5), 1.2);
  assert.equal(streakMultiplier(50), 1.5);
  assert.equal(streakMultiplier(5, 1.8), 1.2);
});

test('rank qualification and the next rank are resolved from both thresholds', () => {
  const clan = baseClan();
  const member = { xp: 2600, points: 600, rankId: 'r2' };
  assert.equal(rankForMember(clan, member).id, 'r3');
  assert.equal(nextRankFor(clan, member).id, 'r3');
  assert.equal(nextRankFor(clan, { ...member, rankId: 'r3' }), null);
  assert.equal(nextRankFor(clan, { ...member, rankId: 'r1' }).id, 'r2');
  assert.equal(nextRankFor(clan, { xp: 0, points: 0, rankId: null }).id, 'r1');
  assert.equal(rankForMember(clan, { xp: 2600, points: 10 }).id, 'r1');
});

test('perk costs scale by tier and active perks expire', () => {
  assert.equal(CLAN_PERKS.length, 4);
  assert.equal(perkCost('xp', 0), 400);
  assert.equal(perkCost('xp', 1), 640);

  const clan = { perks: { xp: { level: 2, expiresAt: now + 1000 } } };
  assert.equal(activePerk(clan, 'xp', now).level, 2);
  assert.equal(perkMultiplier(clan, 'xp', now), 1.2);
  assert.equal(perkMultiplier(clan, 'xp', now + 2000), 1);
});

test('war summaries expose score, leaders and completion state', () => {
  const war = {
    name: 'Border push',
    target: 20,
    startsAt: now,
    endsAt: now + 3600_000,
    contributions: { a: 10, b: 5 },
    pointsPerUnit: 2,
  };
  const summary = warSummary(war, now);
  assert.equal(summary.score, 15);
  assert.equal(summary.percent, 75);
  assert.equal(summary.won, false);
  assert.deepEqual(summary.leaders.map((entry) => entry.userId), ['a', 'b']);
  assert.equal(summary.expired, false);
  assert.equal(warSummary({ ...war, target: 10 }, now).won, true);
  assert.equal(warSummary({ ...war, endsAt: now - 1 }, now).expired, true);
});

test('weekly quests scale with the roster, complete once and rotate into history', () => {
  const quests = generateQuests(10, '2026-W24', now);
  assert.equal(quests.length, 4);
  const chat = quests.find((quest) => quest.key === 'messages');
  assert.equal(chat.target, 250);

  const clan = baseClan({ quests });
  const completed = advanceQuests(clan, 'messages', 260, now);
  assert.equal(completed.length, 1);
  assert.equal(completed[0].completedAt, now);
  assert.equal(advanceQuests(clan, 'messages', 10, now).length, 0);

  const next = rotateQuests(clan, 10, now + 1000);
  assert.equal(next.length, 4);
  assert.equal(clan.questHistory.length, 4);
  assert.equal(next[0].progress, 0);
});

test('publicClan caps the roster and hides departed members', () => {
  const clan = baseClan({
    members: {
      ...baseClan().members,
      '222222222222222222': { id: '222222222222222222', rankId: 'r1', points: 50, lastActive: now },
      '333333333333333333': { id: '333333333333333333', rankId: 'r1', leftAt: now, points: 9999 },
    },
  });
  const view = publicClan(clan, { rosterLimit: 1, now });
  assert.equal(view.memberCount, 2);
  assert.equal(view.roster.length, 1);
  assert.equal(view.roster[0].id, '111111111111111111');
  assert.equal(view.roster[0].streakDays, 0);
  assert.deepEqual(view.roster[0].medals, ['m1']);
  assert.equal(view.perks.length, 4);
  assert.equal(view.level, 7);
  assert.ok(view.prestige > 0);
});

test('daily snapshots and weekly recaps are bounded analytics rows', () => {
  const clan = baseClan();
  const row = snapshotDay(clan, now);
  assert.equal(row.day, '2026-06-15');
  assert.equal(row.members, 1);
  assert.equal(row.active, 1);
  assert.equal(clan.history.length, 1);
  snapshotDay(clan, now);
  assert.equal(clan.history.length, 1);

  const week = recordWeek(clan, now);
  assert.equal(week.week, '2026-W24');
  assert.equal(week.points, 300);
  assert.equal(week.topUserId, '111111111111111111');
  assert.equal(week.topPoints, 300);
  assert.equal(clan.weeks.length, 1);
});

test('isoWeekKey is stable and prestige blends levels, points and wars', () => {
  assert.match(isoWeekKey(now), /^\d{4}-W\d{2}$/);
  assert.equal(isoWeekKey(now), isoWeekKey(now + 86400_000));
  const clan = baseClan({ wars: [{ won: true }, { won: false }] });
  assert.ok(clanPrestige(clan) > 100);
});
