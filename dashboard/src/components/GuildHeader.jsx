'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { initials } from '@/lib/format.js';
import { IconChevron, IconLogout, IconSearch, IconArrowLeft } from '@/components/Icons.jsx';

export function GuildHeader({ guildId, currentGuild, guilds, user }) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const searchRef = useRef(null);
  const switcherRef = useRef(null);
  const base = `/dashboard/${guildId}`;

  useEffect(() => {
    function onKey(event) {
      if (event.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) {
        event.preventDefault();
        searchRef.current?.focus();
      }
      if (event.key === 'Escape') setSwitcherOpen(false);
    }
    function onClick(event) {
      if (switcherRef.current && !switcherRef.current.contains(event.target)) setSwitcherOpen(false);
    }
    window.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClick);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onClick);
    };
  }, []);

  function submitSearch(event) {
    event.preventDefault();
    const value = query.trim();
    router.push(value ? `${base}?q=${encodeURIComponent(value)}` : base);
  }

  return (
    <header className="sticky top-0 z-20 glass-header">
      <div className="flex h-16 items-center gap-3 px-4 sm:px-6 lg:px-8">
        <div className="relative min-w-0" ref={switcherRef}>
          <button
            type="button"
            onClick={() => setSwitcherOpen((value) => !value)}
            aria-label="Switch server"
            aria-expanded={switcherOpen}
            className="flex max-w-[13rem] items-center gap-2.5 rounded-xl border border-ink-200 bg-white px-2 py-1.5 text-left shadow-sm transition hover:border-brand-200 hover:bg-brand-50/40 sm:max-w-xs"
          >
            {currentGuild.iconUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={currentGuild.iconUrl} alt="" className="h-8 w-8 shrink-0 rounded-xl object-cover" />
            ) : (
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-brand-100 text-xs font-bold text-brand-700">
                {initials(currentGuild.name)}
              </span>
            )}
            <span className="min-w-0 flex-1">
              <span className="block text-[10px] font-semibold uppercase tracking-wide text-ink-400">Current server</span>
              <span className="block truncate text-sm font-semibold text-ink-800">{currentGuild.name}</span>
            </span>
            <IconChevron className={`h-4 w-4 shrink-0 text-ink-400 transition ${switcherOpen ? 'rotate-180' : ''}`} />
          </button>

          {switcherOpen ? (
            <div className="absolute left-0 top-[calc(100%+8px)] z-30 w-72 animate-fade-up overflow-hidden rounded-2xl border border-ink-200 bg-white p-1.5 shadow-pop">
              <p className="section-title px-2.5 py-2">Your servers</p>
              <div className="max-h-72 space-y-0.5 overflow-y-auto">
                {guilds.map((guild) => (
                  <button
                    key={guild.id}
                    type="button"
                    onClick={() => {
                      setSwitcherOpen(false);
                      router.push(`/dashboard/${guild.id}`);
                    }}
                    className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm transition hover:bg-brand-50 ${
                      guild.id === guildId ? 'bg-brand-50/80 font-semibold text-brand-700' : 'text-ink-700'
                    }`}
                  >
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-ink-100 text-[10px] font-bold text-ink-600">
                      {initials(guild.name)}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{guild.name}</span>
                    {guild.id === guildId ? <span className="h-1.5 w-1.5 rounded-full bg-brand-500" /> : null}
                  </button>
                ))}
              </div>
              <div className="mt-1 border-t border-ink-200/70 pt-1">
                <Link href="/servers" className="flex items-center gap-2 rounded-xl px-2.5 py-2 text-sm font-medium text-ink-500 transition hover:bg-ink-50 hover:text-brand-700">
                  <IconArrowLeft className="h-4 w-4" />
                  All servers
                </Link>
              </div>
            </div>
          ) : null}
        </div>

        <form onSubmit={submitSearch} className="ml-auto hidden min-w-0 flex-1 justify-end md:flex" role="search">
          <div className="relative w-full max-w-xs">
            <IconSearch className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
            <input
              ref={searchRef}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search features…"
              className="input py-2 pl-9 pr-10"
              aria-label="Search features"
            />
            <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2">
              <kbd className="kbd">/</kbd>
            </span>
          </div>
        </form>

        <div className="flex items-center gap-1.5 md:ml-2">
          <div className="hidden items-center gap-2.5 rounded-full border border-ink-200 bg-white py-1 pl-1 pr-3 shadow-sm sm:flex">
            {user.avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={user.avatarUrl} alt="" className="h-7 w-7 rounded-full ring-2 ring-brand-100" />
            ) : (
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-brand-100 text-xs font-bold text-brand-700">
                {initials(user.name)}
              </span>
            )}
            <span className="max-w-[7.5rem] truncate text-sm font-medium text-ink-700">{user.name}</span>
          </div>
          <form action="/api/auth/logout" method="post">
            <button type="submit" className="btn-ghost px-2.5 text-sm" title="Sign out" aria-label="Sign out">
              <IconLogout className="h-[18px] w-[18px]" />
            </button>
          </form>
        </div>
      </div>
    </header>
  );
}
