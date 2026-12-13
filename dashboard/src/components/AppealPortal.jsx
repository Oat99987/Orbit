'use client';

import { useEffect, useMemo, useState } from 'react';
import { formatDateTime } from '@/lib/format.js';
import { useToast } from '@/components/ToastProvider.jsx';
import { IconBolt, IconCheck, IconInfo, IconRefresh } from '@/components/Icons.jsx';

const MIN_TEXT = 10;
const MAX_TEXT = 1500;

const STATUS_STYLES = {
  pending: 'badge-warn',
  approved: 'badge-success',
  denied: 'badge-danger',
  expired: 'badge-muted',
};

function statusLabel(status) {
  return ({ pending: 'Pending review', approved: 'Approved', denied: 'Denied', expired: 'Expired' })[status] || status;
}

export default function AppealPortal({ guildId, initialCaseId = '' }) {
  const { toast } = useToast();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedCase, setSelectedCase] = useState('');
  const [text, setText] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function load() {
    setLoading(true);
    setError('');
    try {
      const response = await fetch(`/api/appeals/${guildId}`, { cache: 'no-store' });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || 'Could not load your appeals.');
      setData(payload);
      const requested = payload.cases.find((entry) => (
        entry.id === initialCaseId && (!entry.appeal || entry.appeal.status !== 'pending')
      ));
      setSelectedCase((current) => current || requested?.id || '');
    } catch (err) {
      setError(err.message || 'Could not load your appeals.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guildId]);

  const openAppeals = useMemo(
    () => (data?.appeals || []).filter((appeal) => appeal.status === 'pending'),
    [data],
  );
  const cooldownUntil = Number(data?.nextAllowedAt) || 0;
  const cooldownActive = cooldownUntil > Date.now();
  const atOpenLimit = data ? openAppeals.length >= (data.maxOpenAppeals || 2) : false;
  const appealableCases = useMemo(
    () => (data?.cases || []).filter((entry) => !entry.appeal || entry.appeal.status !== 'pending'),
    [data],
  );

  function chooseCase(caseId) {
    setSelectedCase(caseId);
    const element = document.getElementById('appeal-form');
    element?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  async function submit(event) {
    event.preventDefault();
    if (!selectedCase) {
      toast('Choose a moderation case first.', 'error');
      return;
    }
    if (text.trim().length < MIN_TEXT) {
      toast(`Please write at least ${MIN_TEXT} characters.`, 'error');
      return;
    }
    setSubmitting(true);
    try {
      const response = await fetch(`/api/appeals/${guildId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ caseId: selectedCase, text: text.trim() }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || 'Could not submit your appeal.');
      toast('Appeal submitted. Staff will review it soon.');
      setText('');
      setSelectedCase('');
      await load();
    } catch (err) {
      toast(err.message || 'Could not submit your appeal.', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div className="card animate-pulse p-6">
        <div className="h-4 w-40 rounded bg-ink-200/70" />
        <div className="mt-4 h-24 rounded-2xl bg-ink-200/50" />
        <div className="mt-3 h-24 rounded-2xl bg-ink-200/40" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="card p-6">
        <div className="flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          <IconInfo className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
        <button type="button" className="btn-secondary mt-4" onClick={load}>
          <IconRefresh className="h-4 w-4" /> Try again
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <section className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-200/70 px-5 py-4">
          <div>
            <h2 className="text-sm font-bold text-ink-900">Your moderation cases</h2>
            <p className="text-xs text-ink-500">Pick a case to appeal. Only cases linked to your Discord account are shown.</p>
          </div>
          <button type="button" className="btn-secondary px-3 py-1.5 text-xs" onClick={load}>
            <IconRefresh className="h-3.5 w-3.5" /> Refresh
          </button>
        </div>

        {cooldownActive ? (
          <p className="mx-5 mt-4 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
            You can submit another appeal after {formatDateTime(cooldownUntil)}.
          </p>
        ) : null}

        {data.cases.length ? (
          <div className="divide-y divide-ink-200/70">
            {data.cases.map((entry) => (
              <div key={entry.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="badge-muted">Case #{entry.number || entry.id}</span>
                    <span className="badge-brand">{entry.actionLabel}</span>
                    {entry.appeal ? (
                      <span className={STATUS_STYLES[entry.appeal.status] || 'badge-muted'}>
                        {statusLabel(entry.appeal.status)}
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-2 text-sm text-ink-700"><span className="font-semibold text-ink-900">Reason:</span> {entry.reason || 'No reason recorded.'}</p>
                  <p className="mt-1 text-[11px] text-ink-400">
                    Issued {entry.createdAt ? formatDateTime(entry.createdAt) : 'unknown'}
                    {entry.expiresAt ? ` · expires ${formatDateTime(entry.expiresAt)}` : ''}
                  </p>
                  {entry.appeal?.response ? (
                    <p className="mt-2 rounded-xl bg-ink-50 p-2.5 text-xs text-ink-600">
                      <span className="font-semibold text-ink-800">Staff response:</span> {entry.appeal.response}
                    </p>
                  ) : null}
                </div>
                {entry.appeal?.status === 'pending' ? (
                  <span className="badge-warn shrink-0">Awaiting review</span>
                ) : (
                  <button
                    type="button"
                    className="btn-secondary shrink-0 px-3 py-1.5 text-xs"
                    onClick={() => chooseCase(entry.id)}
                  >
                    {entry.appeal ? 'Appeal again' : 'Appeal this case'}
                  </button>
                )}
              </div>
            ))}
          </div>
        ) : (
          <p className="p-6 text-sm text-ink-500">
            No appealable moderation cases were found for your account. If you believe this is wrong, contact the server staff.
          </p>
        )}
      </section>

      <section id="appeal-form" className="card overflow-hidden">
        <div className="border-b border-ink-200/70 px-5 py-4">
          <h2 className="text-sm font-bold text-ink-900">Write your appeal</h2>
          <p className="text-xs text-ink-500">Explain what happened and why staff should reconsider. Be honest and specific.</p>
        </div>
        <form className="space-y-3 p-5" onSubmit={submit}>
          {atOpenLimit ? (
            <p className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
              You already have {openAppeals.length} open appeal(s). Wait for staff to review those before submitting more.
            </p>
          ) : null}
          <div>
            <label className="label" htmlFor="appeal-case">Case</label>
            <select
              id="appeal-case"
              className="input mt-1.5 cursor-pointer"
              value={selectedCase}
              onChange={(event) => setSelectedCase(event.target.value)}
            >
              <option value="">Choose a case…</option>
              {appealableCases.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  Case #{entry.number || entry.id} · {entry.actionLabel} · {entry.reason.slice(0, 70)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="appeal-text">Your appeal</label>
            <textarea
              id="appeal-text"
              className="input mt-1.5 min-h-[9rem] resize-y"
              value={text}
              maxLength={MAX_TEXT}
              placeholder="Explain your side of the story and why the action should be reconsidered…"
              onChange={(event) => setText(event.target.value)}
            />
            <p className="mt-1 text-right text-[11px] text-ink-400">{text.length}/{MAX_TEXT}</p>
          </div>
          <button
            type="submit"
            className="btn-primary"
            disabled={submitting || !selectedCase || atOpenLimit || cooldownActive}
          >
            <IconCheck className="h-4 w-4" />
            {submitting ? 'Submitting…' : 'Submit appeal'}
          </button>
        </form>
      </section>

      {data.appeals.length ? (
        <section className="card overflow-hidden">
          <div className="flex items-center gap-2 border-b border-ink-200/70 px-5 py-4">
            <IconBolt className="h-4 w-4 text-brand-500" />
            <h2 className="text-sm font-bold text-ink-900">Your appeal history</h2>
          </div>
          <div className="divide-y divide-ink-200/70">
            {data.appeals.map((appeal) => (
              <div key={appeal.id} className="px-5 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-ink-900">Appeal #{appeal.number}</span>
                  <span className={STATUS_STYLES[appeal.status] || 'badge-muted'}>{statusLabel(appeal.status)}</span>
                  <span className="text-[11px] text-ink-400">{formatDateTime(appeal.createdAt)}</span>
                </div>
                <p className="mt-1 line-clamp-2 text-xs text-ink-500">{appeal.text}</p>
                {appeal.response ? <p className="mt-1 text-xs text-ink-600"><span className="font-semibold">Staff:</span> {appeal.response}</p> : null}
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
