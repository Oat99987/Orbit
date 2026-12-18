'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { EmbedPreview } from '@/components/previews.jsx';
import EmbedStudio from '@/components/EmbedStudio.jsx';
import BotProfileEditor from '@/components/BotProfileEditor.jsx';
import AppealsAdmin from '@/components/AppealsAdmin.jsx';
import { useToast } from '@/components/ToastProvider.jsx';
import { formatDateTime } from '@/lib/format.js';
import { IconBolt, IconClock, IconInfo, IconPalette, IconRefresh, IconSpark } from '@/components/Icons.jsx';

async function queueJob(guildId, type, payload) {
  const response = await fetch(`/api/guilds/${guildId}/jobs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type, payload }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Could not queue the action');
  return data;
}

function EmbedComposer({ guildId, channels, defaultChannelId, defaultColor, defaultComponentsV2 = false }) {
  const { toast } = useToast();
  const [channelId, setChannelId] = useState(defaultChannelId || channels[0]?.id || '');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState(defaultColor || '#22D3EE');
  const [fields, setFields] = useState('');
  const [image, setImage] = useState('');
  const [thumbnail, setThumbnail] = useState('');
  const [footer, setFooter] = useState('');
  const [componentsV2, setComponentsV2] = useState(Boolean(defaultComponentsV2));
  const [sending, setSending] = useState(false);

  const preview = useMemo(() => ({ title, description, color, fields, image, thumbnail, footer }), [title, description, color, fields, image, thumbnail, footer]);

  async function send() {
    if (!channelId) {
      toast('Choose a channel to send the embed to.', 'error');
      return;
    }
    if (!title.trim() && !description.trim() && !fields.trim()) {
      toast('Add a title, description or field first.', 'error');
      return;
    }
    setSending(true);
    try {
      const parsedFields = fields
        .split('|')
        .map((chunk) => chunk.trim())
        .filter(Boolean)
        .map((chunk) => {
          const index = chunk.indexOf(':');
          if (index === -1) return { name: chunk.slice(0, 256), value: '\u200b', inline: false };
          return {
            name: chunk.slice(0, index).trim().slice(0, 256),
            value: chunk.slice(index + 1).trim().slice(0, 1024),
            inline: false,
          };
        })
        .slice(0, 25);

      await queueJob(guildId, 'send_embed', {
        channelId,
        componentsV2: Boolean(componentsV2),
        embed: {
          title: title || undefined,
          description: description || undefined,
          color,
          fields: parsedFields,
          image: image || undefined,
          thumbnail: thumbnail || undefined,
          footer: footer || undefined,
        },
      });
      toast('Embed queued — the bot will post it within a few seconds.');
    } catch (error) {
      toast(error.message || 'Could not queue the embed.', 'error');
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-200/70 px-5 py-4">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-brand-50 text-brand-600 ring-1 ring-brand-100">
            <IconPalette className="h-4 w-4" />
          </span>
          <div>
            <h2 className="text-sm font-bold text-ink-900">Embed builder</h2>
            <p className="text-xs text-ink-500">Compose an embed and send it to a channel through the bot.</p>
          </div>
        </div>
        <span className="badge-brand">
          <IconBolt className="h-3 w-3" />
          Queued as a job
        </span>
      </div>

      <div className="grid items-start gap-6 p-5 lg:grid-cols-2">
        <div className="space-y-4">
          <div>
            <label className="label" htmlFor="embed-channel">Channel</label>
            <div className="mt-1.5">
              {channels.length ? (
                <select id="embed-channel" className="input cursor-pointer" value={channelId} onChange={(event) => setChannelId(event.target.value)}>
                  <option value="">Choose a channel…</option>
                  {channels.map((channel) => (
                    <option key={channel.id} value={channel.id}>
                      {channel.type === 4 ? '▸' : channel.type === 2 ? '◉' : '#'} {channel.name}
                    </option>
                  ))}
                </select>
              ) : (
                <input id="embed-channel" className="input font-mono text-xs" value={channelId} onChange={(event) => setChannelId(event.target.value)} placeholder="Channel ID" />
              )}
            </div>
          </div>

          <div>
            <label className="label" htmlFor="embed-title">Title</label>
            <input id="embed-title" className="input mt-1.5" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={256} placeholder="Announcement" />
          </div>

          <div>
            <label className="label" htmlFor="embed-description">Description</label>
            <textarea id="embed-description" rows={3} className="input mt-1.5 resize-y" value={description} onChange={(event) => setDescription(event.target.value)} maxLength={4000} placeholder="Something worth sharing with the server." />
          </div>

          <div className="flex flex-wrap gap-4">
            <div>
              <label className="label" htmlFor="embed-color">Accent colour</label>
              <div className="mt-1.5 flex gap-2">
                <input id="embed-color" type="color" value={/^#[0-9a-f]{6}$/i.test(color) ? color : '#22D3EE'} onChange={(event) => setColor(event.target.value)} className="h-10 w-12 cursor-pointer rounded-xl border border-ink-200 bg-white p-1 shadow-sm" />
                <input className="input w-28 font-mono text-xs uppercase" value={color} onChange={(event) => setColor(event.target.value)} />
              </div>
            </div>
            <div className="min-w-[12rem] flex-1">
              <label className="label" htmlFor="embed-footer">Footer</label>
              <input id="embed-footer" className="input mt-1.5" value={footer} onChange={(event) => setFooter(event.target.value)} maxLength={2048} placeholder="Optional footer" />
            </div>
          </div>

          <div>
            <label className="label" htmlFor="embed-fields">Fields</label>
            <input id="embed-fields" className="input mt-1.5" value={fields} onChange={(event) => setFields(event.target.value)} placeholder="Name: value | Name: value" />
            <p className="help">Separate fields with a pipe. Use <code className="kbd">Name: value</code> for each one.</p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="embed-image">Image URL</label>
              <input id="embed-image" className="input mt-1.5" value={image} onChange={(event) => setImage(event.target.value)} placeholder="https://…" />
            </div>
            <div>
              <label className="label" htmlFor="embed-thumbnail">Thumbnail URL</label>
              <input id="embed-thumbnail" className="input mt-1.5" value={thumbnail} onChange={(event) => setThumbnail(event.target.value)} placeholder="https://…" />
            </div>
          </div>

          <label className="flex items-start gap-2.5 rounded-xl border border-ink-200 bg-ink-50/60 p-3 text-xs leading-relaxed text-ink-600">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 cursor-pointer accent-brand-600"
              checked={componentsV2}
              onChange={(event) => setComponentsV2(event.target.checked)}
            />
            <span>
              <span className="font-semibold text-ink-800">Send as a Components V2 container</span>
              <span className="block text-ink-500">
                Renders the embed inside a modern accent-coloured container instead of a classic embed.
              </span>
            </span>
          </label>

          <button type="button" className="btn-primary w-full" disabled={sending} onClick={send}>
            {sending ? 'Queuing…' : 'Send embed'}
          </button>
        </div>

        <div className="lg:sticky lg:top-20">
          <p className="section-title mb-2 flex items-center gap-1.5">
            <IconSpark className="h-3.5 w-3.5 text-brand-500" />
            Live preview
          </p>
          <EmbedPreview values={preview} />
        </div>
      </div>
    </section>
  );
}

function BackupTools({ guildId, backups }) {
  const router = useRouter();
  const { toast } = useToast();
  const [busy, setBusy] = useState('');

  async function createBackup() {
    setBusy('create');
    try {
      await queueJob(guildId, 'backup_create', { kind: 'manual' });
      toast('Backup queued. It will appear in the list once the bot finishes.');
      setTimeout(() => router.refresh(), 4000);
    } catch (error) {
      toast(error.message || 'Could not queue the backup.', 'error');
    } finally {
      setBusy('');
    }
  }

  async function restore(backup) {
    const confirmed = window.confirm(
      `Restore backup ${backup.id}?\n\nOrbit will recreate missing roles and channels and re-apply the saved settings and feature flags. Existing items with the same name are skipped.`,
    );
    if (!confirmed) return;
    setBusy(backup.id);
    try {
      await queueJob(guildId, 'restore_backup', { backupId: backup.id });
      toast('Restore queued. The bot will apply it within a few seconds.');
    } catch (error) {
      toast(error.message || 'Could not queue the restore.', 'error');
    } finally {
      setBusy('');
    }
  }

  return (
    <section className="card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-200/70 px-5 py-4">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-brand-50 text-brand-600 ring-1 ring-brand-100">
            <IconClock className="h-4 w-4" />
          </span>
          <div>
            <h2 className="text-sm font-bold text-ink-900">Backup snapshots</h2>
            <p className="text-xs text-ink-500">Snapshots are stored on the shared data volume. Restores are applied by the bot.</p>
          </div>
        </div>
        <button type="button" className="btn-primary" disabled={busy === 'create'} onClick={createBackup}>
          <IconRefresh className="h-4 w-4" />
          {busy === 'create' ? 'Queuing…' : 'Create backup now'}
        </button>
      </div>

      <div className="p-5">
        {!backups.length ? (
          <p className="rounded-2xl border border-dashed border-ink-200 bg-ink-50/70 p-6 text-center text-sm text-ink-500">
            No snapshots yet. Create one now, or enable scheduled backups above.
          </p>
        ) : (
          <div className="overflow-hidden rounded-2xl border border-ink-200">
            <table className="w-full text-left text-sm">
              <thead className="bg-ink-50/80 text-[10px] uppercase tracking-[0.12em] text-ink-400">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">Backup</th>
                  <th className="px-3 py-2.5 font-semibold">Kind</th>
                  <th className="hidden px-3 py-2.5 font-semibold sm:table-cell">Size</th>
                  <th className="hidden px-3 py-2.5 font-semibold md:table-cell">Created</th>
                  <th className="px-3 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-200/70">
                {backups.slice(0, 20).map((backup) => (
                  <tr key={backup.id} className="bg-white transition hover:bg-brand-50/25">
                    <td className="px-3 py-2.5 font-mono text-xs text-ink-700">{backup.id}</td>
                    <td className="px-3 py-2.5">
                      <span className={backup.kind === 'manual' ? 'badge-brand' : 'badge-muted'}>{backup.kind}</span>
                    </td>
                    <td className="hidden px-3 py-2.5 text-ink-500 sm:table-cell">{Math.round((backup.size || 0) / 1024)} KB</td>
                    <td className="hidden px-3 py-2.5 text-ink-500 md:table-cell">{formatDateTime(backup.createdAt)}</td>
                    <td className="px-3 py-2.5 text-right">
                      <button
                        type="button"
                        className="btn-secondary px-2.5 py-1 text-xs"
                        disabled={busy === backup.id}
                        onClick={() => restore(backup)}
                      >
                        {busy === backup.id ? 'Queuing…' : 'Restore'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-3 flex items-start gap-1.5 text-xs leading-relaxed text-amber-700">
          <IconInfo className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Restoring re-creates missing roles and channels and applies saved settings. It never deletes existing items.
        </p>
      </div>
    </section>
  );
}

export function FeatureTools({ featureKey, guildId, channels = [], roles = [], backups = [], settings = {}, embedTemplates = [], botProfile = null, enabled = true }) {
  const tools = featureKey === 'clan'
    ? (
      <section className="card flex flex-wrap items-center justify-between gap-4 p-5">
        <div>
          <h2 className="text-sm font-bold text-ink-900">Clan management lives on its own page</h2>
          <p className="mt-1 max-w-xl text-xs leading-relaxed text-ink-500">
            Ranks, medals, wars, quests, the treasury and the full roster are managed from the standalone
            Clans module. Use this page for the feature toggle and module settings.
          </p>
        </div>
        <Link href={`/dashboard/${guildId}/clan`} className="btn-primary">
          Open Clans
        </Link>
      </section>
    )
    : featureKey === 'botProfile'
    ? <BotProfileEditor guildId={guildId} profile={botProfile || {}} settings={settings} enabled={enabled} />
    : featureKey === 'appeals'
    ? <AppealsAdmin guildId={guildId} enabled={enabled} />
    : featureKey === 'embedStudio'
    ? (
      <EmbedStudio
        guildId={guildId}
        channels={channels}
        defaultChannelId={settings.defaultChannelId}
        defaultColor={settings.defaultColor}
        defaultComponentsV2={Boolean(settings.useComponentsV2)}
        initialTemplates={embedTemplates}
      />
    )
    : featureKey === 'embeds'
      ? (
        <EmbedComposer
          guildId={guildId}
          channels={channels}
          defaultChannelId={settings.defaultChannelId}
          defaultColor={settings.defaultColor}
          defaultComponentsV2={Boolean(settings.useComponentsV2)}
        />
      )
      : featureKey === 'backups'
        ? <BackupTools guildId={guildId} backups={backups} />
        : null;

  if (!tools) return null;

  return (
    <div className="space-y-3">
      {!enabled ? (
        <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-relaxed text-amber-800">
          <IconInfo className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            This feature is currently disabled. Enable it above before sending embeds or running backups —
            queued actions are skipped while a module is off.
          </span>
        </div>
      ) : null}
      {tools}
    </div>
  );
}
