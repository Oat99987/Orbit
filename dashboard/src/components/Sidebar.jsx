'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Logo } from '@/components/Brand.jsx';
import { IconClose, IconGrid, IconMenu, IconArrowLeft } from '@/components/Icons.jsx';

function NavLink({ href, active, icon, label, badge }) {
  const isTextIcon = typeof icon === 'string' && icon.length <= 3;
  return (
    <Link
      href={href}
      className={`sidebar-link relative ${active ? 'sidebar-link-active' : ''}`}
      aria-current={active ? 'page' : undefined}
    >
      <span className={`flex w-5 shrink-0 items-center justify-center text-center text-base leading-none ${active ? 'text-brand-500' : ''}`} aria-hidden="true">
        {isTextIcon ? icon : <span className="opacity-80">{icon}</span>}
      </span>
      <span className="flex-1 truncate">{label}</span>
      {badge != null ? <span className="badge-muted px-1.5 py-0.5 text-[10px]">{badge}</span> : null}
    </Link>
  );
}

export function Sidebar({ guildId, categories, features, enabledCount }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const base = `/dashboard/${guildId}`;

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    document.body.style.overflow = open ? 'hidden' : '';
    return () => { document.body.style.overflow = ''; };
  }, [open]);

  const isOverview = pathname === base;
  const featureList = (categoryKey) => features.filter((feature) => feature.category === categoryKey);
  const percent = features.length ? Math.round((enabledCount / features.length) * 100) : 0;

  const nav = (
    <div className="flex h-full flex-col bg-white/80 backdrop-blur-xl">
      <div className="flex h-16 shrink-0 items-center justify-between border-b border-ink-200/70 px-5">
        <Link href="/servers" aria-label="Back to server list">
          <Logo size={34} withText subtitle />
        </Link>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="btn-ghost px-2 lg:hidden"
          aria-label="Close navigation"
        >
          <IconClose className="h-5 w-5" />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4 pt-4">
        <div className="px-2">
          <NavLink href={base} active={isOverview} icon={<IconGrid className="h-[18px] w-[18px]" />} label="Overview" />
        </div>

        <div className="mt-1.5 px-2">
          <NavLink
            href={`${base}/clan`}
            active={pathname === `${base}/clan`}
            icon="🛡️"
            label="Clans"
          />
        </div>

        {categories.map((category) => {
          const list = featureList(category.key);
          if (!list.length) return null;
          return (
            <div key={category.key} className="mt-5">
              <p className="section-title px-3 pb-1.5 pt-1">{category.name}</p>
              <div className="space-y-0.5">
                {list.map((feature) => (
                  <NavLink
                    key={feature.key}
                    href={`${base}/f/${feature.key}`}
                    active={pathname === `${base}/f/${feature.key}`}
                    icon={feature.icon}
                    label={feature.name}
                    badge={feature.enabled ? null : 'off'}
                  />
                ))}
              </div>
            </div>
          );
        })}

        <div className="mt-5">
          <p className="section-title px-3 pb-1.5 pt-1">Server</p>
          <div className="space-y-0.5">
            <NavLink href={`${base}/commands`} active={pathname === `${base}/commands`} icon="⌘" label="Commands" />
            <NavLink href={`${base}/stats`} active={pathname === `${base}/stats`} icon="▥" label="Statistics" />
            <NavLink href={`${base}/access`} active={pathname === `${base}/access`} icon="◇" label="Dashboard access" />
            <NavLink href={`${base}/data`} active={pathname === `${base}/data`} icon="▤" label="Data & privacy" />
          </div>
        </div>

        <Link href="/servers" className="sidebar-link mt-5 text-ink-400 hover:text-brand-700">
          <IconArrowLeft className="h-4 w-4" />
          <span className="flex-1">All servers</span>
        </Link>
      </div>

      <div className="shrink-0 border-t border-ink-200/70 p-3">
        <div className="rounded-2xl border border-brand-100 bg-gradient-to-br from-brand-50 to-white p-3.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-ink-700">Features on</span>
            <span className="badge-brand">{enabledCount}/{features.length}</span>
          </div>
          <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-brand-100/80">
            <div className="h-full rounded-full bg-brand-gradient transition-all" style={{ width: `${percent}%` }} />
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-ink-500">Toggles apply instantly for everyone in this server.</p>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed bottom-5 left-5 z-30 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-gradient text-white shadow-glow lg:hidden"
        aria-label="Open navigation"
      >
        <IconMenu className="h-5 w-5" />
      </button>

      {open ? (
        <button
          type="button"
          aria-label="Close navigation overlay"
          className="fixed inset-0 z-40 bg-ink-900/40 backdrop-blur-sm lg:hidden"
          onClick={() => setOpen(false)}
        />
      ) : null}

      <aside
        className={`fixed inset-y-0 left-0 z-50 w-72 border-r border-ink-200/80 shadow-xl transition-transform duration-200 lg:translate-x-0 lg:shadow-none ${
          open ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {nav}
      </aside>
    </>
  );
}
