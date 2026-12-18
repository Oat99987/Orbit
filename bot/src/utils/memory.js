/**
 * Small helpers for keeping long-lived in-memory lookup maps bounded.
 * They never touch persisted data, only process memory such as cooldown and
 * dedupe tables.
 */

/** Remove entries whose timestamp is older than `cutoff`. */
export function pruneOlderThan(map, cutoff, timestampOf = (value) => value) {
  if (!map?.size) return 0;
  let removed = 0;
  for (const [key, value] of map) {
    if ((timestampOf(value) || 0) < cutoff) {
      map.delete(key);
      removed += 1;
    }
  }
  return removed;
}

/** Remove entries whose newest accumulated timestamp is older than `cutoff`. */
export function pruneWindows(map, cutoff) {
  if (!map?.size) return 0;
  let removed = 0;
  for (const [key, times] of map) {
    if (!Array.isArray(times) || !times.length || (times[times.length - 1] || 0) < cutoff) {
      map.delete(key);
      removed += 1;
    }
  }
  return removed;
}
