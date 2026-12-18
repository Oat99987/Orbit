'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useToast } from '@/components/ToastProvider.jsx';
import {
  IconBolt, IconCheck, IconInfo, IconPalette, IconRefresh, IconSpark,
} from '@/components/Icons.jsx';

const MAX_EMBEDS = 10;

let sequence = 0;
function uid() {
  sequence += 1;
  return `e${Date.now().toString(36)}${sequence}`;
}

function emptyEmbed(color) {
  return {
    uid: uid(),
    color: color || '#22D3EE',
    title: '',
    url: '',
    description: '',
    author: { name: '', url: '', icon_url: '' },
    fields: [],
    image: '',
    thumbnail: '',
    footer: { text: '', icon_url: '' },
    timestamp: false,
  };
}

function normaliseEmbed(raw, color) {
  const embed = emptyEmbed(raw?.color || color);
  embed.title = raw?.title || '';
  embed.url = raw?.url || '';
  embed.description = raw?.description || '';
  embed.image = raw?.image || '';
  embed.thumbnail = raw?.thumbnail || '';
  embed.timestamp = Boolean(raw?.timestamp);
  embed.author = {
    name: raw?.author?.name || '',
    url: raw?.author?.url || '',
    icon_url: raw?.author?.icon_url || '',
  };
  embed.footer = {
    text: raw?.footer?.text || '',
    icon_url: raw?.footer?.icon_url || '',
  };
  embed.fields = (Array.isArray(raw?.fields) ? raw.fields : []).map((field) => ({
    name: field?.name || '',
    value: field?.value || '',
    inline: Boolean(field?.inline),
  }));
  return embed;
}

function cleanEmbed(embed) {
  const out = {};
  if (embed.color) out.color = embed.color;
  if (embed.title.trim()) out.title = embed.title.trim();
  if (embed.url.trim()) out.url = embed.url.trim();
  if (embed.description.trim()) out.description = embed.description.trim();
  if (embed.author.name.trim()) {
    out.author = { name: embed.author.name.trim() };
    if (embed.author.url.trim()) out.author.url = embed.author.url.trim();
    if (embed.author.icon_url.trim()) out.author.icon_url = embed.author.icon_url.trim();
  }
  const fields = embed.fields
    .filter((field) => field.name.trim() || field.value.trim())
    .map((field) => ({
      name: field.name.trim() || '\u200b',
      value: field.value.trim() || '\u200b',
      inline: Boolean(field.inline),
    }));
  if (fields.length) out.fields = fields;
  if (embed.image.trim()) out.image = embed.image.trim();
  if (embed.thumbnail.trim()) out.thumbnail = embed.thumbnail.trim();
  if (embed.footer.text.trim()) {
    out.footer = { text: embed.footer.text.trim() };
    if (embed.footer.icon_url.trim()) out.footer.icon_url = embed.footer.icon_url.trim();
  }
  if (embed.timestamp) out.timestamp = true;
  return out;
}

function discohookExport(content, embeds) {
  const data = {};
  if (content.trim()) data.content = content.trim();
  const clean = embeds.map(cleanEmbed).filter((embed) => Object.keys(embed).length);
  if (clean.length) data.embeds = clean;
  return { messages: [{ data }] };
}

/** Accept Discohook exports, plain `{ content, embeds }`, or a single embed. */
function readImport(raw, color) {
  let data = raw;
  if (Array.isArray(raw?.messages) && raw.messages.length) data = raw.messages[0]?.data || raw.messages[0];
  else if (raw?.data && typeof raw.data === 'object') data = raw.data;
  else if (Array.isArray(raw) && raw.length) data = raw[0]?.data || raw[0];

  let embeds = [];
  if (Array.isArray(data?.embeds)) embeds = data.embeds;
  else if (data && (data.title || data.description || data.fields)) embeds = [data];

  return {
    content: typeof data?.content === 'string' ? data.content : '',
    embeds: embeds.slice(0, MAX_EMBEDS).map((embed) => normaliseEmbed(embed, color)),
    componentsV2: typeof data?.componentsV2 === 'boolean' ? data.componentsV2 : undefined,
  };
}

