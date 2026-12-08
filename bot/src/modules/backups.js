import { MessageFlags } from 'discord.js';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { cronMatches, newId } from '@orbit/shared';
import { defineCommand } from '../core/commands.js';
import { baseEmbed } from '../core/embeds.js';
import { replyError, replySuccess } from '../utils/responses.js';

const CATEGORY_TYPE = 4;

function relativeFile(guildId, id) {
  return `${guildId}/${id}.json`;
}

async function writeSnapshot(ctx, guildId, id, snapshot) {
  const dir = path.join(ctx.store.backupsDir, guildId);
  await fsp.mkdir(dir, { recursive: true });
  const file = path.join(dir, `${id}.json`);
  await fsp.writeFile(file, JSON.stringify(snapshot, null, 2), 'utf8');
  return file;
}

async function createBackup(ctx, guild, createdBy = 'system', kind = 'manual') {
  const data = ctx.store.ensure(guild.id);
  const settings = data.settings.backups;
  const id = newId('backup');
  const snapshot = {
    id,
    guildId: guild.id,
    guildName: guild.name,
    kind,
    createdAt: Date.now(),
    createdBy,
    roles: [...guild.roles.cache.values()]
      .filter((r) => !r.managed && r.id !== guild.roles.everyone.id)
      .map((r) => ({
        id: r.id,
        name: r.name,
        color: r.color,
        hoist: r.hoist,
        mentionable: r.mentionable,
        position: r.position,
        permissions: r.permissions.bitfield.toString(),
      })),
    channels: [...guild.channels.cache.values()].map((c) => ({
      id: c.id,
      name: c.name,
      type: c.type,
      parentId: c.parentId || null,
      position: c.position,
      topic: c.topic || null,
      nsfw: Boolean(c.nsfw),
      rateLimitPerUser: c.rateLimitPerUser || 0,
      userLimit: c.userLimit || 0,
    })),
    settings: settings.includeSettings === false ? null : structuredClone(data.settings),
    features: settings.includeSettings === false ? null : structuredClone(data.features),
  };

  const file = await writeSnapshot(ctx, guild.id, id, snapshot);
  const stat = await fsp.stat(file).catch(() => ({ size: 0 }));
  const record = {
    id,
    file: relativeFile(guild.id, id),
    kind,
    size: stat.size,
    createdAt: snapshot.createdAt,
    createdBy,
  };

  await ctx.store.mutate(guild.id, (d) => {
    d.data.backups.unshift(record);
    d.counters.backups = (d.counters.backups || 0) + 1;
    d.data.backups = d.data.backups.slice(0, 200);
  });

  await pruneBackups(ctx, guild, settings.keep || 10);
  return record;
}

async function pruneBackups(ctx, guild, keep) {
  const data = ctx.store.ensure(guild.id);
  const records = data.data.backups || [];
  if (records.length <= keep) return;
  const remove = records.slice(keep);
  for (const record of remove) {
    await fsp.rm(path.join(ctx.store.backupsDir, record.file), { force: true }).catch(() => {});
  }
  await ctx.store.mutate(guild.id, (d) => {
    d.data.backups = (d.data.backups || []).slice(0, keep);
  });
}

