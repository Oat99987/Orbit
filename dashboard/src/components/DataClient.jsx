'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useToast } from '@/components/ToastProvider.jsx';
import { formatDateTime, relativeTime } from '@/lib/format.js';
import { IconDatabase, IconDownload, IconInfo, IconShield, IconTrash, IconUsers, IconBolt } from '@/components/Icons.jsx';

function UserRow({ guildId, user, onDeleted }) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);

  async function remove() {
    if (!window.confirm(`Delete all stored data for user ${user.id}?\n\nThis removes their levels, economy balance, reminders and tickets history held inside this server's record.`)) {
      return;
    }
    setBusy(true);
    try {
      const response = await fetch(`/api/guilds/${guildId}/users/${user.id}`, { method: 'DELETE' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not delete user data');
      toast(`Removed stored data for ${user.id}.`);
      onDeleted(user.id);
    } catch (error) {
      toast(error.message || 'Could not delete user data.', 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <tr className="bg-white transition hover:bg-brand-50/25">
      <td className="px-3 py-2.5 font-mono text-xs text-ink-700">{user.id}</td>
      <td className="px-3 py-2.5 text-ink-600">{user.level != null ? `Level ${user.level}` : '—'}</td>
      <td className="hidden px-3 py-2.5 text-ink-600 sm:table-cell">
        {user.balance != null ? user.balance.toLocaleString('en-US') : '—'}
      </td>
      <td className="hidden px-3 py-2.5 text-ink-500 md:table-cell">{user.updatedAt ? relativeTime(user.updatedAt) : '—'}</td>
      <td className="px-3 py-2.5 text-right">
        <button type="button" className="btn-secondary px-2.5 py-1 text-xs" disabled={busy} onClick={remove}>
          {busy ? 'Deleting…' : 'Delete data'}
        </button>
      </td>
    </tr>
  );
}

function Stat({ label, value, icon: Icon, tone }) {
  return (
    <div className="rounded-2xl border border-ink-200/70 bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between">
        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-400">{label}</p>
        <span className={`flex h-8 w-8 items-center justify-center rounded-xl ${tone}`}>
          <Icon className="h-4 w-4" />
        </span>
      </div>
      <p className="stat-value mt-2 capitalize">{value}</p>
    </div>
  );
}

export function DataClient({ guildId, users, stats, integrity, audit, lastBackupAt }) {
  const router = useRouter();
  const { toast } = useToast();
  const [rows, setRows] = useState(users);
  const [search, setSearch] = useState('');
  const [confirmText, setConfirmText] = useState('');
  const [deleting, setDeleting] = useState(false);

  const filtered = useMemo(() => {
    const needle = search.trim();
    if (!needle) return rows;
    return rows.filter((user) => user.id.includes(needle));
  }, [rows, search]);

  async function deleteGuild() {
    if (confirmText !== 'DELETE') {
      toast('Type DELETE to confirm.', 'error');
      return;
    }
    if (!window.confirm('This permanently removes this server\'s JSON file, SQLite rows and stored per-user data. Consider downloading an export first.')) {
      return;
    }
    setDeleting(true);
    try {
      const response = await fetch(`/api/guilds/${guildId}?confirm=DELETE`, { method: 'DELETE' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not delete server data');
      toast('All stored data for this server has been removed.');
      router.push('/servers');
    } catch (error) {
      toast(error.message || 'Could not delete server data.', 'error');
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-5">
      <section className="relative overflow-hidden rounded-4xl border border-ink-200/80 bg-white p-5 shadow-card sm:p-6">
        <div className="pointer-events-none absolute -right-16 -top-20 h-48 w-48 rounded-full bg-brand-100/60 blur-3xl" />
        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-4">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand-50 text-brand-600 ring-1 ring-brand-100">
              <IconDatabase className="h-5 w-5" />
            </span>
            <div>
              <p className="section-title text-brand-600">Privacy centre</p>
              <h1 className="page-title mt-1">Data &amp; privacy</h1>
              <p className="page-subtitle">
                Everything Orbit knows about this server lives in one JSON record, mirrored to SQLite. Export it,
                inspect it, or erase it completely — no questions asked.
              </p>
            </div>
          </div>
          <span className={`badge ${integrity?.status === 'ok' ? 'badge-success' : 'badge-brand'}`}>
            <IconShield className="h-3 w-3" />
            Integrity: {integrity?.status || 'unknown'}
          </span>
        </div>

        <div className="relative mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Stored users" value={stats.userCount} icon={IconUsers} tone="bg-brand-100 text-brand-600" />
          <Stat label="Moderation cases" value={stats.caseCount} icon={IconShield} tone="bg-violet-100 text-violet-600" />
          <Stat label="Pending jobs" value={stats.jobCount} icon={IconBolt} tone="bg-amber-100 text-amber-600" />
          <Stat label="Last backup" value={lastBackupAt ? relativeTime(lastBackupAt) : 'never'} icon={IconDatabase} tone="bg-emerald-100 text-emerald-600" />
        </div>

        <div className="relative mt-5 flex flex-wrap items-center gap-2.5">
          <a href={`/api/guilds/${guildId}/export`} className="btn-primary">
            <IconDownload className="h-4 w-4" />
            Export server data (JSON)
          </a>
          <span className="inline-flex items-center rounded-xl border border-ink-200 bg-white px-3 py-2 text-xs text-ink-500 shadow-sm">
            Last backup: {lastBackupAt ? formatDateTime(lastBackupAt) : 'never'}
          </span>
        </div>
        <p className="relative mt-2.5 text-xs leading-relaxed text-ink-400">
          The export includes the full guild record: settings, feature flags, per-user data, cases, tickets and scheduled jobs.
        </p>
      </section>

      <section className="card p-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-ink-900">Stored member data</h2>
            <p className="mt-1 text-sm text-ink-500">Keyed by Discord user ID. Deleting a row satisfies an erasure request.</p>
          </div>
          <div className="relative w-full sm:w-64">
            <input
              className="input font-mono text-xs"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search by user ID"
              aria-label="Search stored users by ID"
            />
          </div>
        </div>

        {filtered.length === 0 ? (
          <p className="mt-5 rounded-2xl border border-dashed border-ink-200 bg-ink-50/70 p-6 text-center text-sm text-ink-500">
            {rows.length === 0 ? 'No per-user data is stored for this server yet.' : 'No users match that search.'}
          </p>
        ) : (
          <div className="mt-4 overflow-hidden rounded-2xl border border-ink-200">
            <table className="w-full text-left text-sm">
              <thead className="bg-ink-50/80 text-[10px] uppercase tracking-[0.12em] text-ink-400">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">User ID</th>
                  <th className="px-3 py-2.5 font-semibold">Level</th>
                  <th className="hidden px-3 py-2.5 font-semibold sm:table-cell">Balance</th>
                  <th className="hidden px-3 py-2.5 font-semibold md:table-cell">Updated</th>
                  <th className="px-3 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-200/70">
                {filtered.slice(0, 100).map((user) => (
                  <UserRow
                    key={user.id}
                    guildId={guildId}
                    user={user}
                    onDeleted={(id) => setRows((current) => current.filter((entry) => entry.id !== id))}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
        {filtered.length > 100 ? (
          <p className="mt-2 text-xs text-ink-400">Showing the first 100 of {filtered.length} stored users.</p>
        ) : null}
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="card p-5">
          <h2 className="text-base font-bold text-ink-900">Recent audit events</h2>
          <p className="mt-1 text-sm text-ink-500">Writes, recoveries and dashboard actions for this server.</p>
          {audit.length === 0 ? (
            <p className="mt-4 text-sm text-ink-500">No audit events recorded yet.</p>
          ) : (
            <ul className="mt-4 space-y-2">
              {audit.slice(0, 12).map((entry) => (
                <li key={entry.id} className="flex items-start gap-2.5 rounded-xl border border-ink-200/70 bg-white px-3 py-2.5">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-400" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-ink-700">{entry.type}</p>
                    {entry.detail ? <p className="truncate text-xs text-ink-400" title={entry.detail}>{entry.detail}</p> : null}
                  </div>
                  <span className="shrink-0 text-[11px] text-ink-400">{relativeTime(entry.created_at)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card border-rose-200/80 p-5">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-rose-100 text-rose-600">
              <IconTrash className="h-4 w-4" />
            </span>
            <h2 className="text-base font-bold text-rose-700">Delete all server data</h2>
          </div>
          <p className="mt-2.5 text-sm leading-relaxed text-ink-500">
            This permanently removes the JSON record, every mirrored SQLite row and all stored member data for this
            server. Scheduled jobs stop immediately. The bot will start fresh if it is still in the server.
          </p>
          <label className="label mt-4 block" htmlFor="delete-confirm">
            Type <span className="font-mono font-semibold text-rose-700">DELETE</span> to confirm
          </label>
          <input
            id="delete-confirm"
            className="input mt-1.5 max-w-xs font-mono"
            value={confirmText}
            onChange={(event) => setConfirmText(event.target.value)}
            placeholder="DELETE"
            autoComplete="off"
          />
          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              className="btn-danger"
              disabled={confirmText !== 'DELETE' || deleting}
              onClick={deleteGuild}
            >
              {deleting ? 'Deleting…' : 'Delete everything'}
            </button>
            <span className="flex items-center gap-1 text-[11px] text-ink-400">
              <IconInfo className="h-3.5 w-3.5" />
              This cannot be undone.
            </span>
          </div>
        </section>
      </div>
    </div>
  );
}
