/**
 * In-memory cooldown and rate-limit buckets. Keyed by strings such as
 * `guild:user:command`. Nothing is persisted: a restart clears cooldowns.
 */
const buckets = new Map();

export const cooldowns = {
  /** Returns remaining ms (0 when the action is allowed) and starts the window. */
  check(key, windowMs) {
    const now = Date.now();
    const until = buckets.get(key) || 0;
    if (until > now) return until - now;
    buckets.set(key, now + Math.max(0, windowMs));
    return 0;
  },

  /** Returns remaining ms without starting a window. */
  peek(key) {
    const until = buckets.get(key) || 0;
    return Math.max(0, until - Date.now());
  },

  reset(key) {
    buckets.delete(key);
  },

  resetPrefix(prefix) {
    for (const key of buckets.keys()) {
      if (key.startsWith(prefix)) buckets.delete(key);
    }
  },

  get size() {
    return buckets.size;
  },
};

/** Sliding-window rate limiter used by auto-mod and commands. */
export class RateLimiter {
  constructor(limit, windowMs) {
    this.limit = limit;
    this.windowMs = windowMs;
    this.hits = new Map();
  }

  /** Returns true when the action is allowed. */
  take(key) {
    const now = Date.now();
    const recent = (this.hits.get(key) || []).filter((t) => now - t < this.windowMs);
    if (recent.length >= this.limit) {
      this.hits.set(key, recent);
      return false;
    }
    recent.push(now);
    this.hits.set(key, recent);
    return true;
  }

  sweep() {
    const now = Date.now();
    for (const [key, times] of this.hits) {
      if (!times.some((t) => now - t < this.windowMs)) this.hits.delete(key);
    }
  }
}

const sweeper = setInterval(() => {
  const now = Date.now();
  for (const [key, until] of buckets) {
    if (until < now - 60000) buckets.delete(key);
  }
}, 5 * 60 * 1000);
sweeper.unref?.();
