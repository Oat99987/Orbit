import sharp from 'sharp';
import { escapeXml } from './placeholders.js';

const FONT = "'Segoe UI', 'DejaVu Sans', Arial, sans-serif";

async function avatarDataUri(url) {
  if (!url) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) return null;
    const mime = res.headers.get('content-type') || 'image/png';
    const buf = Buffer.from(await res.arrayBuffer());
    return `data:${mime.split(';')[0]};base64,${buf.toString('base64')}`;
  } catch {
    return null;
  }
}

async function png(svg) {
  return sharp(Buffer.from(svg), { density: 144 }).png({ compressionLevel: 9 }).toBuffer();
}

/**
 * Render a welcome / goodbye card to PNG.
 * Colors are hex strings; the background is a soft vertical gradient.
 */
export async function renderWelcomeCard({
  username = 'New Member',
  avatarUrl = null,
  guildName = 'Our Server',
  memberCount = 0,
  title = 'Welcome to {server}',
  subtitle = 'Member #{membercount}',
  background = '#0F172A',
  accent = '#22D3EE',
  width = 1000,
  height = 320,
  footer = null,
} = {}) {
  const avatar = await avatarDataUri(avatarUrl);
  const safeTitle = escapeXml(title.replace('{server}', guildName));
  const safeSubtitle = escapeXml(subtitle.replace('{membercount}', String(memberCount)));
  const safeName = escapeXml(username);
  const safeFooter = escapeXml(footer || guildName);

  const avatarMarkup = avatar
    ? `<image href="${avatar}" x="70" y="70" width="180" height="180" clip-path="url(#avatarClip)" preserveAspectRatio="xMidYMid slice" />`
    : `<circle cx="160" cy="160" r="90" fill="${accent}" opacity="0.25" />
       <text x="160" y="186" text-anchor="middle" font-family="${FONT}" font-size="72" font-weight="700" fill="${accent}">${escapeXml(username.slice(0, 1).toUpperCase())}</text>`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${background}" />
      <stop offset="100%" stop-color="#050B14" />
    </linearGradient>
    <linearGradient id="accent" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="${accent}" />
      <stop offset="100%" stop-color="#67E8F9" />
    </linearGradient>
    <clipPath id="avatarClip"><circle cx="160" cy="160" r="90" /></clipPath>
  </defs>
  <rect width="${width}" height="${height}" rx="28" fill="url(#bg)" />
  <circle cx="${width - 40}" cy="30" r="170" fill="${accent}" opacity="0.10" />
  <circle cx="${width - 220}" cy="${height + 40}" r="140" fill="${accent}" opacity="0.06" />
  <rect x="0" y="0" width="10" height="${height}" rx="5" fill="url(#accent)" />
  <circle cx="160" cy="160" r="100" fill="none" stroke="${accent}" stroke-width="4" opacity="0.9" />
  ${avatarMarkup}
  <text x="310" y="128" font-family="${FONT}" font-size="24" font-weight="600" fill="${accent}" letter-spacing="2">${safeTitle}</text>
  <text x="310" y="188" font-family="${FONT}" font-size="46" font-weight="700" fill="#F8FAFC">${safeName}</text>
  <text x="310" y="236" font-family="${FONT}" font-size="24" fill="#94A3B8">${safeSubtitle}</text>
  <text x="310" y="278" font-family="${FONT}" font-size="18" fill="#64748B">${safeFooter}</text>
</svg>`;

  return png(svg);
}

/** Render a level / rank card to PNG. */
export async function renderRankCard({
  username = 'Member',
  avatarUrl = null,
  level = 1,
  rank = 1,
  xp = 0,
  needed = 100,
  percent = 0,
  accent = '#22D3EE',
  background = '#0F172A',
} = {}) {
  const avatar = await avatarDataUri(avatarUrl);
  const safeName = escapeXml(username);
  const barWidth = 640;
  const filled = Math.max(0, Math.min(barWidth, Math.round((barWidth * percent) / 100)));

  const avatarMarkup = avatar
    ? `<image href="${avatar}" x="55" y="55" width="170" height="170" clip-path="url(#avatarClip)" preserveAspectRatio="xMidYMid slice" />`
    : `<circle cx="140" cy="140" r="85" fill="${accent}" opacity="0.25" />
       <text x="140" y="168" text-anchor="middle" font-family="${FONT}" font-size="68" font-weight="700" fill="${accent}">${escapeXml(username.slice(0, 1).toUpperCase())}</text>`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="300" viewBox="0 0 1000 300">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${background}" />
      <stop offset="100%" stop-color="#050B14" />
    </linearGradient>
    <linearGradient id="bar" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="${accent}" />
      <stop offset="100%" stop-color="#67E8F9" />
    </linearGradient>
    <clipPath id="avatarClip"><circle cx="140" cy="140" r="85" /></clipPath>
  </defs>
  <rect width="1000" height="300" rx="26" fill="url(#bg)" />
  <circle cx="960" cy="20" r="150" fill="${accent}" opacity="0.08" />
  <circle cx="140" cy="140" r="95" fill="none" stroke="${accent}" stroke-width="4" opacity="0.85" />
  ${avatarMarkup}
  <text x="270" y="92" font-family="${FONT}" font-size="36" font-weight="700" fill="#F8FAFC">${safeName}</text>
  <text x="270" y="130" font-family="${FONT}" font-size="20" fill="#94A3B8">Rank #${rank}</text>
  <text x="930" y="88" text-anchor="end" font-family="${FONT}" font-size="20" font-weight="600" fill="${accent}">LEVEL ${level}</text>
  <rect x="270" y="176" width="${barWidth}" height="26" rx="13" fill="#1E293B" />
  <rect x="270" y="176" width="${filled}" height="26" rx="13" fill="url(#bar)" />
  <text x="270" y="240" font-family="${FONT}" font-size="19" fill="#94A3B8">${xp} / ${needed} XP</text>
  <text x="910" y="240" text-anchor="end" font-family="${FONT}" font-size="19" font-weight="600" fill="#E2E8F0">${percent}%</text>
</svg>`;

  return png(svg);
}