async function restoreBackup(ctx, guild, backupId) {
  const data = ctx.store.ensure(guild.id);
  const record = (data.data.backups || []).find((b) => b.id === backupId || b.id.startsWith(backupId));
  if (!record) throw new Error('Backup not found');
  const file = path.join(ctx.store.backupsDir, record.file);
  const snapshot = JSON.parse(await fsp.readFile(file, 'utf8'));

  let rolesCreated = 0;
  for (const role of snapshot.roles || []) {
    if (guild.roles.cache.some((r) => r.name === role.name)) continue;
    try {
      await guild.roles.create({
        name: role.name,
        color: role.color,
        hoist: role.hoist,
        mentionable: role.mentionable,
        permissions: BigInt(role.permissions || '0'),
        reason: `Restored from backup ${record.id}`,
      });
      rolesCreated += 1;
    } catch (err) {
      ctx.logger.debug(`Could not restore role ${role.name}`, err);
    }
  }

  const existingChannels = () => guild.channels.cache;
  const channels = [...(snapshot.channels || [])].sort((a, b) => {
    const aCat = a.type === CATEGORY_TYPE ? 0 : 1;
    const bCat = b.type === CATEGORY_TYPE ? 0 : 1;
    return aCat - bCat || (a.position || 0) - (b.position || 0);
  });
  let channelsCreated = 0;
  for (const channel of channels) {
    if (existingChannels().some((c) => c.name === channel.name && c.type === channel.type)) continue;
    let parent = null;
    if (channel.parentId) {
      const originalParent = (snapshot.channels || []).find((c) => c.id === channel.parentId);
      parent = originalParent
        ? existingChannels().find((c) => c.name === originalParent.name && c.type === CATEGORY_TYPE)
        : null;
    }
    try {
      await guild.channels.create({
        name: channel.name,
        type: channel.type,
        parent: parent?.id,
        topic: channel.type === 0 ? channel.topic : undefined,
        nsfw: channel.nsfw,
        rateLimitPerUser: channel.rateLimitPerUser,
        userLimit: channel.userLimit,
        reason: `Restored from backup ${record.id}`,
      });
      channelsCreated += 1;
    } catch (err) {
      ctx.logger.debug(`Could not restore channel ${channel.name}`, err);
    }
  }

  if (snapshot.settings || snapshot.features) {
    await ctx.store.patch(guild.id, {
      ...(snapshot.settings ? { settings: snapshot.settings } : {}),
      ...(snapshot.features ? { features: snapshot.features } : {}),
    });
  }

  ctx.store.recordAudit(guild.id, 'restore', { backupId: record.id, rolesCreated, channelsCreated });
  return { record, rolesCreated, channelsCreated };
}

function backupEmbed(record) {
  return baseEmbed('cyan')
    .setTitle(`Backup ${record.id}`)
    .addFields(
      { name: 'Kind', value: record.kind, inline: true },
      { name: 'Size', value: `${(record.size / 1024).toFixed(1)} KB`, inline: true },
      { name: 'Created', value: `<t:${Math.floor(record.createdAt / 1000)}:F>`, inline: true },
      { name: 'By', value: record.createdBy === 'system' ? 'System' : record.createdBy === 'schedule' ? 'Schedule' : `<@${record.createdBy}>`, inline: true },
    );
}

