import { FEATURES, CATEGORIES } from '@orbit/shared';
import { requireGuildAccess, manageableGuilds } from '@/lib/auth.js';
import { getStore } from '@/lib/store.js';
import { discordAvatarUrl, discordGuildIconUrl } from '@/lib/format.js';
import { Sidebar } from '@/components/Sidebar.jsx';
import { GuildHeader } from '@/components/GuildHeader.jsx';

export default async function GuildLayout({ children, params }) {
  const { guildId } = await params;
  const viewer = await requireGuildAccess(guildId);

  const store = await getStore();
  const record = store.ensure(guildId);

  const oauthGuild = viewer.guilds.find((guild) => guild.id === guildId) || { id: guildId, name: 'Server' };
  const guilds = manageableGuilds(viewer).map((guild) => ({ id: guild.id, name: guild.name }));

  const features = FEATURES.map((feature) => ({
    key: feature.key,
    name: feature.name,
    icon: feature.icon,
    category: feature.category,
    enabled: record.features[feature.key] !== false,
  }));

  const currentGuild = {
    id: guildId,
    name: record.name || oauthGuild.name,
    iconUrl: discordGuildIconUrl(oauthGuild, 64),
  };

  const user = {
    name: viewer.user.globalName || viewer.user.username,
    avatarUrl: discordAvatarUrl(viewer.user, 64),
  };

  return (
    <div className="min-h-screen bg-ink-50/60">
      <Sidebar
        guildId={guildId}
        categories={CATEGORIES}
        features={features}
        enabledCount={features.filter((f) => f.enabled).length}
      />
      <div className="flex min-h-screen flex-col lg:pl-72">
        <GuildHeader guildId={guildId} currentGuild={currentGuild} guilds={guilds} user={user} />
        <main className="mx-auto w-full max-w-6xl 2xl:max-w-7xl flex-1 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
          {children}
        </main>
        <footer className="mx-auto flex w-full max-w-6xl 2xl:max-w-7xl flex-wrap items-center justify-between gap-2 px-4 pb-8 pt-2 text-xs text-ink-400 sm:px-6 lg:px-8">
          <span>Orbit stores data per server as JSON, mirrored to SQLite.</span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            Changes reach the bot within seconds
          </span>
        </footer>
      </div>
    </div>
  );
}
