/**
 * Shared appeal helpers used by the bot and the dashboard.
 *
 * An appeal is stored at `data.appeals.items[appeal-<n>]` and always points at
 * a moderation case. Only the four member-facing actions are appealable;
 * administrative cases (purge, lock, security-*, automod-*) never are.
 */

export const APPEALABLE_ACTIONS = Object.freeze(['warn', 'timeout', 'kick', 'ban']);

export const APPEAL_STATUSES = Object.freeze(['pending', 'approved', 'denied', 'expired']);

export const APPEAL_ACTION_LABELS = Object.freeze({
  warn: 'Warning',
  timeout: 'Timeout',
  kick: 'Kick',
  ban: 'Ban',
});

export const APPEAL_STATUS_LABELS = Object.freeze({
  pending: 'Pending review',
  approved: 'Approved',
  denied: 'Denied',
  expired: 'Expired',
});

export function appealActionLabel(action) {
  return APPEAL_ACTION_LABELS[action] || String(action || 'Action');
}

export function appealStatusLabel(status) {
  return APPEAL_STATUS_LABELS[status] || String(status || 'Unknown');
}

/** Is this action appealable under the guild's appeals settings? */
export function isAppealableAction(action, settings = {}) {
  switch (action) {
    case 'warn': return settings.allowWarnAppeals !== false;
    case 'timeout': return settings.allowTimeoutAppeals !== false;
    case 'kick': return settings.allowKickAppeals !== false;
    case 'ban': return settings.allowBanAppeals !== false;
    default: return false;
  }
}

/** Only pending appeals can be reviewed. */
export function isOpenAppeal(appeal) {
  return appeal?.status === 'pending';
}

/** Small public shape for the appeal page (never includes moderator data). */
export function publicAppeal(appeal) {
  if (!appeal) return null;
  return {
    id: appeal.id,
    number: appeal.number || null,
    caseId: appeal.caseId || null,
    caseNumber: appeal.caseNumber || null,
    action: appeal.action || null,
    caseReason: appeal.caseReason || '',
    text: appeal.text || '',
    status: appeal.status || 'pending',
    createdAt: appeal.createdAt || null,
    decidedAt: appeal.decidedAt || null,
    decision: appeal.decision || '',
    response: appeal.response || '',
    unbanned: Boolean(appeal.unbanned),
  };
}

/** Human-readable status tone shared by the bot embeds and dashboard badges. */
export function appealStatusTone(status) {
  switch (status) {
    case 'approved': return 'success';
    case 'denied': return 'error';
    case 'expired': return 'neutral';
    default: return 'warn';
  }
}
