'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Toggle } from '@/components/Toggle.jsx';
import { useToast } from '@/components/ToastProvider.jsx';
import {
  IconArrowRight,
  IconBolt,
  IconCommand,
  IconLayers,
  IconSearch,
  IconSpark,
  IconSliders,
} from '@/components/Icons.jsx';
import { OrbitMark } from '@/components/Brand.jsx';

function StatCard({ label, value, hint, icon: Icon, tone = 'brand' }) {
  const tones = {
    brand: 'bg-brand-50 text-brand-600 ring-brand-100',
    emerald: 'bg-emerald-50 text-emerald-600 ring-emerald-100',
    violet: 'bg-violet-50 text-violet-600 ring-violet-100',
  };
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.06] p-4 backdrop-blur">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">{label}</p>
        <span className={`flex h-8 w-8 items-center justify-center rounded-xl ring-1 ${tones[tone]}`}>
          <Icon className="h-4 w-4" />
        </span>
      </div>
      <p className="mt-2 text-[26px] font-bold leading-none tracking-tight text-white">{value}</p>
      {hint ? <p className="mt-1.5 text-[11px] text-slate-400">{hint}</p> : null}
    </div>
  );
}

export function OverviewClient({ guildId, serverName, categories, features, initialQuery = '' }) {
  const [query, setQuery] = useState(initialQuery);
  const [flags, setFlags] = useState(() => Object.fromEntries(features.map((f) => [f.key, f.enabled])));
  const [saving, setSaving] = useState(() => new Set());
  const { toast } = useToast();
  const base = `/dashboard/${guildId}`;

  const enabledCount = features.filter((feature) => flags[feature.key]).length;
  const commandCount = features.reduce((sum, f) => sum + (f.commands?.length || 0), 0);
  const settingCount = features.reduce((sum, f) => sum + (f.settingsCount || 0), 0);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return features;
    return features.filter((feature) => {
      const haystack = [
        feature.name,
        feature.description,
        feature.key,
        ...(feature.commands || []),
      ].join(' ').toLowerCase();
      return haystack.includes(needle);
    });
  }, [features, query]);

  async function toggle(feature, next) {
    setFlags((current) => ({ ...current, [feature.key]: next }));
    setSaving((current) => new Set(current).add(feature.key));
    try {
      const response = await fetch(`/api/guilds/${guildId}/features/${feature.key}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: next }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not save the toggle');
      toast(`${feature.name} ${next ? 'enabled' : 'disabled'}.`);
    } catch (error) {
      setFlags((current) => ({ ...current, [feature.key]: !next }));
      toast(error.message || 'Could not save the toggle.', 'error');
    } finally {
      setSaving((current) => {
        const nextSet = new Set(current);
        nextSet.delete(feature.key);
        return nextSet;
      });
    }
  }

  return (
    <div>
      {/* Hero */}
      <section className="relative overflow-hidden rounded-5xl bg-night-gradient p-6 text-white shadow-pop sm:p-8">
        <div className="absolute inset-0 grid-fade opacity-60" />
        <div className="absolute -right-24 -top-24 h-64 w-64 rounded-full bg-brand-400/20 blur-3xl" />
        <OrbitMark className="absolute -right-8 top-1/2 hidden h-56 w-56 -translate-y-1/2 opacity-60 lg:block" />

        <div className="relative flex flex-wrap items-start justify-between gap-5">
          <div className="min-w-0 max-w-2xl">
            <p className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-brand-100 backdrop-blur">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
              </span>
              Live configuration
            </p>
            <h1 className="mt-4 truncate text-3xl font-bold tracking-tight sm:text-[38px]" title={serverName}>
              {serverName}
            </h1>
            <p className="mt-2.5 max-w-xl text-sm leading-relaxed text-slate-300">
              Every module is independently toggleable. Flip a switch and it applies for this server — no restart required.
            </p>
            <div className="mt-5 flex flex-wrap gap-2.5">
              <Link href={`${base}/commands`} className="btn-secondary border-white/20 bg-white/10 text-white hover:bg-white/20 hover:text-white">
                <IconCommand className="h-4 w-4" />
                Browse commands
              </Link>
              <Link href={`${base}/stats`} className="btn-ghost text-slate-300 hover:bg-white/10 hover:text-white">
                View statistics
                <IconArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
        </div>

        <div className="relative mt-7 grid gap-3 sm:grid-cols-3">
          <StatCard label="Features enabled" value={`${enabledCount}`} hint={`of ${features.length} modules available`} icon={IconBolt} />
          <StatCard label="Slash commands" value={commandCount} hint="across all modules" icon={IconCommand} tone="emerald" />
          <StatCard label="Settings exposed" value={settingCount} hint="editable from this dashboard" icon={IconSliders} tone="violet" />
        </div>
      </section>

      {/* Feature toolbar */}
      <div className="mt-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <IconLayers className="h-4 w-4 text-brand-500" />
            <h2 className="text-lg font-bold tracking-tight text-ink-900">Features</h2>
            <span className="badge-brand">{enabledCount}/{features.length} on</span>
          </div>
          <p className="mt-1 text-sm text-ink-500">
            {query.trim()
              ? `${filtered.length} matching feature${filtered.length === 1 ? '' : 's'}`
              : 'Grouped by category. Configure to fine-tune behaviour.'}
          </p>
        </div>
        <div className="relative w-full sm:w-80">
          <IconSearch className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search features or commands"
            className="input pl-9"
            aria-label="Search features"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md px-2 py-1 text-xs font-medium text-ink-400 hover:bg-ink-100 hover:text-ink-700"
            >
              Clear
            </button>
          ) : null}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="card mt-6 flex flex-col items-center gap-3 p-12 text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-3xl bg-brand-50 text-brand-500 ring-1 ring-brand-100">
            <IconSearch className="h-6 w-6" />
          </span>
          <p className="font-semibold text-ink-800">No features match “{query}”</p>
          <p className="max-w-sm text-sm text-ink-500">Try a different word, or clear the search to see every module.</p>
          <button type="button" onClick={() => setQuery('')} className="btn-secondary mt-1">Clear search</button>
        </div>
      ) : (
        <div className="mt-7 space-y-9">
          {categories.map((category) => {
            const list = filtered.filter((feature) => feature.category === category.key);
            if (!list.length) return null;
            return (
              <section key={category.key}>
                <div className="flex items-center gap-2.5">
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-white text-sm shadow-sm ring-1 ring-ink-200/70" aria-hidden="true">
                    {category.icon}
                  </span>
                  <h3 className="text-sm font-bold tracking-tight text-ink-800">{category.name}</h3>
                  <span className="badge-muted">{list.length}</span>
                  <span className="h-px flex-1 bg-gradient-to-r from-ink-200/80 to-transparent" />
                </div>
                <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {list.map((feature) => {
                    const enabled = Boolean(flags[feature.key]);
                    return (
                      <article
                        key={feature.key}
                        className={`card card-hover group relative flex flex-col overflow-hidden p-4 ${
                          enabled ? '' : 'bg-ink-50/70 shadow-none'
                        }`}
                      >
                        {enabled ? <span className="absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-brand-400/0 via-brand-400/60 to-brand-400/0" /> : null}
                        <div className="flex items-start gap-3">
                          <span
                            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-lg transition ${
                              enabled
                                ? 'bg-brand-50 ring-1 ring-brand-100'
                                : 'bg-ink-100 grayscale'
                            }`}
                            aria-hidden="true"
                          >
                            {feature.icon}
                          </span>
                          <div className="min-w-0 flex-1">
                            <h4 className="truncate text-sm font-semibold text-ink-900" title={feature.name}>{feature.name}</h4>
                            <p className="mt-0.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide">
                              <span className={`h-1.5 w-1.5 rounded-full ${enabled ? 'bg-emerald-400' : 'bg-ink-300'}`} />
                              <span className={enabled ? 'text-emerald-600' : 'text-ink-400'}>{enabled ? 'Enabled' : 'Disabled'}</span>
                            </p>
                          </div>
                          <Toggle
                            checked={enabled}
                            disabled={saving.has(feature.key)}
                            onChange={(next) => toggle(feature, next)}
                            label={`${enabled ? 'Disable' : 'Enable'} ${feature.name}`}
                          />
                        </div>

                        <p className="mt-3 line-clamp-3 flex-1 text-[13px] leading-relaxed text-ink-500">{feature.description}</p>

                        <div className="mt-4 flex items-center justify-between gap-2 border-t border-ink-200/60 pt-3">
                          <span className="flex items-center gap-2 text-[11px] text-ink-400">
                            <span className="inline-flex items-center gap-1">
                              <IconSpark className="h-3.5 w-3.5" />
                              {feature.commands?.length || 0}
                            </span>
                            <span className="h-2.5 w-px bg-ink-200" />
                            <span>{feature.settingsCount} setting{feature.settingsCount === 1 ? '' : 's'}</span>
                          </span>
                          <Link
                            href={feature.key === 'clan' ? `${base}/clan` : `${base}/f/${feature.key}`}
                            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-brand-700 transition hover:bg-brand-50"
                          >
                            {feature.key === 'clan' ? 'Open' : 'Configure'}
                            <IconArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                          </Link>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
