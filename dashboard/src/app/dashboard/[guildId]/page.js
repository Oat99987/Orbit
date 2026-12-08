import { FEATURES, CATEGORIES } from '@orbit/shared';
import { requireGuildAccess } from '@/lib/auth.js';
import { getStore } from '@/lib/store.js';
import { OverviewClient } from '@/components/OverviewClient.jsx';

export const metadata = { title: 'Overview' };

export default async function OverviewPage({ params, searchParams }) {
  const { guildId } = await params;
  const query = await searchParams;
  const viewer = await requireGuildAccess(guildId);
  const store = await getStore();
  const record = store.ensure(guildId);

  const oauthGuild = viewer.guilds.find((guild) => guild.id === guildId);

  const features = FEATURES.map((feature) => ({
    key: feature.key,
    name: feature.name,
    icon: feature.icon,
    description: feature.description,
    category: feature.category,
    enabled: record.features[feature.key] !== false,
    commands: feature.commands,
    settingsCount: feature.settings.length,
  }));

  return (
    <OverviewClient
      guildId={guildId}
      serverName={record.name || oauthGuild?.name || 'Your server'}
      categories={CATEGORIES}
      features={features}
      initialQuery={typeof query?.q === 'string' ? query.q : ''}
    />
  );
}
