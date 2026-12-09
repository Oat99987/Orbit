import { redirect } from 'next/navigation';
import { getViewer } from '@/lib/auth.js';
import { oauthConfigured } from '@/lib/discord.js';
import { Logo, OrbitMark } from '@/components/Brand.jsx';
import { IconArrowRight, IconBolt, IconLock, IconSpark } from '@/components/Icons.jsx';

export const metadata = { title: 'Sign in' };

const ERRORS = {
  config: 'OAuth is not configured yet. Add DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET and DISCORD_TOKEN to the server environment (or .env), then restart the dashboard.',
  state: 'Your sign-in link expired. Please try again. If this repeats, check that DASHBOARD_URL matches the public URL exactly and that cookies are not blocked.',
  oauth: 'Discord could not complete the sign-in. Please try again in a moment.',
  timeout: 'Discord did not answer in time. The host may be blocking outbound HTTPS or the server may be under heavy load. Open /api/health for diagnostics.',
  'missing-code': 'Discord did not return an authorization code. Please try again.',
  access_denied: 'You cancelled the Discord authorization request.',
};

const PERKS = [
  {
    icon: IconBolt,
    title: 'Every feature, one toggle',
    text: 'Turn modules on or off per server without touching a config file.',
  },
  {
    icon: IconSpark,
    title: 'Live previews',
    text: 'See welcome cards, rank cards and embeds update as you type.',
  },
  {
    icon: IconLock,
    title: 'Locked to your admins',
    text: 'Only Manage Server, Administrator or granted admins can edit.',
  },
];

