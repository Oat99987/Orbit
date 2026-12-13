import Link from 'next/link';
import { notFound } from 'next/navigation';
import { FEATURE_MAP, CATEGORIES } from '@orbit/shared';
import { requireGuildAccess } from '@/lib/auth.js';
import { getStore } from '@/lib/store.js';
import { fetchGuildChannels, fetchGuildRoles } from '@/lib/discord.js';
import { publicClan } from '@/lib/clan.js';
import { ConfigForm } from '@/components/ConfigForm.jsx';
import { FeatureTools } from '@/components/FeatureTools.jsx';
import { IconArrowLeft } from '@/components/Icons.jsx';

export async function generateMetadata({ params }) {
  const { feature } = await params;
  const definition = FEATURE_MAP[feature];
  return { title: definition?.name || 'Feature' };
}

export default async function FeaturePage({ params }) {
  const { guildId, feature } = await params;
  const definition = FEATURE_MAP[feature];
  if (!definition) notFound();

  await requireGuildAccess(guildId);
  const store = await getStore();
  const record = store.ensure(guildId);

  const [channels, roles] = await Promise.all([
    fetchGuildChannels(guildId),
    fetchGuildRoles(guildId),
  ]);

  const defaults = Object.fromEntries(definition.settings.map((field) => [field.key, field.default ?? null]));
  const current = { ...defaults, ...(record.settings[definition.key] || {}) };
  const category = CATEGORIES.find((entry) => entry.key === definition.category);

  const serialisedFeature = {
    key: definition.key,
    name: definition.name,
    icon: definition.icon,
    description: definition.description,
    category: category?.name || 'Feature',
    preview: definition.preview,
    commands: definition.commands,
    settings: definition.settings,
  };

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
        <span className="text-ink-500">{category?.name}</span>
        <span aria-hidden="true" className="text-ink-300">/</span>
        <span className="font-semibold text-ink-800">{definition.name}</span>
      </nav>

      <div className="space-y-5">
        <ConfigForm
          guildId={guildId}
          feature={serialisedFeature}
          initialEnabled={record.features[definition.key] !== false}
          initialSettings={current}
          defaults={defaults}
          defaultEnabled={definition.defaultEnabled !== false}
          channels={channels}
          roles={roles}
        />

        <FeatureTools
          featureKey={definition.key}
          guildId={guildId}
          channels={channels}
          roles={roles}
          backups={record.data.backups || []}
          settings={record.settings[definition.key] || {}}
          embedTemplates={record.data.embedStudioTemplates || []}
          clan={definition.key === 'clan' ? publicClan(record.data.clan) : null}
          botProfile={definition.key === 'botProfile' ? record.data.botProfile || {} : null}
          enabled={record.features[definition.key] !== false}
        />
      </div>
    </div>
  );
}
