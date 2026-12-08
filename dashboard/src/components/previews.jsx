'use client';

function fill(text, extra = {}) {
  const map = {
    server: 'Orbit Community',
    membercount: '1,284',
    username: 'aster',
    user: 'Aster',
    level: '12',
    target: 'Kai',
    ...extra,
  };
  return String(text ?? '').replace(/\{(\w+)\}/g, (match, key) => (map[key] !== undefined ? map[key] : match));
}

function safeColor(value, fallback) {
  return /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(String(value || '')) ? value : fallback;
}

export function WelcomePreview({ values }) {
  const bg = safeColor(values.welcomeCardBg, '#0F172A');
  const accent = safeColor(values.welcomeCardAccent, '#22D3EE');
  return (
    <div className="space-y-3">
      <div
        className="overflow-hidden rounded-2xl p-5 text-white shadow-sm"
        style={{ background: `radial-gradient(circle at 88% 6%, ${accent}66, transparent 46%), ${bg}` }}
      >
        <div className="flex items-center gap-4">
          <div
            className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full text-lg font-semibold"
            style={{ border: `2px solid ${accent}`, background: 'rgba(255,255,255,0.08)' }}
          >
            A
          </div>
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em]" style={{ color: accent }}>
              {fill(values.welcomeCardSubtitle || 'Member #{membercount}')}
            </p>
            <h4 className="mt-0.5 truncate text-lg font-semibold">{fill(values.welcomeCardTitle || 'Welcome to {server}')}</h4>
            <p className="text-sm text-slate-300">aster just joined</p>
          </div>
        </div>
        <p className="mt-4 border-t border-white/10 pt-3 text-sm leading-relaxed text-slate-200">
          {fill(values.welcomeMessage || 'Welcome {user} to **{server}**!')}
        </p>
      </div>
      <p className="text-[11px] leading-relaxed text-ink-400">
        Preview of the generated welcome card. Placeholders like {'{user}'} and {'{server}'} are filled at runtime.
      </p>
    </div>
  );
}

export function RankPreview({ values }) {
  const accent = safeColor(values.cardAccent, '#22D3EE');
  return (
    <div className="space-y-3">
      <div
        className="rounded-2xl p-5 text-white shadow-sm"
        style={{ background: `linear-gradient(135deg, #0F172A 0%, #111C33 62%, ${accent}44 160%)` }}
      >
        <div className="flex items-center gap-4">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-white/10 text-lg font-semibold ring-2" style={{ '--tw-ring-color': accent }}>
            A
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-2">
              <h4 className="truncate text-base font-semibold">aster</h4>
              <span className="rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: `${accent}33`, color: accent }}>
                LEVEL 12
              </span>
            </div>
            <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-white/10">
              <div className="h-full rounded-full" style={{ width: '68%', background: `linear-gradient(90deg, ${accent}, #67E8F9)` }} />
            </div>
            <div className="mt-1 flex justify-between text-[11px] text-slate-400">
              <span>4,820 XP</span>
              <span>680 / 1,000 to level 13</span>
            </div>
          </div>
        </div>
      </div>
      <p className="text-[11px] leading-relaxed text-ink-400">Rank card preview using your accent colour.</p>
    </div>
  );
}

function parseFields(raw) {
  return String(raw || '')
    .split('|')
    .map((chunk) => chunk.trim())
    .filter(Boolean)
    .map((chunk) => {
      const index = chunk.indexOf(':');
      if (index === -1) return { name: chunk.slice(0, 30), value: '—', inline: false };
      return {
        name: chunk.slice(0, index).trim(),
        value: chunk.slice(index + 1).trim(),
        inline: false,
      };
    })
    .slice(0, 8);
}

export function EmbedPreview({ values }) {
  const color = safeColor(values.color, '#22D3EE');
  const fields = parseFields(values.fields);
  const hasBody = values.title || values.description || fields.length || values.image;
  return (
    <div
      className="rounded-xl bg-[#2B2D31] p-4 text-[#DBDEE1] shadow-sm"
      style={{ borderLeft: `4px solid ${color}` }}
    >
      {!hasBody ? (
        <p className="text-sm text-[#949BA4]">Your embed preview will appear here as you type.</p>
      ) : (
        <>
          {values.title ? <h4 className="text-base font-semibold text-white">{values.title}</h4> : null}
          {values.description ? <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-[#DBDEE1]">{values.description}</p> : null}
          {fields.length ? (
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {fields.map((field, index) => (
                <div key={index}>
                  <p className="text-xs font-semibold text-white">{field.name}</p>
                  <p className="whitespace-pre-wrap text-xs text-[#B5BAC1]">{field.value}</p>
                </div>
              ))}
            </div>
          ) : null}
          {values.image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={values.image} alt="" className="mt-3 max-h-48 w-full rounded-lg object-cover" onError={(event) => { event.currentTarget.style.display = 'none'; }} />
          ) : null}
          {values.footer ? <p className="mt-3 border-t border-white/10 pt-2 text-[11px] text-[#949BA4]">{values.footer}</p> : null}
        </>
      )}
    </div>
  );
}

export function PreviewPanel({ featureKey, values }) {
  if (featureKey === 'welcome') {
    return (
      <div className="card p-4">
        <p className="section-title mb-3">Live preview</p>
        <WelcomePreview values={values} />
      </div>
    );
  }
  if (featureKey === 'levels') {
    return (
      <div className="card p-4">
        <p className="section-title mb-3">Rank card preview</p>
        <RankPreview values={values} />
      </div>
    );
  }
  if (featureKey === 'embeds') {
    return (
      <div className="card p-4">
        <p className="section-title mb-3">Embed preview</p>
        <EmbedPreview values={{ ...values, description: values.description || 'This is what an embed looks like.' }} />
      </div>
    );
  }
  if (featureKey === 'infoChannel') {
    return (
      <div className="card p-4">
        <p className="section-title mb-3">Embed preview</p>
        <EmbedPreview values={{
          title: values.title || 'Server Information',
          description: values.content || 'Welcome to the server!',
          color: values.color,
        }} />
      </div>
    );
  }
  return null;
}
