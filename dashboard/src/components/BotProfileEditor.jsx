'use client';

import { useState } from 'react';
import { useToast } from '@/components/ToastProvider.jsx';
import { formatDateTime } from '@/lib/format.js';
import { IconCheck, IconInfo, IconRefresh, IconTrash, IconUsers } from '@/components/Icons.jsx';

async function fileToDataUrl(file, kind) {
  if (!file) throw new Error('Choose an image first.');
  if (!/^image\/(png|jpe?g|webp)$/i.test(file.type)) {
    throw new Error('Use a PNG, JPEG or WebP image.');
  }
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('That file could not be read.'));
    reader.readAsDataURL(file);
  });
  const image = await new Promise((resolve, reject) => {
    const element = new Image();
    element.onload = () => resolve(element);
    element.onerror = () => reject(new Error('That image could not be decoded.'));
    element.src = dataUrl;
  });
  const [width, height] = kind === 'avatar' ? [512, 512] : [960, 540];
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser cannot resize images.');
  const scale = Math.max(width / image.width, height / image.height);
  context.drawImage(
    image,
    (width - image.width * scale) / 2,
    (height - image.height * scale) / 2,
    image.width * scale,
    image.height * scale,
  );
  return canvas.toDataURL('image/png');
}

function UploadCard({ kind, title, hint, value, disabled, busy, onChange, onClear }) {
  const isAvatar = kind === 'avatar';
  return (
    <div className="rounded-2xl border border-ink-200 bg-ink-50/40 p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-sm font-bold text-ink-900">{title}</p>
          <p className="mt-0.5 text-[11px] leading-relaxed text-ink-500">{hint}</p>
        </div>
        {value ? (
          <button type="button" className="btn-ghost px-2 py-1 text-xs text-rose-600 hover:text-rose-700" disabled={busy} onClick={onClear}>
            <IconTrash className="h-3.5 w-3.5" /> Clear
          </button>
        ) : null}
      </div>
      <div className={isAvatar ? 'mt-3 flex items-center gap-3' : 'mt-3'}>
        <div className={`overflow-hidden bg-white ring-1 ring-ink-200 ${isAvatar ? 'h-24 w-24 rounded-full' : 'aspect-video w-full rounded-xl'}`}>
          {value ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={value} alt={`${title} preview`} className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-xs text-ink-400">
              {isAvatar ? 'No avatar' : 'No banner'}
            </div>
          )}
        </div>
        {isAvatar ? (
          <div className="min-w-0">
            <label className={`btn-secondary ${disabled || busy ? 'pointer-events-none opacity-50' : ''}`}>
              Choose image
              <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" disabled={disabled || busy} onChange={onChange} />
            </label>
            <p className="mt-1 text-[11px] text-ink-400">Square-cropped to 512×512.</p>
          </div>
        ) : (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <label className={`btn-secondary ${disabled || busy ? 'pointer-events-none opacity-50' : ''}`}>
              Choose banner
              <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" disabled={disabled || busy} onChange={onChange} />
            </label>
            <p className="text-[11px] text-ink-400">Cropped to 960×540.</p>
          </div>
        )}
      </div>
    </div>
  );
}

