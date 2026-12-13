/**
 * Shape the stored clan record into the compact view the dashboard renders.
 * Roster entries are capped so a very large server does not send megabytes of
 * JSON through the RSC payload on every page load.
 */
export function publicClan(clan = {}) {
  const members = Object.values(clan.members || {}).filter((member) => !member.leftAt);
  const roster = members
    .sort((a, b) => (b.points || 0) - (a.points || 0))
    .slice(0, 50)
    .map((member) => ({
      id: member.id,
      rankId: member.rankId || null,
      xp: member.xp || 0,
      points: member.points || 0,
      weeklyPoints: member.weeklyPoints || 0,
      messages: member.messages || 0,
      voiceMinutes: member.voiceMinutes || 0,
      lastActive: member.lastActive || null,
      medals: (member.medals || []).map((entry) => entry.medalId),
      notes: member.notes || '',
    }));

  return {
    name: clan.name || null,
    motto: clan.motto || '',
    xp: clan.xp || 0,
    points: clan.points || 0,
    weeklyPoints: clan.weeklyPoints || 0,
    weekKey: clan.weekKey || null,
    event: clan.event || null,
    ranks: clan.ranks || [],
    medals: clan.medals || [],
    memberCount: members.length,
    roster,
  };
}
