'use client';

import { useEffect, useMemo, useState } from 'react';
import { formatDateTime } from '@/lib/format.js';
import { useToast } from '@/components/ToastProvider.jsx';
import {
  IconBolt, IconCheck, IconClose, IconCopy, IconExternal, IconInfo, IconRefresh,
} from '@/components/Icons.jsx';

const TABS = [
  { value: 'pending', label: 'Pending' },
  { value: 'approved', label: 'Approved' },
  { value: 'denied', label: 'Denied' },
  { value: 'expired', label: 'Expired' },
  { value: 'all', label: 'All' },
];

const STATUS_BADGES = {
  pending: 'badge-warn',
  approved: 'badge-success',
  denied: 'badge-danger',
  expired: 'badge-muted',
};

function Stat({ label, value, hint }) {
  return (
    <div className="rounded-2xl border border-ink-200 bg-white p-3 shadow-sm">
      <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-ink-400">{label}</p>
      <p className="mt-1 text-xl font-bold text-ink-900">{value}</p>
      {hint ? <p className="text-[11px] text-ink-400">{hint}</p> : null}
    </div>
  );
}

export default function AppealsAdmin({ guildId, enabled = true }) {
  const { toast } = useToast();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('pending');
  const [review, setReview] = useState(null);
  const [response, setResponse] = useState('');
  const [saving, setSaving] = useState(false);

  async function load() {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/guilds/${guildId}/appeals`, { cache: 'no-store' });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Could not load appeals.');
      setData(payload);
    } catch (err) {
      setError(err.message || 'Could not load appeals.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guildId]);

  const rows = useMemo(() => {
    const appeals = data?.appeals || [];
    return tab === 'all' ? appeals : appeals.filter((appeal) => appeal.status === tab);
  }, [data, tab]);

  async function copyLink() {
    if (!data?.publicUrl) return;
    try {
      await navigator.clipboard.writeText(data.publicUrl);
      toast('Appeal link copied.');
    } catch {
      toast('Copy failed — select the link and copy it manually.', 'error');
    }
  }

  function beginReview(appeal, decision) {
    setReview({ appeal, decision });
    setResponse('');
  }

  async function submitDecision() {
    if (!review) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/guilds/${guildId}/appeals`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appealId: review.appeal.id, decision: review.decision, response }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Could not queue that decision.');
      toast(`Appeal #${review.appeal.number} ${review.decision} — the bot will apply it within a few seconds.`);
      setReview(null);
      setResponse('');
      setTimeout(load, 3000);
    } catch (err) {
      toast(err.message || 'Could not queue that decision.', 'error');
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <section className="card animate-pulse p-6">
        <div className="h-4 w-40 rounded bg-ink-200/70" />
        <div className="mt-4 grid gap-3 sm:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => <div key={index} className="h-20 rounded-2xl bg-ink-200/50" />)}
        </div>
      </section>
    );
  }

  if (error) {
    return (
      <section className="card p-6">
        <div className="flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          <IconInfo className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
        <button type="button" className="btn-secondary mt-3" onClick={load}>
          <IconRefresh className="h-4 w-4" /> Retry
        </button>
      </section>
    );
  }

  return (
    <div className="space-y-4">
      {!enabled ? (
        <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-relaxed text-amber-800">
          <IconInfo className="mt-0.5 h-4 w-4 shrink-0" />
          <span>Appeals are disabled. New submissions are rejected and queued decisions will not run until you enable the feature above.</span>
        </div>
      ) : null}

      <section className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-200/70 px-5 py-4">
          <div>
            <h2 className="text-sm font-bold text-ink-900">Appeal inbox</h2>
            <p className="text-xs text-ink-500">Review member appeals and send a decision in one click.</p>
          </div>
          <button type="button" className="btn-secondary px-3 py-1.5 text-xs" onClick={load}>
            <IconRefresh className="h-3.5 w-3.5" /> Refresh
          </button>
        </div>
        <div className="grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Pending" value={data?.counts?.pending || 0} hint="Waiting for review" />
          <Stat label="Approved" value={data?.counts?.approved || 0} hint="All time" />
          <Stat label="Denied" value={data?.counts?.denied || 0} hint="All time" />
          <Stat label="Expired" value={data?.counts?.expired || 0} hint="Auto-closed" />
        </div>
        <div className="mx-5 mb-5 flex flex-wrap items-center gap-2 rounded-2xl border border-ink-200 bg-ink-50/60 p-3">
          <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-400">Member link</span>
          <code className="min-w-0 flex-1 truncate text-xs text-ink-600">{data?.publicUrl}</code>
          <button type="button" className="btn-secondary px-2.5 py-1 text-xs" onClick={copyLink}>
            <IconCopy className="h-3.5 w-3.5" /> Copy
          </button>
          <a
            href={data?.publicUrl}
            target="_blank"
            rel="noreferrer"
            className="btn-ghost px-2.5 py-1 text-xs text-brand-600 hover:text-brand-700"
          >
            <IconExternal className="h-3.5 w-3.5" /> Open
          </a>
        </div>
      </section>

      {review ? (
        <section className="card overflow-hidden ring-2 ring-brand-200">
          <div className="flex items-center justify-between gap-3 border-b border-ink-200/70 px-5 py-4">
            <div>
              <h2 className="text-sm font-bold text-ink-900">
                {review.decision === 'approved' ? 'Approve' : 'Deny'} appeal #{review.appeal.number}
              </h2>
              <p className="text-xs text-ink-500">
                {review.appeal.actionLabel} · case #{review.appeal.caseNumber || '—'}
                {review.decision === 'approved' && review.appeal.action === 'ban' && data?.settings?.autoUnbanOnApprove
                  ? ' · the member will be unbanned automatically'
                  : ''}
              </p>
            </div>
            <button type="button" className="btn-ghost p-1.5" onClick={() => setReview(null)} aria-label="Cancel">
              <IconClose className="h-4 w-4" />
            </button>
          </div>
          <div className="space-y-3 p-5">
            <p className="rounded-2xl bg-ink-50 p-3 text-sm leading-relaxed text-ink-700">
              {review.appeal.text || 'No message provided.'}
            </p>
            <div>
              <label className="label" htmlFor="appeal-response">Response to the member (optional)</label>
              <textarea
                id="appeal-response"
                className="input mt-1.5 min-h-[6rem] resize-y"
                maxLength={1000}
                value={response}
                placeholder="Explain the decision and anything they should do next…"
                onChange={(event) => setResponse(event.target.value)}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-primary" disabled={saving} onClick={submitDecision}>
                <IconCheck className="h-4 w-4" /> {saving ? 'Queuing…' : `Confirm ${review.decision}`}
              </button>
              <button type="button" className="btn-secondary" disabled={saving} onClick={() => setReview(null)}>Cancel</button>
            </div>
          </div>
        </section>
      ) : null}

      <section className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-200/70 px-5 py-4">
          <div className="flex flex-wrap gap-1.5">
            {TABS.map((entry) => (
              <button
                key={entry.value}
                type="button"
                className={tab === entry.value ? 'badge-brand cursor-pointer' : 'badge-muted cursor-pointer hover:text-ink-700'}
                onClick={() => setTab(entry.value)}
              >
                {entry.label}
                {data?.counts?.[entry.value] ? ` · ${data.counts[entry.value]}` : ''}
              </button>
            ))}
          </div>
          <span className="text-xs text-ink-400">{rows.length} shown</span>
        </div>
        {rows.length ? (
          <div className="divide-y divide-ink-200/70">
            {rows.map((appeal) => (
              <div key={appeal.id} className="px-5 py-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-ink-900">#{appeal.number}</span>
                  <span className={STATUS_BADGES[appeal.status] || 'badge-muted'}>{appeal.statusLabel}</span>
                  <span className="badge-muted">{appeal.actionLabel}</span>
                  <span className="badge-muted">Case #{appeal.caseNumber || '—'}</span>
                  <span className="text-[11px] text-ink-400">{appeal.createdAt ? formatDateTime(appeal.createdAt) : ''}</span>
                </div>
                <p className="mt-2 text-xs text-ink-500">
                  <span className="font-semibold text-ink-700">Member:</span>{' '}
                  <a
                    className="font-mono text-brand-600 hover:text-brand-700"
                    href={`https://discord.com/users/${appeal.userId}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {appeal.userId}
                  </a>
                  <span className="mx-1.5 text-ink-300">·</span>
                  <span className="font-semibold text-ink-700">Original reason:</span> {appeal.caseReason || 'No reason recorded.'}
                </p>
                <p className="mt-2 rounded-xl bg-ink-50 p-2.5 text-sm leading-relaxed text-ink-700">{appeal.text}</p>
                {appeal.response ? (
                  <p className="mt-2 text-xs text-ink-500"><span className="font-semibold text-ink-700">Staff response:</span> {appeal.response}</p>
                ) : null}
                {appeal.status === 'pending' ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button type="button" className="btn-primary px-3 py-1.5 text-xs" onClick={() => beginReview(appeal, 'approved')}>
                      <IconCheck className="h-3.5 w-3.5" /> Approve
                    </button>
                    <button type="button" className="btn-secondary px-3 py-1.5 text-xs" onClick={() => beginReview(appeal, 'denied')}>
                      <IconClose className="h-3.5 w-3.5" /> Deny
                    </button>
                  </div>
                ) : appeal.decidedAt ? (
                  <p className="mt-2 flex items-center gap-1 text-[11px] text-ink-400">
                    <IconBolt className="h-3 w-3" /> Decided {formatDateTime(appeal.decidedAt)}
                    {appeal.unbanned ? ' · member unbanned' : ''}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        ) : (
          <p className="p-6 text-center text-sm text-ink-500">No {tab === 'all' ? '' : `${tab} `}appeals right now.</p>
        )}
      </section>
    </div>
  );
}
