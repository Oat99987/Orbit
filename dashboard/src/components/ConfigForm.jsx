'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Toggle } from '@/components/Toggle.jsx';
import { PreviewPanel } from '@/components/previews.jsx';
import { useToast } from '@/components/ToastProvider.jsx';
import { IconCheck, IconInfo, IconRefresh, IconSpark } from '@/components/Icons.jsx';

function clone(value) {
  return JSON.parse(JSON.stringify(value ?? {}));
}

function validHex(value) {
  return /^#([0-9a-f]{6})$/i.test(String(value || '')) ? value : '#22D3EE';
}

function FieldHelp({ children }) {
  if (!children) return null;
  return <p className="help">{children}</p>;
}

function MultiField({ field, values, options, onChange }) {
  const [query, setQuery] = useState('');
  const selected = new Set(Array.isArray(values) ? values : []);

  if (!options.length) {
    return (
      <div>
        <input
          className="input font-mono text-xs"
          value={(values || []).join(', ')}
          onChange={(event) => onChange(event.target.value.split(/[,\s]+/).map((v) => v.trim()).filter(Boolean))}
          placeholder="Comma-separated IDs"
        />
        <FieldHelp>{field.help || 'Add DISCORD_TOKEN to the dashboard to pick from a list. IDs still work.'}</FieldHelp>
      </div>
    );
  }

  const filtered = query
    ? options.filter((option) => option.label.toLowerCase().includes(query.toLowerCase()))
    : options;

  function toggle(value) {
    const next = new Set(selected);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    onChange([...next]);
  }

  return (
    <div>
      {options.length > 10 ? (
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Filter…"
          className="input mb-2 py-1.5 text-xs"
        />
      ) : null}
      <div className="max-h-52 space-y-1 overflow-y-auto rounded-xl border border-ink-200 bg-white p-2 shadow-sm">
        {filtered.length === 0 ? <p className="px-2 py-1 text-xs text-ink-400">No matches.</p> : null}
        {filtered.map((option) => (
          <label key={option.value} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-brand-50/60">
            <input
              type="checkbox"
              checked={selected.has(option.value)}
              onChange={() => toggle(option.value)}
              className="h-4 w-4 rounded border-ink-300 text-brand-500 focus:ring-brand-300"
            />
            <span className="truncate text-ink-700">{option.label}</span>
          </label>
        ))}
      </div>
      <FieldHelp>{field.help || `${selected.size} selected`}</FieldHelp>
    </div>
  );
}

