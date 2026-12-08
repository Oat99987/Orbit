import fsp from 'node:fs/promises';
import path from 'node:path';
import { FEATURES } from '@orbit/shared';
import { requireGuildAccess } from '@/lib/auth.js';
import { getStore, resolveDataDir } from '@/lib/store.js';
import { CommandExplorer } from '@/components/CommandExplorer.jsx';

export const metadata = { title: 'Commands' };

function fallbackCommands() {
  return FEATURES.flatMap((feature) => feature.commands.map((name) => ({
    name,
    description: `Part of the ${feature.name} module.`,
    category: feature.category,
    feature: feature.key,
    permission: 'user',
    cooldown: null,
    usage: `/${name}`,
  })));
}

export default async function CommandsPage({ params }) {
  const { guildId } = await params;
  await requireGuildAccess(guildId);

  const store = await getStore();
  const record = store.ensure(guildId);

  let catalog = null;
  try {
    const raw = await fsp.readFile(path.join(resolveDataDir(), 'command-catalog.json'), 'utf8');
    catalog = JSON.parse(raw);
  } catch {
    catalog = null;
  }

  const allCommands = Array.isArray(catalog?.commands) && catalog.commands.length
    ? catalog.commands
    : fallbackCommands();
  const commands = allCommands.filter((command) => (
    !command.feature || record.features[command.feature] !== false
  ));

  return (
    <CommandExplorer
      guildId={guildId}
      commands={commands}
      generatedAt={catalog?.generatedAt || null}
      prefixEnabled={record.features.prefixCommands !== false}
      prefix={record.settings.prefixCommands?.prefix || '!'}
    />
  );
}
