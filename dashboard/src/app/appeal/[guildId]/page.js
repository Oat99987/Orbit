import Link from 'next/link';
import { getViewer } from '@/lib/auth.js';
import { getStore } from '@/lib/store.js';
import { fetchGuildSummary } from '@/lib/discord.js';
import AppealPortal from '@/components/AppealPortal.jsx';
import { Logo } from '@/components/Brand.jsx';
import { IconArrowRight, IconInfo, IconLock } from '@/components/Icons.jsx';

export async function generateMetadata({ params }) {
  const { guildId } = await params;
  const store = await getStore().catch(() => null);
  const name = store?.exists(guildId) ? store.ensure(guildId).name : null;
  return { title: `Appeal · ${name || 'Discord server'}` };
}

function Shell({ children }) {
  return (
    <main className="relative min-h-screen overflow-hidden px-4 py-10 sm:px-6">
      <div className="pointer-events-none absolute inset-0 grid-fade" />
      <div className="pointer-events-none absolute -left-40 -top-24 h-96 w-96 rounded-full bg-brand-200/40 blur-[110px]" />
      <div className="pointer-events-none absolute -bottom-32 -right-24 h-[26rem] w-[26rem] rounded-full bg-cyan-200/40 blur-[120px]" />
      <div className="relative mx-auto w-full max-w-2xl space-y-5">
        <div className="flex items-center justify-between">
          <Logo size={34} />
          <span className="badge-muted">Appeals</span>
        </div>
        {children}
        <p className="text-center text-[11px] text-ink-400">
          Appeals are reviewed by server staff. Orbit never shares your appeal with other members.
        </p>
      </div>
    </main>
  );
}

function Notice({ title, children }) {
  return (
    <section className="card p-6">
      <h1 className="text-lg font-bold text-ink-900">{title}</h1>
      <div className="mt-2 space-y-2 text-sm leading-relaxed text-ink-600">{children}</div>
    </section>
  );
}

export default async function AppealPage({ params, searchParams }) {
  const { guildId } = await params;
  const query = await searchParams;
  const caseId = typeof query?.case === 'string' ? query.case : '';

  if (!/^\d{5,25}$/.test(String(guildId))) {
    return <Shell><Notice title="Page not found">That appeal link is not valid.</Notice></Shell>;
  }

  const store = await getStore().catch(() => null);
  if (!store || !store.exists(guildId)) {
    return (
      <Shell>
        <Notice title="Appeals unavailable">
          This server does not use Orbit, so there is nothing to appeal here.
        </Notice>
      </Shell>
    );
  }

  const record = store.ensure(guildId);
  const summary = await fetchGuildSummary(guildId).catch(() => null);
  const guild = {
    id: guildId,
    name: summary?.name || record.name || 'Discord server',
    icon: summary?.icon || null,
  };
  const iconUrl = guild.icon ? `https://cdn.discordapp.com/icons/${guild.id}/${guild.icon}.png?size=128` : null;
  const nextPath = `/appeal/${guildId}${caseId ? `?case=${encodeURIComponent(caseId)}` : ''}`;
  const loginHref = `/api/auth/login?next=${encodeURIComponent(nextPath)}`;

  if (record.features.appeals === false) {
    return (
      <Shell>
        <Notice title={`Appeals are closed on ${guild.name}`}>
          Server staff have turned the appeals system off. Contact a moderator directly if you need to discuss a decision.
        </Notice>
      </Shell>
    );
  }

  const viewer = await getViewer();
  if (!viewer) {
    return (
      <Shell>
        <section className="card overflow-hidden">
          <div className="flex items-center gap-3 border-b border-ink-200/70 px-5 py-4">
            {iconUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={iconUrl} alt="" className="h-11 w-11 rounded-2xl" />
            ) : (
              <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-brand-50 text-lg">⚖️</span>
            )}
            <div>
              <h1 className="text-base font-bold text-ink-900">Appeal a decision in {guild.name}</h1>
              <p className="text-xs text-ink-500">Sign in with the Discord account that received the moderation action.</p>
            </div>
          </div>
          <div className="space-y-4 p-5">
            <p className="text-sm leading-relaxed text-ink-600">
              You can appeal warnings, timeouts, kicks and bans. Orbit will only show cases that belong to the
              Discord account you sign in with, so impersonation is not possible.
            </p>
            <div className="flex items-start gap-2.5 rounded-2xl border border-ink-200 bg-ink-50/70 p-3 text-xs leading-relaxed text-ink-500">
              <IconLock className="mt-0.5 h-4 w-4 shrink-0" />
              <span>We request only your Discord identity. Your appeal and the staff response stay private.</span>
            </div>
            <Link href={loginHref} className="btn-primary w-full justify-center py-3">
              Sign in with Discord <IconArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </section>
      </Shell>
    );
  }

  return (
    <Shell>
      <section className="card flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex items-center gap-3">
          {iconUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={iconUrl} alt="" className="h-10 w-10 rounded-2xl" />
          ) : (
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-brand-50 text-lg">⚖️</span>
          )}
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-400">Signed in as</p>
            <p className="text-sm font-bold text-ink-900">{viewer.user.globalName || viewer.user.username} · {guild.name}</p>
          </div>
        </div>
        <span className="badge-success"><IconInfo className="h-3 w-3" /> Verified</span>
      </section>
      <AppealPortal guildId={guildId} initialCaseId={caseId} />
    </Shell>
  );
}
