const UNITS = {
  s: 1000, sec: 1000, secs: 1000, second: 1000, seconds: 1000,
  m: 60000, min: 60000, mins: 60000, minute: 60000, minutes: 60000,
  h: 3600000, hr: 3600000, hrs: 3600000, hour: 3600000, hours: 3600000,
  d: 86400000, day: 86400000, days: 86400000,
  w: 604800000, week: 604800000, weeks: 604800000,
};

const unit = (raw) => UNITS[raw.toLowerCase()] ?? null;

/**
 * Parse a human time expression into an absolute timestamp.
 * Supported: "in 2 hours", "2h", "1h30m", "tomorrow at 9am",
 * "today at 21:30", "at 18:00", ISO dates and "YYYY-MM-DD HH:mm".
 *
 * @returns {number|null} epoch ms, or null when the input can't be parsed
 */
export function parseWhen(input, now = Date.now()) {
  if (!input || typeof input !== 'string') return null;
  const text = input.trim().toLowerCase();
  if (!text) return null;

  // "in 2 hours", "2 hours", "2h"
  let m = text.match(/^(?:in\s+)?(\d+(?:\.\d+)?)\s*([a-z]+)$/);
  if (m) {
    const ms = unit(m[2]);
    if (ms) return now + Number(m[1]) * ms;
  }

  // "1h30m", "in 2d4h"
  m = text.match(/^(?:in\s+)?((?:\d+[smhdw])+)$/);
  if (m) {
    let total = 0;
    for (const part of m[1].matchAll(/(\d+)([smhdw])/g)) {
      total += Number(part[1]) * UNITS[part[2]];
    }
    return total > 0 ? now + total : null;
  }

  const atTime = (dayOffset, hh, mm, ampm) => {
    let hour = Number(hh);
    const minute = Number(mm || 0);
    if (ampm === 'pm' && hour < 12) hour += 12;
    if (ampm === 'am' && hour === 12) hour = 0;
    if (hour > 23 || minute > 59) return null;
    const d = new Date(now);
    d.setDate(d.getDate() + dayOffset);
    d.setHours(hour, minute, 0, 0);
    return d.getTime();
  };

  m = text.match(/^tomorrow(?:\s+at)?\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/);
  if (m) return atTime(1, m[1], m[2], m[3]);

  m = text.match(/^today(?:\s+at)?\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/);
  if (m) return atTime(0, m[1], m[2], m[3]);

  m = text.match(/^(?:at\s+)?(\d{1,2}):(\d{2})\s*(am|pm)?$/);
  if (m) {
    let ts = atTime(0, m[1], m[2], m[3]);
    if (ts !== null && ts <= now) ts += 86400000; // next occurrence
    return ts;
  }

  const parsed = Date.parse(input);
  if (!Number.isNaN(parsed)) return parsed;
  return null;
}

export function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return '0s';
  const parts = [];
  const units = [
    ['d', 86400000],
    ['h', 3600000],
    ['m', 60000],
    ['s', 1000],
  ];
  let rest = Math.floor(ms / 1000) * 1000;
  for (const [label, size] of units) {
    const value = Math.floor(rest / size);
    if (value) {
      parts.push(`${value}${label}`);
      rest -= value * size;
    }
  }
  return parts.slice(0, 3).join(' ') || '0s';
}

/** Discord relative timestamp, e.g. "in 2 hours". */
export function discordRelative(ts) {
  return `<t:${Math.floor(ts / 1000)}:R>`;
}

export function formatDateTime(ts) {
  return new Date(ts).toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
}

export function dayKey(ts = Date.now()) {
  return new Date(ts).toISOString().slice(0, 10);
}

export function hourKey(ts = Date.now()) {
  return String(new Date(ts).getUTCHours());
}

export function startOfDay(ts = Date.now()) {
  const d = new Date(ts);
  d.setUTCHours(0, 0, 0, 0);
  return d.getTime();
}

/** Minimal 5-field cron matcher (minute hour day-of-month month day-of-week). */
export function cronMatches(expression, date = new Date()) {
  const parts = String(expression || '').trim().split(/\s+/);
  if (parts.length !== 5) return false;
  const values = [date.getMinutes(), date.getHours(), date.getDate(), date.getMonth() + 1, date.getDay()];

  return parts.every((field, index) => {
    if (field === '*') return true;
    const value = values[index];
    for (const part of field.split(',')) {
      if (part.startsWith('*/')) {
        const step = Number(part.slice(2));
        if (step > 0 && value % step === 0) return true;
        continue;
      }
      if (part.includes('-')) {
        const [a, b] = part.split('-').map(Number);
        if (value >= a && value <= b) return true;
        continue;
      }
      if (Number(part) === value) return true;
      // day-of-week 7 is Sunday
      if (index === 4 && Number(part) === 7 && value === 0) return true;
    }
    return false;
  });
}

/** Next occurrence of a cron-ish daily time, used by backups/birthdays. */
export function nextDailyRun(hour, minute = 0, now = Date.now()) {
  const d = new Date(now);
  d.setUTCHours(hour, minute, 0, 0);
  let ts = d.getTime();
  if (ts <= now) ts += 86400000;
  return ts;
}
