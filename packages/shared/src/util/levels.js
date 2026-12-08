/** Total XP required to be at a given level. */
export function xpForLevel(level) {
  if (level <= 0) return 0;
  return 5 * level * level + 50 * level;
}

/** Level implied by a total XP amount. */
export function levelFromXp(xp) {
  if (xp <= 0) return 0;
  // Solve 5L^2 + 50L - xp <= 0
  const l = (-50 + Math.sqrt(2500 + 20 * xp)) / 10;
  return Math.max(0, Math.floor(l));
}

/** XP needed to advance from `level` to `level + 1`. */
export function xpToNext(level) {
  return xpForLevel(level + 1) - xpForLevel(level);
}

/** Progress details for rank cards. */
export function levelProgress(xp, level = levelFromXp(xp)) {
  const floor = xpForLevel(level);
  const ceiling = xpForLevel(level + 1);
  const current = Math.max(0, xp - floor);
  const needed = Math.max(1, ceiling - floor);
  return {
    level,
    current,
    needed,
    percent: Math.min(100, Math.round((current / needed) * 100)),
  };
}
