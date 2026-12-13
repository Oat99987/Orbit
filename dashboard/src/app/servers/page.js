import Link from 'next/link';
import { requireViewer, manageableGuilds } from '@/lib/auth.js';
import { fetchBotGuildIds } from '@/lib/discord.js';
import { discordAvatarUrl, discordGuildIconUrl, initials } from '@/lib/format.js';
import { Logo } from '@/components/Brand.jsx';
import { IconArrowRight, IconRefresh, IconLogout, IconExternal, IconUsers } from '@/components/Icons.jsx';

export const metadata = { title: 'Choose a server' };

function inviteUrl(guildId) {
  const clientId = process.env.DISCORD_CLIENT_ID || '';
  const params = new URLSearchParams({
    client_id: clientId,
    permissions: '8',
    scope: 'bot applications.commands',
    guild_id: guildId,
  });
  return `https://discord.com/api/oauth2/authorize?${params.toString()}`;
}

export default async function ServersPage({ searchParams }) {
  const viewer = await requireViewer();
  const params = await searchParams;
  const guilds = manageableGuilds(viewer);
  const botGuildIds = await fetchBotGuildIds();
  const avatar = discordAvatarUrl(viewer.user, 128);
  const installed = botGuildIds ? guilds.filter((g) => botGuildIds.has(g.id)).length : guilds.length;

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 glass-header">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-5 sm:px-6">
          <Link href="/servers" aria-label="Orbit servers">
            <Logo size={36} withText subtitle />
          </Link>
          <div className="flex items-center gap-2.5">
            <span className="hidden items-center gap-2.5 rounded-full border border-ink-200 bg-white px-2 py-1.5 pr-3 shadow-sm sm:flex">
              {avatar ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={avatar} alt="" className="h-7 w-7 rounded-full ring-2 ring-brand-100" />
              ) : (
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-brand-100 text-xs font-semibold text-brand-700">
                  {initials(viewer.user.globalName || viewer.user.username)}
                </span>
              )}
              <span className="max-w-[10rem] truncate text-sm font-medium text-ink-700">
                {viewer.user.globalName || viewer.user.username}
              </span>
            </span>
            <form action="/api/auth/logout" method="post">
              <button type="submit" className="btn-ghost px-3 text-sm">
                <IconLogout className="h-4 w-4" />
                <span className="hidden sm:inline">Sign out</span>
              </button>
            </form>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-5 py-8 sm:px-6 sm:py-10">
        {params?.denied ? (
          <div className="mb-6 flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm leading-relaxed text-rose-700">
            <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-rose-100 text-xs font-bold">!</span>
            <span>You do not have permission to manage that server. Ask an admin to grant you Manage Server or an Orbit admin role.</span>
          </div>
        ) : null}

        <section className="relative overflow-hidden rounded-5xl bg-night-gradient p-6 text-white shadow-pop sm:p-8">
          <div className="absolute inset-0 grid-fade opacity-50" />
          <div className="absolute -right-16 -top-16 h-56 w-56 rounded-full bg-brand-400/20 blur-3xl" />
          <div className="relative flex flex-wrap items-end justify-between gap-6">
            <div>
              <p className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-brand-100">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_10px_2px_rgba(52,211,153,0.6)]" />
                Connected as {viewer.user.globalName || viewer.user.username}
              </p>
              <h1 className="mt-4 text-3xl font-bold tracking-tight sm:text-4xl">Pick a server to configure</h1>
              <p className="mt-3 max-w-xl text-sm leading-relaxed text-slate-300">
                Showing servers where you have <span className="font-semibold text-white">Manage Server</span>.
                Changes you make in the dashboard reach the bot within seconds.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <div className="rounded-2xl border border-white/10 bg-white/10 px-4 py-3 backdrop-blur">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Manageable</p>
                <p className="mt-0.5 text-2xl font-bold">{guilds.length}</p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/10 px-4 py-3 backdrop-blur">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Orbit installed</p>
                <p className="mt-0.5 text-2xl font-bold text-brand-200">{installed}</p>
              </div>
              <a href="/api/auth/login" className="btn-secondary self-end border-white/20 bg-white/10 text-white hover:bg-white/20 hover:text-white">
                <IconRefresh className="h-4 w-4" />
                Refresh
              </a>
            </div>
          </div>
        </section>

        {guilds.length === 0 ? (
          <div className="card mt-8 flex flex-col items-center justify-center gap-3 p-12 text-center sm:p-16">
            <span className="flex h-16 w-16 items-center justify-center rounded-3xl bg-brand-50 text-brand-500 ring-1 ring-brand-100">
              <IconUsers className="h-8 w-8" />
            </span>
            <h2 className="text-xl font-semibold text-ink-900">No manageable servers yet</h2>
            <p className="max-w-md text-sm leading-relaxed text-ink-500">
              You need <span className="font-medium text-ink-700">Manage Server</span> on a Discord server to configure Orbit.
              Create a server or ask an admin for permission, then refresh this page.
            </p>
            <a href="/api/auth/login" className="btn-primary mt-2">
              <IconRefresh className="h-4 w-4" />
              Refresh server list
            </a>
          </div>
        ) : (
          <div className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {guilds.map((guild) => {
              const icon = discordGuildIconUrl(guild, 128);
              const botPresent = botGuildIds === null ? true : botGuildIds.has(guild.id);
              return (
                <article key={guild.id} className="card card-hover group relative flex flex-col overflow-hidden p-5">
                  <div className="absolute -right-10 -top-10 h-28 w-28 rounded-full bg-brand-100/60 opacity-0 blur-2xl transition duration-300 group-hover:opacity-100" />
                  <div className="relative flex items-start gap-4">
                    {icon ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={icon} alt="" className="h-14 w-14 rounded-2xl object-cover shadow-sm ring-1 ring-ink-200/70" />
                    ) : (
                      <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-100 to-brand-200 text-base font-bold text-brand-700 ring-1 ring-brand-200/60">
                        {initials(guild.name)}
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <h2 className="truncate text-base font-semibold text-ink-900" title={guild.name}>{guild.name}</h2>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        {guild.owner ? <span className="badge-brand">Owner</span> : <span className="badge-muted">Manage Server</span>}
                        {botPresent ? (
                          <span className="badge-success">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                            Orbit installed
                          </span>
                        ) : (
                          <span className="badge-muted">Not installed</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="relative mt-6">
                    {botPresent ? (
                      <Link href={`/dashboard/${guild.id}`} className="btn-primary w-full justify-between">
                        <span>Open dashboard</span>
                        <IconArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                      </Link>
                    ) : (
                      <a href={inviteUrl(guild.id)} target="_blank" rel="noreferrer" className="btn-secondary w-full justify-between">
                        <span>Add Orbit to server</span>
                        <IconExternal className="h-4 w-4" />
                      </a>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}

        <p className="mt-10 text-center text-xs text-ink-400">
          Missing a server? You may need to re-authorize after joining it — use <span className="font-medium text-ink-600">Refresh</span> above.
        </p>
      </main>
    </div>
  );
}
