'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useToast } from '@/components/ToastProvider.jsx';
import { IconCheck, IconInfo, IconLock, IconShield, IconUsers } from '@/components/Icons.jsx';

function MultiList({ title, description, values, onChange, options, placeholder, idLabel = 'Add ID', icon: Icon = IconUsers }) {
  const [entry, setEntry] = useState('');
  const selected = new Set(values);

  function add(value) {
    const clean = String(value || '').trim();
    if (!/^\d{5,25}$/.test(clean)) return;
    if (selected.has(clean)) return;
    onChange([...values, clean]);
  }

  function remove(value) {
    onChange(values.filter((item) => item !== value));
  }

  const labelFor = (id) => options.find((option) => option.value === id)?.label || id;

  return (
    <div className="rounded-2xl border border-ink-200/70 bg-white p-4">
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600 ring-1 ring-brand-100">
          <Icon className="h-4 w-4" />
        </span>
        <div>
          <p className="text-sm font-semibold text-ink-800">{title}</p>
          <p className="help mt-0.5">{description}</p>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        {values.length === 0 ? (
          <span className="rounded-lg border border-dashed border-ink-200 px-3 py-1.5 text-xs text-ink-400">None configured</span>
        ) : (
          values.map((id) => (
            <span key={id} className="inline-flex items-center gap-1.5 rounded-lg bg-brand-50 px-2.5 py-1.5 text-xs font-semibold text-brand-700 ring-1 ring-brand-100">
              {labelFor(id)}
              <button type="button" onClick={() => remove(id)} className="rounded px-1 text-brand-500 hover:bg-brand-100 hover:text-brand-800" aria-label={`Remove ${labelFor(id)}`}>
                ×
              </button>
            </span>
          ))
        )}
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        {options.length ? (
          <select
            className="input max-w-xs cursor-pointer"
            value=""
            onChange={(event) => {
              if (event.target.value) add(event.target.value);
              event.target.value = '';
            }}
          >
            <option value="">Add from list…</option>
            {options
              .filter((option) => !selected.has(option.value))
              .map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
          </select>
        ) : null}
        <form
          className="flex flex-1 flex-wrap gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            add(entry);
            setEntry('');
          }}
        >
          <input
            className="input max-w-[16rem] font-mono text-xs"
            value={entry}
            onChange={(event) => setEntry(event.target.value)}
            placeholder={placeholder}
            aria-label={idLabel}
          />
          <button type="submit" className="btn-secondary" disabled={!entry.trim()}>Add</button>
        </form>
      </div>
    </div>
  );
}

export function AccessClient({ guildId, roles, initialRoleIds, initialUserIds }) {
  const router = useRouter();
  const { toast } = useToast();
  const [roleIds, setRoleIds] = useState(initialRoleIds || []);
  const [userIds, setUserIds] = useState(initialUserIds || []);
  const [saving, setSaving] = useState(false);

  const dirty = JSON.stringify(roleIds) !== JSON.stringify(initialRoleIds || [])
    || JSON.stringify(userIds) !== JSON.stringify(initialUserIds || []);

  async function save() {
    setSaving(true);
    try {
      const response = await fetch(`/api/guilds/${guildId}/permissions`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ adminRoleIds: roleIds, adminUserIds: userIds }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not save dashboard access');
      toast('Dashboard access updated.');
      router.refresh();
    } catch (error) {
      toast(error.message || 'Could not save dashboard access.', 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <section className="relative overflow-hidden rounded-4xl border border-ink-200/80 bg-white p-5 shadow-card sm:p-6">
        <div className="pointer-events-none absolute -right-16 -top-20 h-48 w-48 rounded-full bg-brand-100/60 blur-3xl" />
        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-4">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand-50 text-brand-600 ring-1 ring-brand-100">
              <IconShield className="h-5 w-5" />
            </span>
            <div>
              <p className="section-title text-brand-600">Permissions</p>
              <h1 className="page-title mt-1">Dashboard access</h1>
              <p className="page-subtitle">
                By default, only members with <span className="font-semibold text-ink-700">Manage Server</span> or
                {' '}<span className="font-semibold text-ink-700">Administrator</span> can change Orbit settings.
                Grant extra access here without giving out Discord permissions.
              </p>
            </div>
          </div>
          <span className="badge-success">
            <IconLock className="h-3 w-3" />
            Manage Server always allowed
          </span>
        </div>

        <div className="relative mt-6 space-y-3">
          <MultiList
            title="Admin roles"
            description="Members with any of these roles can open and edit this dashboard."
            values={roleIds}
            onChange={setRoleIds}
            options={roles.map((role) => ({ value: role.id, label: `@ ${role.name}` }))}
            placeholder="Role ID"
            idLabel="Add admin role"
            icon={IconShield}
          />

          <MultiList
            title="Admin users"
            description="Individual members who can edit this dashboard. Useful for a single trusted helper."
            values={userIds}
            onChange={setUserIds}
            options={[]}
            placeholder="User ID"
            idLabel="Add admin user"
            icon={IconUsers}
          />
        </div>

        <div className="relative mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-ink-200/70 pt-4">
          <p className={`flex items-center gap-1.5 text-[11px] ${dirty ? 'text-amber-600' : 'text-ink-400'}`}>
            {dirty ? <IconInfo className="h-3.5 w-3.5" /> : <IconCheck className="h-3.5 w-3.5" />}
            {dirty ? 'Unsaved changes' : 'Access list saved'}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="btn-secondary"
              disabled={!dirty || saving}
              onClick={() => { setRoleIds(initialRoleIds || []); setUserIds(initialUserIds || []); }}
            >
              Reset
            </button>
            <button type="button" className="btn-primary min-w-[7.5rem]" disabled={!dirty || saving} onClick={save}>
              {saving ? 'Saving…' : dirty ? 'Save access' : 'Saved'}
            </button>
          </div>
        </div>
      </section>

      <section className="card p-5 text-sm leading-relaxed text-ink-500">
        <p className="flex items-center gap-2 font-semibold text-ink-700">
          <IconInfo className="h-4 w-4 text-brand-500" />
          How it works
        </p>
        <ul className="mt-2.5 list-disc space-y-1.5 pl-5">
          <li>Role and user IDs are checked live against Discord using the bot token.</li>
          <li>Members matching an entry can configure every feature in this server.</li>
          <li>Nothing here changes Discord permissions — it only unlocks the Orbit dashboard.</li>
        </ul>
      </section>
    </div>
  );
}