function StudioEmbedPreview({ embed, index }) {
  const color = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(embed.color) ? embed.color : '#22D3EE';
  const fields = embed.fields.filter((field) => field.name.trim() || field.value.trim());
  const empty = !embed.title && !embed.description && !fields.length && !embed.image && !embed.author.name;
  return (
    <div className="rounded-lg bg-[#2B2D31] p-4 text-[#DBDEE1] shadow" style={{ borderLeft: `4px solid ${color}` }}>
      {embed.author.name ? (
        <p className="mb-1 flex items-center gap-1.5 text-xs text-[#DBDEE1]">
          {embed.author.icon_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={embed.author.icon_url} alt="" className="h-4 w-4 rounded-full object-cover" onError={(event) => { event.currentTarget.style.display = 'none'; }} />
          ) : null}
          <span className={embed.author.url ? 'text-[#00A8FC]' : ''}>{embed.author.name}</span>
        </p>
      ) : null}
      {embed.title ? (
        <p className={`text-base font-semibold text-white ${embed.url ? 'text-[#00A8FC]' : ''}`}>{embed.title}</p>
      ) : null}
      {embed.description ? (
        <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-[#DBDEE1]">{embed.description}</p>
      ) : null}
      {fields.length ? (
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {fields.map((field, fieldIndex) => (
            <div key={fieldIndex} className={field.inline ? '' : 'sm:col-span-2'}>
              <p className="text-xs font-semibold text-white">{field.name || '\u200b'}</p>
              <p className="whitespace-pre-wrap text-xs text-[#B5BAC1]">{field.value || '\u200b'}</p>
            </div>
          ))}
        </div>
      ) : null}
      {embed.image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={embed.image} alt="" className="mt-3 max-h-56 w-full rounded-lg object-cover" onError={(event) => { event.currentTarget.style.display = 'none'; }} />
      ) : null}
      {embed.thumbnail ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={embed.thumbnail} alt="" className="mt-3 h-16 w-16 rounded-lg object-cover" onError={(event) => { event.currentTarget.style.display = 'none'; }} />
      ) : null}
      {embed.footer.text || embed.timestamp ? (
        <p className="mt-3 flex items-center gap-1.5 border-t border-white/10 pt-2 text-[11px] text-[#949BA4]">
          {embed.footer.icon_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={embed.footer.icon_url} alt="" className="h-4 w-4 rounded-full object-cover" onError={(event) => { event.currentTarget.style.display = 'none'; }} />
          ) : null}
          <span>{embed.footer.text}</span>
          {embed.timestamp ? <span>• {new Date().toLocaleString()}</span> : null}
        </p>
      ) : null}
      {empty ? <p className="text-sm text-[#949BA4]">Embed {index + 1} is empty — start typing.</p> : null}
    </div>
  );
}