export default {
  key: 'backups',
  init(ctx) {
    ctx.backupRuns = ctx.backupRuns || new Set();
  },
  jobs: {
    async backup_create(ctx, job, guild) {
      await createBackup(ctx, guild, job.payload?.createdBy || 'system', job.payload?.kind || 'manual');
    },
    async restore_backup(ctx, job, guild) {
      await restoreBackup(ctx, guild, job.payload?.backupId);
    },
  },
  crons: [
    {
      name: 'backups-schedule',
      schedule: '* * * * *',
      async handler(ctx, guild) {
        const settings = ctx.store.ensure(guild.id).settings.backups;
        if (!settings.scheduled) return;
        const now = new Date();
        if (!cronMatches(settings.schedule || '0 4 * * *', now)) return;
        const key = `${guild.id}:${now.getUTCFullYear()}-${now.getUTCMonth()}-${now.getUTCDate()}-${now.getUTCHours()}-${now.getUTCMinutes()}`;
        if (ctx.backupRuns.has(key)) return;
        ctx.backupRuns.add(key);
        if (ctx.backupRuns.size > 2000) ctx.backupRuns.clear();
        await createBackup(ctx, guild, 'schedule', 'schedule');
        ctx.logger.info(`Scheduled backup created for guild ${guild.id}`);
      },
    },
  ],
  commands: [
    defineCommand({
      name: 'backup',
      description: 'Create, inspect and restore server backups',
      category: 'Automation & Tools',
      feature: 'backups',
      permission: 'admin',
      cooldown: 10,
      options: (b) => b
        .addSubcommand((s) => s.setName('create').setDescription('Create a backup now'))
        .addSubcommand((s) => s.setName('list').setDescription('List saved backups'))
        .addSubcommand((s) => s.setName('restore').setDescription('Restore roles, channels and settings from a backup')
          .addStringOption((o) => o.setName('id').setDescription('Backup ID').setRequired(true).setAutocomplete(true))
          .addBooleanOption((o) => o.setName('confirm').setDescription('Set to true to confirm the restore').setRequired(true)))
        .addSubcommand((s) => s.setName('delete').setDescription('Delete a backup')
          .addStringOption((o) => o.setName('id').setDescription('Backup ID').setRequired(true).setAutocomplete(true))),
      async autocomplete(ctx, interaction) {
        const query = interaction.options.getFocused().toLowerCase();
        const backups = ctx.store.ensure(interaction.guildId).data.backups || [];
        return backups
          .filter((b) => b.id.includes(query))
          .slice(0, 25)
          .map((b) => ({ name: `${b.id} · ${b.kind} · ${new Date(b.createdAt).toISOString().slice(0, 16)}`, value: b.id }));
      },
      async run(ctx, interaction) {
        const sub = interaction.options.getSubcommand();
        const data = ctx.store.ensure(interaction.guildId);

        if (sub === 'list') {
          const backups = data.data.backups || [];
          if (!backups.length) return interaction.reply({ content: 'No backups yet. Create one with `/backup create`.', flags: MessageFlags.Ephemeral });
          return interaction.reply({
            embeds: [baseEmbed('cyan').setTitle('Backups').setDescription(backups.slice(0, 15).map((b) => `**${b.id}** · ${b.kind} · ${(b.size / 1024).toFixed(1)} KB · <t:${Math.floor(b.createdAt / 1000)}:R>`).join('\n'))],
            flags: MessageFlags.Ephemeral,
          });
        }

        if (sub === 'create') {
          await interaction.deferReply({ flags: MessageFlags.Ephemeral });
          const record = await createBackup(ctx, interaction.guild, interaction.user.id, 'manual');
          return interaction.editReply({ embeds: [backupEmbed(record)], content: '✅ Backup created.' });
        }

        const id = interaction.options.getString('id', true);
        const record = (data.data.backups || []).find((b) => b.id === id || b.id.startsWith(id));
        if (!record) return replyError(interaction, 'No backup found with that ID.');

        if (sub === 'delete') {
          await fsp.rm(path.join(ctx.store.backupsDir, record.file), { force: true }).catch(() => {});
          await ctx.store.mutate(interaction.guildId, (d) => {
            d.data.backups = d.data.backups.filter((b) => b.id !== record.id);
          });
          return replySuccess(interaction, `Deleted backup **${record.id}**.`);
        }

        const confirm = interaction.options.getBoolean('confirm', true);
        if (!confirm) {
          return replyError(interaction, 'Restore cancelled. Re-run with `confirm:true` to apply the backup.');
        }
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        try {
          const result = await restoreBackup(ctx, interaction.guild, record.id);
          ctx.client.emit('orbit:backupRestored', { guildId: interaction.guildId, backupId: record.id });
          return interaction.editReply({
            content: `✅ Restored backup **${record.id}**: ${result.rolesCreated} role(s) and ${result.channelsCreated} channel(s) created. Settings and feature flags were applied.`,
          });
        } catch (err) {
          ctx.logger.error('Backup restore failed', err);
          return interaction.editReply({ content: `❌ Restore failed: ${String(err.message || err).slice(0, 200)}` });
        }
      },
    }),
  ],
};