export default function BotProfileEditor({ guildId, profile = {}, settings = {}, enabled = true }) {
  const { toast } = useToast();
  const [nickname, setNickname] = useState(profile.nickname || '');
  const [bio, setBio] = useState(profile.bio || '');
  const [avatar, setAvatar] = useState(profile.avatar || null);
  const [banner, setBanner] = useState(profile.banner || null);
  const [state, setState] = useState(profile);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);

  async function pick(kind, event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy(true);
    try {
      const dataUrl = await fileToDataUrl(file, kind);
      if (kind === 'avatar') setAvatar(dataUrl);
      else setBanner(dataUrl);
      toast(`${kind === 'avatar' ? 'Avatar' : 'Banner'} ready — save to apply.`);
    } catch (error) {
      toast(error.message || 'Could not read that image.', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    setSaving(true);
    try {
      const response = await fetch(`/api/guilds/${guildId}/bot-profile`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nickname, bio, avatar, banner }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not save the bot profile');
      setState(data.profile || {});
      toast('Saved — the bot will apply the profile within a few seconds.');
    } catch (error) {
      toast(error.message || 'Could not save the bot profile.', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function reset() {
    if (!window.confirm('Reset the per-server bot avatar, banner, nickname and bio?')) return;
    setSaving(true);
    try {
      const response = await fetch(`/api/guilds/${guildId}/bot-profile`, { method: 'DELETE' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not reset the bot profile');
      setState(data.profile || {});
      setNickname('');
      setBio('');
      setAvatar(null);
      setBanner(null);
      toast('Profile reset — the bot will clear it within a few seconds.');
    } catch (error) {
      toast(error.message || 'Could not reset the bot profile.', 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      {!enabled ? (
        <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-relaxed text-amber-800">
          <IconInfo className="mt-0.5 h-4 w-4 shrink-0" />
          <span>The Bot Profile feature is disabled. Enable it above before saving a profile.</span>
        </div>
      ) : null}

      <section className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-200/70 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-brand-50 text-brand-600 ring-1 ring-brand-100">
              <IconUsers className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-ink-900">Per-server bot profile</h2>
              <p className="text-xs text-ink-500">
                This changes how the bot appears in this server only. Your global bot avatar is untouched.
              </p>
            </div>
          </div>
          <span className={`badge ${state.appliedAt ? 'badge-success' : 'badge-muted'}`}>
            {state.appliedAt ? 'Applied' : 'Not applied'}
          </span>
        </div>

        <div className="grid gap-3 p-5 sm:grid-cols-2">
          <UploadCard
            kind="avatar"
            title="Server avatar (PFP)"
            hint={settings.allowAvatar === false ? 'Per-server avatars are disabled in settings.' : 'Replaces the bot picture in this server.'}
            value={avatar}
            disabled={settings.allowAvatar === false}
            busy={busy || saving}
            onChange={(event) => pick('avatar', event)}
            onClear={() => setAvatar(null)}
          />
          <UploadCard
            kind="banner"
            title="Server banner"
            hint={settings.allowBanner === false ? 'Per-server banners are disabled in settings.' : 'Shown on the bot profile card in this server.'}
            value={banner}
            disabled={settings.allowBanner === false}
            busy={busy || saving}
            onChange={(event) => pick('banner', event)}
            onClear={() => setBanner(null)}
          />
        </div>

        <div className="grid gap-3 px-5 pb-5 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="bot-nickname">Server nickname</label>
            <input
              id="bot-nickname"
              className="input mt-1.5"
              value={nickname}
              maxLength={32}
              disabled={settings.allowNickname === false}
              placeholder="Orbit"
              onChange={(event) => setNickname(event.target.value)}
            />
          </div>
          <div>
            <label className="label" htmlFor="bot-bio">Bot bio</label>
            <input
              id="bot-bio"
              className="input mt-1.5"
              value={bio}
              maxLength={190}
              disabled={settings.allowBio === false}
              placeholder="Your server's helper"
              onChange={(event) => setBio(event.target.value)}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-ink-200/70 px-5 py-4">
          <button type="button" className="btn-primary" disabled={saving || busy || !enabled} onClick={save}>
            <IconCheck className="h-4 w-4" />
            {saving ? 'Saving…' : 'Save & apply'}
          </button>
          <button type="button" className="btn-secondary" disabled={saving || busy} onClick={reset}>
            <IconRefresh className="h-4 w-4" /> Reset profile
          </button>
          {state.updatedAt ? <span className="text-[11px] text-ink-400">Updated {formatDateTime(state.updatedAt)}</span> : null}
        </div>

        {state.lastError ? (
          <p className="mx-5 mb-5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            Discord rejected the last update: {state.lastError}
          </p>
        ) : null}
      </section>

      <div className="flex items-start gap-2 rounded-2xl border border-ink-200 bg-white p-4 text-xs leading-relaxed text-ink-500">
        <IconInfo className="mt-0.5 h-4 w-4 shrink-0 text-brand-500" />
        <p>
          Images are resized in your browser before upload, then stored with the server so the bot can apply them.
          Per-server profiles require the bot to be in this server and may take a few seconds. Saving an empty
          avatar or banner clears that part of the profile.
        </p>
      </div>
    </div>
  );
}