function Field({ field, value, values, onChange, channels, roles }) {
  if (field.type === 'boolean') {
    return (
      <div className="flex items-start justify-between gap-4 rounded-2xl border border-ink-200/70 bg-ink-50/40 px-4 py-3.5">
        <div>
          <p className="label">{field.label}</p>
          {field.help ? <p className="help mt-0.5">{field.help}</p> : null}
        </div>
        <Toggle checked={Boolean(value)} onChange={(next) => onChange(next)} label={field.label} />
      </div>
    );
  }

  return (
    <div>
      <label className="label" htmlFor={`field-${field.key}`}>{field.label}</label>
      <div className="mt-1.5">
        {field.type === 'textarea' ? (
          <textarea
            id={`field-${field.key}`}
            rows={3}
            className="input resize-y"
            value={value ?? ''}
            onChange={(event) => onChange(event.target.value)}
          />
        ) : field.type === 'number' ? (
          <input
            id={`field-${field.key}`}
            type="number"
            className="input max-w-[12rem]"
            value={value ?? ''}
            min={field.min}
            max={field.max}
            step={field.step ?? 1}
            onChange={(event) => onChange(event.target.value === '' ? '' : Number(event.target.value))}
          />
        ) : field.type === 'color' ? (
          <div className="flex gap-2">
            <input
              type="color"
              aria-label={`${field.label} colour picker`}
              value={validHex(value)}
              onChange={(event) => onChange(event.target.value)}
              className="h-10 w-12 shrink-0 cursor-pointer rounded-xl border border-ink-200 bg-white p-1 shadow-sm"
            />
            <input
              id={`field-${field.key}`}
              className="input max-w-[10rem] font-mono text-xs uppercase"
              value={value ?? ''}
              onChange={(event) => onChange(event.target.value)}
              placeholder="#22D3EE"
            />
          </div>
        ) : field.type === 'select' ? (
          <select
            id={`field-${field.key}`}
            className="input max-w-sm cursor-pointer"
            value={value ?? ''}
            onChange={(event) => onChange(event.target.value)}
          >
            {(field.options || []).map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        ) : field.type === 'channel' ? (
          channels.length ? (
            <select
              id={`field-${field.key}`}
              className="input max-w-sm cursor-pointer"
              value={value ?? ''}
              onChange={(event) => onChange(event.target.value || null)}
            >
              <option value="">None</option>
              {channels.map((channel) => (
                <option key={channel.id} value={channel.id}>
                  {channel.type === 4 ? '▸' : channel.type === 2 ? '◉' : '#'} {channel.name} — {channel.typeLabel}
                </option>
              ))}
            </select>
          ) : (
            <input
              id={`field-${field.key}`}
              className="input max-w-sm font-mono text-xs"
              value={value ?? ''}
              onChange={(event) => onChange(event.target.value || null)}
              placeholder="Channel ID"
            />
          )
        ) : field.type === 'role' ? (
          roles.length ? (
            <select
              id={`field-${field.key}`}
              className="input max-w-sm cursor-pointer"
              value={value ?? ''}
              onChange={(event) => onChange(event.target.value || null)}
            >
              <option value="">None</option>
              {roles.map((role) => (
                <option key={role.id} value={role.id}>@ {role.name}</option>
              ))}
            </select>
          ) : (
            <input
              id={`field-${field.key}`}
              className="input max-w-sm font-mono text-xs"
              value={value ?? ''}
              onChange={(event) => onChange(event.target.value || null)}
              placeholder="Role ID"
            />
          )
        ) : field.type === 'roles' ? (
          <MultiField
            field={field}
            values={value || []}
            options={roles.map((role) => ({ value: role.id, label: `@ ${role.name}` }))}
            onChange={onChange}
          />
        ) : field.type === 'channels' ? (
          <MultiField
            field={field}
            values={value || []}
            options={channels.map((channel) => ({
              value: channel.id,
              label: `${channel.type === 4 ? '▸' : channel.type === 2 ? '◉' : '#'} ${channel.name}`,
            }))}
            onChange={onChange}
          />
        ) : (
          <input
            id={`field-${field.key}`}
            className="input"
            value={value ?? ''}
            maxLength={field.maxLength}
            onChange={(event) => onChange(event.target.value)}
          />
        )}
      </div>
      {field.help && field.type !== 'roles' && field.type !== 'channels' ? <FieldHelp>{field.help}</FieldHelp> : null}
    </div>
  );
}

export function ConfigForm({
  guildId,
  feature,
  initialEnabled,
  initialSettings,
  defaults,
  defaultEnabled,
  channels = [],
  roles = [],
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [enabled, setEnabled] = useState(Boolean(initialEnabled));
  const [values, setValues] = useState(() => clone(initialSettings));
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  const showPreview = ['welcome', 'goodbye', 'border', 'levels', 'embeds', 'infoChannel'].includes(feature.key);
  const previewValues = useMemo(() => ({ ...values }), [values]);
  const hasSettings = feature.settings.length > 0;

  useEffect(() => {
    if (!dirty) return undefined;
    function warn(event) {
      event.preventDefault();
      event.returnValue = '';
    }
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  function update(key, value) {
    setValues((current) => ({ ...current, [key]: value }));
    setDirty(true);
  }

  function resetDefaults() {
    setValues(clone(defaults));
    setEnabled(Boolean(defaultEnabled));
    setDirty(true);
    toast('Defaults restored. Save to apply them.', 'info');
  }

  async function save() {
    setSaving(true);
    try {
      const response = await fetch(`/api/guilds/${guildId}/features/${feature.key}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled, settings: values }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not save settings');
      setDirty(false);
      toast(`${feature.name} saved.`);
      router.refresh();
    } catch (error) {
      toast(error.message || 'Could not save settings.', 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className={dirty ? 'pb-20' : ''}>
      <section className="relative overflow-hidden rounded-4xl border border-ink-200/80 bg-white p-5 shadow-card sm:p-6">
        <div className="pointer-events-none absolute -right-16 -top-16 h-40 w-40 rounded-full bg-brand-100/60 blur-2xl" />
        <div className="relative flex flex-wrap items-start gap-4">
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-brand-50 text-2xl ring-1 ring-brand-100" aria-hidden="true">
            {feature.icon}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-brand-600">{feature.category}</p>
            <h1 className="mt-0.5 text-2xl font-bold tracking-tight text-ink-900">{feature.name}</h1>
            <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-ink-500">{feature.description}</p>
          </div>
          <div className={`flex items-center gap-3 rounded-2xl border px-3.5 py-2.5 shadow-sm ${enabled ? 'border-emerald-200 bg-emerald-50/50' : 'border-ink-200 bg-ink-50'}`}>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-ink-400">Module</p>
              <p className={`text-xs font-semibold ${enabled ? 'text-emerald-700' : 'text-ink-500'}`}>{enabled ? 'Enabled' : 'Disabled'}</p>
            </div>
            <Toggle
              checked={enabled}
              onChange={(next) => { setEnabled(next); setDirty(true); }}
              label={`Enable ${feature.name}`}
            />
          </div>
        </div>
      </section>

      <div className={`mt-5 grid items-start gap-5 ${showPreview ? 'lg:grid-cols-[minmax(0,1fr)_360px]' : ''}`}>
        <div className="card overflow-hidden">
          <div className="flex items-center justify-between gap-3 border-b border-ink-200/70 px-5 py-4">
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand-50 text-brand-600 ring-1 ring-brand-100">
                <IconSpark className="h-4 w-4" />
              </span>
              <h2 className="text-sm font-bold text-ink-800">Configuration</h2>
            </div>
            <span className="text-[11px] font-medium text-ink-400">{feature.settings.length} option{feature.settings.length === 1 ? '' : 's'}</span>
          </div>

          <div className="p-5">
            {!hasSettings ? (
              <div className="flex items-start gap-3 rounded-2xl border border-dashed border-ink-200 bg-ink-50/60 p-4">
                <IconInfo className="mt-0.5 h-5 w-5 shrink-0 text-ink-400" />
                <p className="text-sm leading-relaxed text-ink-500">
                  This feature has no configurable settings. Use the module toggle above to enable or disable it.
                </p>
              </div>
            ) : (
              <div className="space-y-5">
                {feature.settings.map((field) => (
                  <Field
                    key={field.key}
                    field={field}
                    value={values[field.key]}
                    values={values}
                    onChange={(next) => update(field.key, next)}
                    channels={channels}
                    roles={roles}
                  />
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-ink-200/70 bg-ink-50/40 px-5 py-4">
            <p className="flex items-center gap-1.5 text-[11px] text-ink-400">
              <IconInfo className="h-3.5 w-3.5" />
              {dirty ? 'Unsaved changes pending' : 'All changes saved'}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="btn-secondary" disabled={!dirty || saving} onClick={resetDefaults}>
                <IconRefresh className="h-4 w-4" />
                Reset
              </button>
              <button type="button" className="btn-primary min-w-[7.5rem]" disabled={!dirty || saving} onClick={save}>
                {saving ? 'Saving…' : dirty ? 'Save changes' : <><IconCheck className="h-4 w-4" /> Saved</>}
              </button>
            </div>
          </div>
        </div>

        {showPreview ? (
          <div className="space-y-3 lg:sticky lg:top-20">
            <PreviewPanel featureKey={feature.key} values={previewValues} />
            <div className="card p-4 text-xs leading-relaxed text-ink-500">
              <p className="flex items-center gap-1.5 font-semibold text-ink-700">
                <IconSpark className="h-3.5 w-3.5 text-brand-500" />
                Placeholders
              </p>
              <p className="mt-1.5">
                Use <code className="kbd">{'{user}'}</code>, <code className="kbd">{'{username}'}</code>,
                {' '}<code className="kbd">{'{server}'}</code>, <code className="kbd">{'{membercount}'}</code>
                {' '}and <code className="kbd">{'{level}'}</code> in messages.
              </p>
            </div>
          </div>
        ) : null}
      </div>

      {/* Sticky save bar */}
      {dirty ? (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-ink-200/80 bg-white/90 px-4 py-3 shadow-[0_-8px_30px_rgba(15,23,42,0.08)] backdrop-blur-xl lg:pl-72">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-amber-100 text-amber-600">
                <IconInfo className="h-4 w-4" />
              </span>
              <div>
                <p className="text-sm font-semibold text-ink-800">{feature.name} has unsaved changes</p>
                <p className="text-[11px] text-ink-400">Save to apply them for everyone in this server.</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button type="button" className="btn-ghost text-sm" onClick={resetDefaults}>Reset</button>
              <button type="button" className="btn-primary" disabled={saving} onClick={save}>
                {saving ? 'Saving…' : 'Save changes'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