export default async function LoginPage({ searchParams }) {
  const viewer = await getViewer();
  if (viewer) redirect('/servers');

  const params = await searchParams;
  const errorKey = params?.error;
  const error = errorKey ? (ERRORS[errorKey] || 'Sign-in failed. Please try again.') : null;
  const configured = oauthConfigured();

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden px-4 py-8 sm:px-6">
      <div className="pointer-events-none absolute inset-0 grid-fade" />
      <div className="pointer-events-none absolute -left-32 -top-24 h-[28rem] w-[28rem] rounded-full bg-brand-200/40 blur-[110px]" />
      <div className="pointer-events-none absolute -bottom-40 -right-24 h-[32rem] w-[32rem] rounded-full bg-cyan-200/40 blur-[120px]" />
      <OrbitMark className="pointer-events-none absolute -left-16 bottom-0 h-80 w-80 opacity-60 sm:left-10" />

      <div className="relative grid w-full max-w-6xl overflow-hidden rounded-5xl border border-white/80 bg-white/85 shadow-pop backdrop-blur-2xl lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
        {/* Brand / story panel */}
        <section className="relative hidden flex-col justify-between overflow-hidden bg-night-gradient p-10 text-white lg:flex">
          <div className="absolute inset-0 grid-fade opacity-60" />
          <div className="absolute -right-24 -top-24 h-72 w-72 rounded-full bg-brand-400/20 blur-3xl" />
          <OrbitMark className="absolute -right-10 -top-10 h-64 w-64 opacity-50" />

          <div className="relative">
            <Logo size={46} light />
            <span className="mt-7 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-brand-100 backdrop-blur">
              <span className="h-1.5 w-1.5 rounded-full bg-brand-300 shadow-[0_0_10px_3px_rgba(34,211,238,0.5)]" />
              Modular Discord bot
            </span>
            <h1 className="mt-6 text-[42px] font-bold leading-[1.08] tracking-tight text-balance">
              Run your community <span className="text-brand-300">from orbit.</span>
            </h1>
            <p className="mt-4 max-w-md text-[15px] leading-relaxed text-slate-300">
              Moderation, welcome cards, levels, tickets, giveaways and analytics — all configurable
              from one calm, fast dashboard.
            </p>
          </div>

          <ul className="relative mt-12 space-y-5">
            {PERKS.map((perk) => {
              const Icon = perk.icon;
              return (
                <li key={perk.title} className="flex gap-4">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/10 text-brand-200 backdrop-blur">
                    <Icon className="h-5 w-5" />
                  </span>
                  <span>
                    <span className="block text-sm font-semibold text-white">{perk.title}</span>
                    <span className="mt-0.5 block text-xs leading-relaxed text-slate-400">{perk.text}</span>
                  </span>
                </li>
              );
            })}
          </ul>

          <div className="relative mt-10 flex items-center gap-3 border-t border-white/10 pt-6 text-xs text-slate-400">
            <span className="flex -space-x-2">
              {['from-brand-400 to-brand-600', 'from-indigo-400 to-brand-500', 'from-emerald-400 to-brand-500'].map((gradient) => (
                <span key={gradient} className={`h-7 w-7 rounded-full bg-gradient-to-br ${gradient} ring-2 ring-ink-900`} />
              ))}
            </span>
            Trusted by communities that like things simple.
          </div>
        </section>

        {/* Sign-in panel */}
        <section className="relative flex flex-col justify-center px-6 py-10 sm:px-12 lg:px-14">
          <div className="lg:hidden">
            <Logo size={44} withText subtitle />
          </div>

          <div className="mt-10 lg:mt-0">
            <p className="section-title text-brand-600">Welcome aboard</p>
            <h2 className="mt-2 text-3xl font-bold tracking-tight text-ink-900">Sign in to Orbit</h2>
            <p className="mt-2.5 max-w-sm text-sm leading-relaxed text-ink-500">
              Use Discord to pick a server you manage. We only read your server list — never your password.
            </p>
          </div>

          {error ? (
            <div className="mt-6 rounded-2xl border border-rose-200 bg-rose-50/80 p-4 text-sm leading-relaxed text-rose-700">
              {error}
            </div>
          ) : null}

          {params?.loggedout ? (
            <div className="mt-6 rounded-2xl border border-brand-200 bg-brand-50/80 p-4 text-sm text-brand-700">
              You have been signed out. See you soon!
            </div>
          ) : null}

          {configured ? (
            <a href="/api/auth/login" className="btn-primary mt-7 w-full py-3.5 text-[15px] shadow-glow">
              <svg viewBox="0 0 24 24" width="21" height="21" fill="currentColor" aria-hidden="true">
                <path d="M20.317 4.369A19.79 19.79 0 0 0 15.437 3c-.21.375-.455.88-.623 1.282a18.27 18.27 0 0 0-5.625 0A12.6 12.6 0 0 0 8.56 3a19.74 19.74 0 0 0-4.88 1.369C.536 9.107-.28 13.725.128 18.28a19.94 19.94 0 0 0 6.03 3.05c.487-.664.921-1.37 1.294-2.114a12.9 12.9 0 0 1-2.037-.98c.171-.125.338-.256.5-.39a14.2 14.2 0 0 0 12.17 0c.164.136.331.265.5.39-.65.386-1.333.714-2.04.98.373.744.807 1.45 1.294 2.114a19.9 19.9 0 0 0 6.033-3.05c.482-5.282-.828-9.86-3.555-13.911ZM8.02 15.5c-1.183 0-2.157-1.086-2.157-2.42 0-1.333.954-2.42 2.157-2.42 1.212 0 2.176 1.096 2.156 2.42 0 1.334-.954 2.42-2.156 2.42Zm7.96 0c-1.183 0-2.157-1.086-2.157-2.42 0-1.333.954-2.42 2.157-2.42 1.212 0 2.176 1.096 2.156 2.42 0 1.334-.944 2.42-2.156 2.42Z" />
              </svg>
              Continue with Discord
              <IconArrowRight className="h-4 w-4" />
            </a>
          ) : (
            <div className="mt-7 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-relaxed text-amber-800">
              <p className="font-semibold">Discord OAuth is not configured</p>
              <p className="mt-1.5">
                Copy <code className="kbd">.env.example</code> to <code className="kbd">.env</code> and set
                {' '}<code className="kbd">DISCORD_CLIENT_ID</code>, <code className="kbd">DISCORD_CLIENT_SECRET</code>,
                {' '}<code className="kbd">DISCORD_TOKEN</code> and <code className="kbd">SESSION_SECRET</code>, then restart.
              </p>
            </div>
          )}

          <div className="mt-8 flex items-center gap-3 text-[11px] text-ink-400">
            <span className="h-px flex-1 bg-ink-200/80" />
            <span>SECURED BY DISCORD OAUTH2</span>
            <span className="h-px flex-1 bg-ink-200/80" />
          </div>

          <p className="mt-5 text-center text-[11px] leading-relaxed text-ink-400">
            Orbit reads your Discord server list to show servers you can manage.
            <br />Your Discord password and access token are never stored.
          </p>
        </section>
      </div>
    </main>
  );
}