/** Render an information-channel banner card as a PNG (SVG under the hood). */
export async function renderInfoCard({
  title = 'Server Information',
  subtitle = '',
  guildName = 'Our Server',
  content = '',
  accent = '#22D3EE',
  background = '#0F172A',
  width = 1000,
  height = 260,
} = {}) {
  const safeTitle = escapeXml(title);
  const safeSubtitle = escapeXml(subtitle);
  const safeGuild = escapeXml(guildName);
  const preview = escapeXml(String(content || '').replace(/\s+/g, ' ').slice(0, 110));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${background}" />
      <stop offset="100%" stop-color="#050B14" />
    </linearGradient>
    <linearGradient id="accent" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="${accent}" />
      <stop offset="100%" stop-color="#67E8F9" />
    </linearGradient>
  </defs>
  <rect width="${width}" height="${height}" rx="26" fill="url(#bg)" />
  <circle cx="${width - 70}" cy="30" r="160" fill="${accent}" opacity="0.12" />
  <circle cx="${width - 240}" cy="${height + 50}" r="150" fill="${accent}" opacity="0.07" />
  <rect x="0" y="0" width="10" height="${height}" rx="5" fill="url(#accent)" />
  <circle cx="110" cy="112" r="46" fill="${accent}" opacity="0.18" />
  <circle cx="110" cy="112" r="54" fill="none" stroke="${accent}" stroke-width="3" opacity="0.8" />
  <text x="110" y="126" text-anchor="middle" font-family="${FONT}" font-size="42" font-weight="700" fill="${accent}">i</text>
  <text x="200" y="92" font-family="${FONT}" font-size="22" font-weight="600" fill="${accent}" letter-spacing="2">${safeSubtitle || safeGuild}</text>
  <text x="200" y="142" font-family="${FONT}" font-size="42" font-weight="700" fill="#F8FAFC">${safeTitle}</text>
  <text x="200" y="184" font-family="${FONT}" font-size="19" fill="#94A3B8">${preview}</text>
  <text x="200" y="222" font-family="${FONT}" font-size="15" fill="#64748B">${safeGuild}</text>
</svg>`;
  return png(svg);
}

/** Resize an arbitrary uploaded image into a square emoji-friendly PNG. */
export async function resizeEmoji(buffer, { width = 128, height = 128 } = {}) {
  return sharp(buffer)
    .resize(Math.min(width, 256), Math.min(height, 256), { fit: 'inside', withoutEnlargement: false })
    .png()
    .toBuffer();
}