function DiscordPreview({ content, embeds }) {
  return (
    <div className="space-y-2 rounded-2xl bg-[#313338] p-4">
      <div className="flex items-start gap-3">
        <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#5865F2] text-sm font-bold text-white">O</div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-white">Orbit <span className="ml-1 rounded bg-[#5865F2] px-1 py-0.5 text-[9px] font-bold uppercase text-white">Bot</span></p>
          {content.trim() ? <p className="whitespace-pre-wrap break-words text-sm text-[#DBDEE1]">{content}</p> : null}
          <div className="mt-1 space-y-2">
            {embeds.length ? embeds.map((embed, index) => (
              <StudioEmbedPreview key={embed.uid || index} embed={embed} index={index} />
            )) : (
              <p className="text-xs text-[#949BA4]">Your message preview appears here.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function TextField({ label, value, onChange, placeholder, maxLength, mono }) {
  return (
    <div>
      <label className="label">{label}</label>
      <input
        className={`input mt-1.5 ${mono ? 'font-mono text-xs' : ''}`}
        value={value}
        maxLength={maxLength}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

function EmbedEditor({ embed, onChange, onRemove, onDuplicate, onMove, index, total }) {
  const set = (patch) => onChange({ ...embed, ...patch });
  const setAuthor = (patch) => set({ author: { ...embed.author, ...patch } });
  const setFooter = (patch) => set({ footer: { ...embed.footer, ...patch } });

  function updateField(fieldIndex, patch) {
    const fields = embed.fields.map((field, i) => (i === fieldIndex ? { ...field, ...patch } : field));
    set({ fields });
  }
  function addField() {
    if (embed.fields.length >= 25) return;
    set({ fields: [...embed.fields, { name: '', value: '', inline: false }] });
  }
  function removeField(fieldIndex) {
    set({ fields: embed.fields.filter((_, i) => i !== fieldIndex) });
  }

  return (
    <div className="space-y-4 rounded-2xl border border-ink-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-ink-900">Embed {index + 1}</p>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className="btn-ghost px-2 py-1 text-xs" disabled={index === 0} onClick={() => onMove(index, -1)}>↑</button>
          <button type="button" className="btn-ghost px-2 py-1 text-xs" disabled={index === total - 1} onClick={() => onMove(index, 1)}>↓</button>
          <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={onDuplicate}>Duplicate</button>
          <button type="button" className="btn-ghost px-2 py-1 text-xs text-rose-600 hover:text-rose-700" disabled={total === 1} onClick={onRemove}>Remove</button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="Title" value={embed.title} maxLength={256} placeholder="Announcement" onChange={(title) => set({ title })} />
        <TextField label="Title URL" value={embed.url} maxLength={2048} placeholder="https://…" onChange={(url) => set({ url })} />
      </div>

      <div>
        <label className="label">Description</label>
        <textarea
          rows={3}
          className="input mt-1.5 resize-y"
          value={embed.description}
          maxLength={4096}
          placeholder="Something worth sharing."
          onChange={(event) => set({ description: event.target.value })}
        />
      </div>

      <div className="flex flex-wrap items-end gap-4">
        <div>
          <label className="label">Accent</label>
          <div className="mt-1.5 flex gap-2">
            <input
              type="color"
              value={/^#[0-9a-f]{6}$/i.test(embed.color) ? embed.color : '#22D3EE'}
              onChange={(event) => set({ color: event.target.value })}
              className="h-10 w-12 cursor-pointer rounded-xl border border-ink-200 bg-white p-1 shadow-sm"
            />
            <input className="input w-28 font-mono text-xs uppercase" value={embed.color} onChange={(event) => set({ color: event.target.value })} />
          </div>
        </div>
        <label className="flex cursor-pointer items-center gap-2 pb-2 text-sm text-ink-700">
          <input type="checkbox" className="h-4 w-4 rounded border-ink-300 text-brand-500" checked={embed.timestamp} onChange={(event) => set({ timestamp: event.target.checked })} />
          Timestamp
        </label>
      </div>

      <fieldset className="rounded-xl border border-ink-200 p-3">
        <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-ink-400">Author</legend>
        <div className="grid gap-3 sm:grid-cols-3">
          <TextField label="Name" value={embed.author.name} maxLength={256} onChange={(name) => setAuthor({ name })} />
          <TextField label="URL" value={embed.author.url} maxLength={2048} onChange={(url) => setAuthor({ url })} />
          <TextField label="Icon URL" value={embed.author.icon_url} maxLength={2048} onChange={(icon_url) => setAuthor({ icon_url })} />
        </div>
      </fieldset>

      <div>
        <div className="flex items-center justify-between">
          <label className="label">Fields</label>
          <button type="button" className="btn-ghost px-2 py-1 text-xs" disabled={embed.fields.length >= 25} onClick={addField}>+ Add field</button>
        </div>
        <div className="mt-2 space-y-2">
          {embed.fields.map((field, fieldIndex) => (
            <div key={fieldIndex} className="rounded-xl border border-ink-200 bg-ink-50/50 p-3">
              <div className="grid gap-2 sm:grid-cols-2">
                <input className="input" value={field.name} maxLength={256} placeholder="Field name" onChange={(event) => updateField(fieldIndex, { name: event.target.value })} />
                <input className="input" value={field.value} maxLength={1024} placeholder="Field value" onChange={(event) => updateField(fieldIndex, { value: event.target.value })} />
              </div>
              <div className="mt-2 flex items-center justify-between">
                <label className="flex cursor-pointer items-center gap-2 text-xs text-ink-600">
                  <input type="checkbox" className="h-3.5 w-3.5 rounded border-ink-300 text-brand-500" checked={field.inline} onChange={(event) => updateField(fieldIndex, { inline: event.target.checked })} />
                  Inline
                </label>
                <button type="button" className="text-xs font-medium text-rose-600 hover:text-rose-700" onClick={() => removeField(fieldIndex)}>Remove</button>
              </div>
            </div>
          ))}
          {!embed.fields.length ? <p className="text-xs text-ink-400">No fields yet.</p> : null}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="Image URL" value={embed.image} maxLength={2048} placeholder="https://…" onChange={(image) => set({ image })} />
        <TextField label="Thumbnail URL" value={embed.thumbnail} maxLength={2048} placeholder="https://…" onChange={(thumbnail) => set({ thumbnail })} />
      </div>

      <fieldset className="rounded-xl border border-ink-200 p-3">
        <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-ink-400">Footer</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="Text" value={embed.footer.text} maxLength={2048} onChange={(text) => setFooter({ text })} />
          <TextField label="Icon URL" value={embed.footer.icon_url} maxLength={2048} onChange={(icon_url) => setFooter({ icon_url })} />
        </div>
      </fieldset>
    </div>
  );
}

export default function EmbedStudio({ guildId, channels = [], defaultChannelId, defaultColor, defaultComponentsV2 = false, initialTemplates = [] }) {
  const { toast } = useToast();
  const [channelId, setChannelId] = useState(defaultChannelId || channels[0]?.id || '');
  const [messageId, setMessageId] = useState('');
  const [content, setContent] = useState('');
  const [embeds, setEmbeds] = useState(() => [emptyEmbed(defaultColor)]);
  const [componentsV2, setComponentsV2] = useState(Boolean(defaultComponentsV2));
  const [templates, setTemplates] = useState(initialTemplates);
  const [templateId, setTemplateId] = useState('');
  const [templateName, setTemplateName] = useState('');
  const [tab, setTab] = useState('visual');
  const [jsonText, setJsonText] = useState('');
  const [jsonError, setJsonError] = useState('');
  const [sending, setSending] = useState(false);
  const [saving, setSaving] = useState(false);
  const [restored, setRestored] = useState(false);

  const draftKey = `orbit:embedstudio:${guildId}`;

  // Restore a local draft once per server.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(draftKey);
      if (!raw) return;
      const draft = JSON.parse(raw);
      if (draft?.content) setContent(draft.content);
      if (Array.isArray(draft?.embeds) && draft.embeds.length) {
        setEmbeds(draft.embeds.slice(0, MAX_EMBEDS).map((embed) => normaliseEmbed(embed, defaultColor)));
      }
      if (draft?.channelId) setChannelId(draft.channelId);
      if (typeof draft?.componentsV2 === 'boolean') setComponentsV2(draft.componentsV2);
      setRestored(true);
    } catch {
      /* ignore a corrupt draft */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey]);

  // Debounced autosave keeps typing snappy.
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(draftKey, JSON.stringify({
          channelId,
          content,
          componentsV2,
          embeds: embeds.map((embed) => ({ ...embed, uid: undefined })),
        }));
      } catch {
        /* storage full or blocked */
      }
    }, 500);
    return () => clearTimeout(timer);
  }, [channelId, content, componentsV2, embeds, draftKey]);

  const payload = useMemo(() => ({
    content,
    embeds: embeds.map(cleanEmbed).filter((embed) => Object.keys(embed).length),
    componentsV2: Boolean(componentsV2),
  }), [content, componentsV2, embeds]);

  const updateEmbed = useCallback((index, next) => {
    setEmbeds((current) => current.map((embed, i) => (i === index ? next : embed)));
  }, []);

  function addEmbed() {
    if (embeds.length >= MAX_EMBEDS) {
      toast(`Discord allows at most ${MAX_EMBEDS} embeds per message.`, 'error');
      return;
    }
    setEmbeds((current) => [...current, emptyEmbed(defaultColor)]);
  }

  function removeEmbed(index) {
    setEmbeds((current) => (current.length === 1 ? current : current.filter((_, i) => i !== index)));
  }

  function duplicateEmbed(index) {
    if (embeds.length >= MAX_EMBEDS) return;
    setEmbeds((current) => {
      const copy = normaliseEmbed(cleanEmbed(current[index]), defaultColor);
      return [...current.slice(0, index + 1), copy, ...current.slice(index + 1)];
    });
  }

  function moveEmbed(index, direction) {
    const target = index + direction;
    if (target < 0 || target >= embeds.length) return;
    setEmbeds((current) => {
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  function openJson() {
    setJsonText(JSON.stringify(discohookExport(content, embeds), null, 2));
    setJsonError('');
    setTab('json');
  }

  function applyJson() {
    try {
      const parsed = JSON.parse(jsonText);
      const imported = readImport(parsed, defaultColor);
      setContent(imported.content);
      if (typeof imported.componentsV2 === 'boolean') setComponentsV2(imported.componentsV2);
      setEmbeds(imported.embeds.length ? imported.embeds : [emptyEmbed(defaultColor)]);
      setJsonError('');
      setTab('visual');
      toast('JSON imported.');
    } catch (error) {
      setJsonError(error.message || 'That is not valid JSON.');
    }
  }

  async function copyExport() {
    try {
      await navigator.clipboard.writeText(JSON.stringify(discohookExport(content, embeds), null, 2));
      toast('Discohook-compatible JSON copied.');
    } catch {
      openJson();
    }
  }

  async function send() {
    if (!channelId) return toast('Choose a channel first.', 'error');
    if (!payload.content.trim() && !payload.embeds.length) return toast('Add a message or an embed first.', 'error');
    setSending(true);
    try {
      const response = await fetch(`/api/guilds/${guildId}/jobs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'send_embed_studio',
          payload: {
            channelId,
            messageId: messageId.trim() || undefined,
            content: payload.content,
            embeds: payload.embeds,
            componentsV2: payload.componentsV2,
          },
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not queue the message');
      toast(messageId.trim() ? 'Edit queued — the bot will update the message shortly.' : 'Queued — the bot will post it within a few seconds.');
    } catch (error) {
      toast(error.message || 'Could not queue the message.', 'error');
    } finally {
      setSending(false);
    }
  }

  async function saveTemplate() {
    if (!templateName.trim()) return toast('Name the template first.', 'error');
    if (!payload.content.trim() && !payload.embeds.length) return toast('Nothing to save yet.', 'error');
    setSaving(true);
    try {
      const response = await fetch(`/api/guilds/${guildId}/embed-templates`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: templateId || undefined, name: templateName.trim(), payload }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not save the template');
      setTemplates((current) => [...current.filter((template) => template.id !== data.template.id), data.template]);
      setTemplateId(data.template.id);
      toast(`Saved template “${data.template.name}”.`);
    } catch (error) {
      toast(error.message || 'Could not save the template.', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function deleteTemplate() {
    if (!templateId) return;
    try {
      const response = await fetch(`/api/guilds/${guildId}/embed-templates?id=${encodeURIComponent(templateId)}`, { method: 'DELETE' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not delete the template');
      setTemplates((current) => current.filter((template) => template.id !== templateId));
      setTemplateId('');
      setTemplateName('');
      toast('Template deleted.');
    } catch (error) {
      toast(error.message || 'Could not delete the template.', 'error');
    }
  }

  function loadTemplate(id) {
    const template = templates.find((entry) => entry.id === id);
    setTemplateId(id);
    if (!template) return;
    setTemplateName(template.name);
    const imported = readImport(template.payload, defaultColor);
    setContent(imported.content);
    setComponentsV2(typeof imported.componentsV2 === 'boolean' ? imported.componentsV2 : Boolean(defaultComponentsV2));
    setEmbeds(imported.embeds.length ? imported.embeds : [emptyEmbed(defaultColor)]);
    setRestored(false);
    toast(`Loaded “${template.name}”.`);
  }

  function reset() {
    setContent('');
    setEmbeds([emptyEmbed(defaultColor)]);
    setComponentsV2(Boolean(defaultComponentsV2));
    setMessageId('');
    setTemplateId('');
    setTemplateName('');
    setRestored(false);
    try { localStorage.removeItem(draftKey); } catch { /* ignore */ }
  }

  return (
    <section className="card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-200/70 px-5 py-4">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-brand-50 text-brand-600 ring-1 ring-brand-100">
            <IconPalette className="h-4 w-4" />
          </span>
          <div>
            <h2 className="text-sm font-bold text-ink-900">Embed Studio</h2>
            <p className="text-xs text-ink-500">Discohook-style composer · multiple embeds, JSON, templates.</p>
          </div>
        </div>
        <span className="badge-brand"><IconBolt className="h-3 w-3" /> Sent through the bot</span>
      </div>

      {restored ? (
        <div className="flex items-center justify-between gap-3 border-b border-amber-200 bg-amber-50 px-5 py-2 text-xs text-amber-800">
          <span>Restored your local draft for this server.</span>
          <button type="button" className="font-semibold underline" onClick={() => setRestored(false)}>Dismiss</button>
        </div>
      ) : null}

      <div className="grid items-start gap-6 p-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="studio-channel">Channel</label>
              <div className="mt-1.5">
                {channels.length ? (
                  <select id="studio-channel" className="input cursor-pointer" value={channelId} onChange={(event) => setChannelId(event.target.value)}>
                    <option value="">Choose a channel…</option>
                    {channels.map((channel) => (
                      <option key={channel.id} value={channel.id}>
                        {channel.type === 4 ? '▸' : channel.type === 2 ? '◉' : '#'} {channel.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input id="studio-channel" className="input font-mono text-xs" value={channelId} onChange={(event) => setChannelId(event.target.value)} placeholder="Channel ID" />
                )}
              </div>
            </div>
            <div>
              <label className="label" htmlFor="studio-message">Edit existing message <span className="font-normal text-ink-400">(optional)</span></label>
              <input id="studio-message" className="input mt-1.5 font-mono text-xs" value={messageId} onChange={(event) => setMessageId(event.target.value)} placeholder="Message ID to edit instead of send" />
            </div>
          </div>

          <div>
            <label className="label">Message content</label>
            <textarea rows={2} className="input mt-1.5 resize-y" value={content} maxLength={2000} placeholder="Optional text above the embeds." onChange={(event) => setContent(event.target.value)} />
            <p className="help">{content.length}/2000 characters.</p>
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
                Renders the content and embeds inside a modern container with an accent colour instead of a classic embed message.
              </span>
            </span>
          </label>

          <div className="flex items-center justify-between">
            <div className="flex rounded-xl border border-ink-200 bg-white p-1 text-xs font-semibold">
              <button type="button" className={`rounded-lg px-3 py-1.5 ${tab === 'visual' ? 'bg-brand-50 text-brand-700' : 'text-ink-500'}`} onClick={() => setTab('visual')}>Visual</button>
              <button type="button" className={`rounded-lg px-3 py-1.5 ${tab === 'json' ? 'bg-brand-50 text-brand-700' : 'text-ink-500'}`} onClick={openJson}>JSON</button>
            </div>
            <div className="flex gap-2">
              <button type="button" className="btn-secondary px-3 py-1.5 text-xs" onClick={copyExport}>Copy JSON</button>
              <button type="button" className="btn-secondary px-3 py-1.5 text-xs" disabled={embeds.length >= MAX_EMBEDS} onClick={addEmbed}>+ Embed</button>
            </div>
          </div>

          {tab === 'visual' ? (
            <div className="space-y-3">
              {embeds.map((embed, index) => (
                <EmbedEditor
                  key={embed.uid}
                  embed={embed}
                  index={index}
                  total={embeds.length}
                  onChange={(next) => updateEmbed(index, next)}
                  onRemove={() => removeEmbed(index)}
                  onDuplicate={() => duplicateEmbed(index)}
                  onMove={moveEmbed}
                />
              ))}
            </div>
          ) : (
            <div className="space-y-2">
              <textarea
                rows={18}
                className="input w-full resize-y font-mono text-xs"
                value={jsonText}
                spellCheck={false}
                onChange={(event) => setJsonText(event.target.value)}
                placeholder='{ "messages": [{ "data": { "content": "Hi", "embeds": [] } }] }'
              />
              {jsonError ? <p className="text-xs text-rose-600">{jsonError}</p> : null}
              <p className="help">Paste a Discohook export, a plain {'{ content, embeds }'} object, or a single embed. Fields are clamped to Discord limits on send.</p>
              <div className="flex gap-2">
                <button type="button" className="btn-primary px-3 py-1.5 text-xs" onClick={applyJson}>Apply JSON</button>
                <button type="button" className="btn-secondary px-3 py-1.5 text-xs" onClick={openJson}>Reformat</button>
              </div>
            </div>
          )}

          <div className="rounded-2xl border border-ink-200 bg-ink-50/60 p-4">
            <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-400">Templates</p>
            <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
              <select className="input cursor-pointer" value={templateId} onChange={(event) => loadTemplate(event.target.value)}>
                <option value="">{templates.length ? 'Load a template…' : 'No templates yet'}</option>
                {templates.map((template) => (
                  <option key={template.id} value={template.id}>{template.name}</option>
                ))}
              </select>
              <button type="button" className="btn-secondary" disabled={!templateId} onClick={deleteTemplate}>Delete</button>
              <button type="button" className="btn-secondary" onClick={reset}><IconRefresh className="h-4 w-4" /> Reset</button>
            </div>
            <div className="mt-2 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
              <input className="input" value={templateName} maxLength={60} placeholder="Template name" onChange={(event) => setTemplateName(event.target.value)} />
              <button type="button" className="btn-secondary" disabled={saving} onClick={saveTemplate}>{saving ? 'Saving…' : 'Save template'}</button>
            </div>
          </div>

          <button type="button" className="btn-primary w-full" disabled={sending} onClick={send}>
            {sending ? 'Queuing…' : messageId.trim() ? 'Queue edit' : 'Send to Discord'}
          </button>
        </div>

        <div className="xl:sticky xl:top-20">
          <p className="section-title mb-2 flex items-center gap-1.5">
            <IconSpark className="h-3.5 w-3.5 text-brand-500" /> Live preview
          </p>
          <DiscordPreview content={content} embeds={embeds} />
          <div className="mt-3 flex items-start gap-1.5 text-[11px] leading-relaxed text-ink-400">
            <IconInfo className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>Up to 10 embeds and 25 fields each. Images must be public HTTPS URLs. Sending is queued so the bot can use its own permissions.</span>
          </div>
          <div className="mt-2 flex items-center gap-1.5 text-[11px] text-emerald-600">
            <IconCheck className="h-3.5 w-3.5" /> Draft autosaves in this browser.
          </div>
        </div>
      </div>
    </section>
  );
}
