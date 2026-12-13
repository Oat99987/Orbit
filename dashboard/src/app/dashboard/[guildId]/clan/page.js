import Link from 'next/link';
import { requireGuildAccess } from '@/lib/auth.js';
import { getStore } from '@/lib/store.js';
import { fetchGuildRoles } from '@/lib/discord.js';
import { publicClan } from '@/lib/clan.js';
import ClanDashboard from '@/components/ClanDashboard.jsx';
import { IconArrowLeft, IconCommand, IconSliders } from '@/components/Icons.jsx';

export const metadata = { title: 'Clans' };

export default async function ClanPage({ params }) {
  const { guildId } = await params;
  await requireGuildAccess(guildId);
  const store = await getStore();
  const record = store.ensure(guildId);

  const roles = await fetchGuildRoles(guildId);
  const enabled = record.features.clan !== false;
  const clan = publicClan(record.data.clan || {}, { rosterLimit: 75 });
  const settings = record.settings.clan || {};

  return (
    <div>
      <nav className="mb-5 flex flex-wrap items-center gap-2 text-xs font-medium text-ink-400">
        <Link
          href={`/dashboard/${guildId}`}
          className="inline-flex items-center gap-1 rounded-lg px-1.5 py-1 transition hover:bg-white hover:text-brand-700"
        >
          <IconArrowLeft className="h-3.5 w-3.5" />
          Overview
        </Link>
        <span aria-hidden="true" className="text-ink-300">/</span>
        <span className="font-semibold text-ink-800">Clans</span>
      </nav>

      <header className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-brand-50 text-xl ring-1 ring-brand-100" aria-hidden="true">
            🛡️
          </span>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-ink-900">Clans</h1>
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-ink-500">
              A standalone clan module: role-backed ranks, medals, streaks, wars, weekly quests, a treasury with
              perks, analytics and the full roster.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`/dashboard/${guildId}/commands`} className="btn-secondary">
            <IconCommand className="h-4 w-4" />
            Commands
          </Link>
          <Link href={`/dashboard/${guildId}/f/clan`} className="btn-secondary">
            <IconSliders className="h-4 w-4" />
            Module settings
          </Link>
        </div>
      </header>

      <ClanDashboard
        guildId={guildId}
        clan={clan}
        roles={roles}
        enabled={enabled}
        settings={settings}
      />
    </div>
  );
}
