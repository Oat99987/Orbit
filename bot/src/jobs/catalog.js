import path from 'node:path';
import fsp from 'node:fs/promises';
import { FEATURES } from '@orbit/shared';

/**
 * Write the machine-readable command catalog that the dashboard reads.
 * Keeping it on disk avoids coupling the Next.js app to bot internals.
 */
export async function writeCommandCatalog(ctx) {
  const commands = [...ctx.commands.values()]
    .map((c) => ({
      name: c.name,
      description: c.description,
      category: c.category,
      feature: c.feature,
      permission: c.permission,
      cooldown: c.cooldown,
      usage: c.usage,
    }))
    .sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));

  const catalog = {
    generatedAt: new Date().toISOString(),
    commands,
    features: FEATURES.map((f) => ({
      key: f.key,
      name: f.name,
      category: f.category,
      description: f.description,
      commands: f.commands,
    })),
  };

  const file = path.join(ctx.config.dataDir, 'command-catalog.json');
  await fsp.mkdir(path.dirname(file), { recursive: true });
  await fsp.writeFile(file, JSON.stringify(catalog, null, 2), 'utf8');
  ctx.logger.info(`Wrote command catalog (${commands.length} commands) to ${file}`);
}
