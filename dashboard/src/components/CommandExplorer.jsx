'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useToast } from '@/components/ToastProvider.jsx';
import { IconArrowRight, IconCommand, IconCopy, IconSearch } from '@/components/Icons.jsx';

const PERMISSION_LABELS = {
  user: 'Everyone',
  staff: 'Staff',
  mod: 'Moderator',
  admin: 'Manage Server',
};

const PERMISSION_TONES = {
  user: 'badge-muted',
  staff: 'badge-brand',
  mod: 'badge-success',
  admin: 'badge-danger',
};

export function CommandExplorer({ guildId, commands, generatedAt, prefixEnabled = false, prefix = '!' }) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const { toast } = useToast();

  const categories = useMemo(
    () => [...new Set(commands.map((command) => command.category).filter(Boolean))].sort(),
    [commands],
  );

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return commands.filter((command) => {
      if (category !== 'all' && command.category !== category) return false;
      if (!needle) return true;
      return [command.name, command.description, command.usage, command.category, command.feature]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(needle);
    });
  }, [commands, category, query]);

  async function copy(name) {
    try {
      await navigator.clipboard.writeText(`/${name}`);
      toast(`Copied /${name} to your clipboard.`);
    } catch {
      toast('Your browser blocked clipboard access.', 'error');
    }
  }

  return (
    <div>
      <section className="relative overflow-hidden rounded-4xl border border-ink-200/80 bg-white p-5 shadow-card sm:p-6">
        <div className="pointer-events-none absolute -right-16 -top-20 h-48 w-48 rounded-full bg-brand-100/60 blur-3xl" />
        <div className="relative flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="section-title flex items-center gap-1.5 text-brand-600">
              <IconCommand className="h-3.5 w-3.5" />
              Command library
            </p>
            <h1 className="page-title mt-1">Commands</h1>
            <p className="page-subtitle">
              {commands.length} slash command{commands.length === 1 ? '' : 's'} available for the modules enabled on this server.
              {generatedAt ? ` Catalog generated ${new Date(generatedAt).toLocaleString('en-US')}.` : ' Start the bot once to refresh the catalog.'}
              {prefixEnabled ? ` Prefix commands use ${prefix}help.` : ' Prefix commands are disabled.'}
            </p>
          </div>
          <span className="badge-brand">{filtered.length} shown</span>
        </div>

        <div className="relative mt-5 flex flex-wrap gap-2">
          <div className="relative min-w-[13rem] flex-1">
            <IconSearch className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search commands by name or description"
              className="input pl-9"
              aria-label="Search commands"
            />
          </div>
          <select
            value={category}
            onChange={(event) => setCategory(event.target.value)}
            className="input w-auto cursor-pointer"
            aria-label="Filter by category"
          >
            <option value="all">All categories</option>
            {categories.map((entry) => <option key={entry} value={entry}>{entry}</option>)}
          </select>
        </div>
      </section>

      {filtered.length === 0 ? (
        <div className="card mt-5 flex flex-col items-center gap-3 p-12 text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-3xl bg-brand-50 text-brand-500 ring-1 ring-brand-100">
            <IconCommand className="h-6 w-6" />
          </span>
          <p className="font-semibold text-ink-800">No commands found</p>
          <p className="max-w-sm text-sm text-ink-500">Try another search term or category.</p>
        </div>
      ) : (
        <div className="mt-5 overflow-hidden rounded-3xl border border-ink-200/70 bg-white shadow-card">
          <div className="hidden grid-cols-[minmax(0,1.4fr)_minmax(0,2.2fr)_auto_auto_auto] gap-3 border-b border-ink-200/70 bg-ink-50/70 px-4 py-3 text-[10px] font-bold uppercase tracking-[0.12em] text-ink-400 md:grid">
            <span>Command</span>
            <span>Description</span>
            <span>Category</span>
            <span>Permission</span>
            <span className="text-right">Feature</span>
          </div>
          <ul className="divide-y divide-ink-200/60">
            {filtered.map((command) => (
              <li key={command.name} className="group grid gap-2 px-4 py-3.5 transition hover:bg-brand-50/25 md:grid-cols-[minmax(0,1.4fr)_minmax(0,2.2fr)_auto_auto_auto] md:items-center md:gap-3">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => copy(command.name)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-ink-50 px-2 py-1 font-mono text-xs font-semibold text-brand-700 ring-1 ring-ink-200 transition hover:bg-brand-50 hover:ring-brand-200"
                    title="Copy command"
                  >
                    /{command.name}
                    <IconCopy className="h-3 w-3 opacity-0 transition group-hover:opacity-60" />
                  </button>
                  {command.cooldown ? <span className="text-[11px] text-ink-400">{command.cooldown}s</span> : null}
                </div>
                <p className="text-[13px] leading-relaxed text-ink-600">{command.description}</p>
                <span className="badge-muted w-fit">{command.category || 'General'}</span>
                <span className={`${PERMISSION_TONES[command.permission] || 'badge-brand'} w-fit`}>
                  {PERMISSION_LABELS[command.permission] || command.permission || 'Everyone'}
                </span>
                <div className="md:text-right">
                  {command.feature ? (
                    <Link href={`/dashboard/${guildId}/f/${command.feature}`} className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline">
                      Configure
                      <IconArrowRight className="h-3 w-3" />
                    </Link>
                  ) : (
                    <span className="text-xs text-ink-400">Always on</span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
