import Link from 'next/link';
import { dayKey } from '@orbit/shared';
import { requireGuildAccess } from '@/lib/auth.js';
import { getStore } from '@/lib/store.js';
import { fetchGuildChannels, fetchGuildSummary } from '@/lib/discord.js';
import { SeriesChart, HoursChart, ChannelBars } from '@/components/StatsChart.jsx';
import { formatNumber, compactNumber } from '@/lib/format.js';
import { IconUsers, IconBolt, IconChart, IconSpark, IconArrowRight, IconSliders } from '@/components/Icons.jsx';

export const metadata = { title: 'Statistics' };

const DAYS = 30;

function buildSeries(daily) {
  const today = Date.now();
  return Array.from({ length: DAYS }, (_, index) => {
    const day = dayKey(today - (DAYS - 1 - index) * 86400000);
    const bucket = daily[day] || {};
    return {
      day,
      messages: bucket.messages || 0,
      joins: bucket.joins || 0,
      leaves: bucket.leaves || 0,
      voiceMinutes: bucket.voiceMinutes || 0,
      activeUsers: bucket.activeUsers || 0,
    };
  });
}

const TONES = {
  brand: { ring: 'ring-brand-100', wash: 'from-brand-50', icon: 'bg-brand-100 text-brand-600' },
  emerald: { ring: 'ring-emerald-100', wash: 'from-emerald-50', icon: 'bg-emerald-100 text-emerald-600' },
  violet: { ring: 'ring-violet-100', wash: 'from-violet-50', icon: 'bg-violet-100 text-violet-600' },
  amber: { ring: 'ring-amber-100', wash: 'from-amber-50', icon: 'bg-amber-100 text-amber-600' },
};

function SummaryCard({ label, value, hint, icon: Icon = IconSpark, accent = 'brand' }) {
  const tone = TONES[accent] || TONES.brand;
  return (
    <div className={`rounded-2xl border border-ink-200/70 bg-gradient-to-br ${tone.wash} to-white p-4 shadow-card ring-1 ${tone.ring}`}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-400">{label}</p>
        <span className={`flex h-8 w-8 items-center justify-center rounded-xl ${tone.icon}`}>
          <Icon className="h-4 w-4" />
        </span>
      </div>
      <p className="stat-value mt-2">{value}</p>
      {hint ? <p className="mt-1 text-xs text-ink-400">{hint}</p> : null}
    </div>
  );
}

export default async function StatsPage({ params }) {
  const { guildId } = await params;
  await requireGuildAccess(guildId);

  const store = await getStore();
  const record = store.ensure(guildId);
  const stats = record.data.stats || {};
  const daily = stats.daily || {};
  const series = buildSeries(daily);
  const today = series[series.length - 1];
  const totals = stats.totals || {};

  const [channels, summary] = await Promise.all([
    fetchGuildChannels(guildId),
    fetchGuildSummary(guildId),
  ]);

  const channelNames = new Map(channels.map((channel) => [channel.id, channel.name]));
  const topChannels = Object.entries(stats.channels || {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([id, count]) => ({ id, count, name: channelNames.get(id) || `channel ${id.slice(-4)}` }));

  const hours = Array.from({ length: 24 }, (_, hour) => ({
    hour: String(hour),
    count: Number(stats.hours?.[String(hour)] || 0),
  }));

  const totalMessages = series.reduce((sum, row) => sum + row.messages, 0);
  const totalJoins = series.reduce((sum, row) => sum + row.joins, 0);
  const totalLeaves = series.reduce((sum, row) => sum + row.leaves, 0);
  const netGrowth = totalJoins - totalLeaves;

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="section-title text-brand-600">Server insights</p>
          <h1 className="page-title mt-1">Statistics</h1>
          <p className="page-subtitle">
            Activity from the last {DAYS} days, collected by the statistics module. Times are UTC.
          </p>
        </div>
        <Link href={`/dashboard/${guildId}/f/stats`} className="btn-secondary text-sm">
          <IconSliders className="h-4 w-4" />
          Statistics settings
          <IconArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      {record.features.stats === false ? (
        <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-relaxed text-amber-800">
          The statistics module is currently disabled, so new activity is not being recorded. Existing data is shown below.
        </div>
      ) : null}

      <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard
          label="Members"
          icon={IconUsers}
          value={summary?.memberCount != null ? formatNumber(summary.memberCount) : '—'}
          hint={summary?.memberCount != null ? 'current member count' : 'add DISCORD_TOKEN to load'}
        />
        <SummaryCard label="Messages · 30d" icon={IconBolt} value={compactNumber(totalMessages)} hint={`${formatNumber(today.messages)} today`} accent="emerald" />
        <SummaryCard label="Active today" icon={IconChart} value={formatNumber(today.activeUsers)} hint={`${formatNumber(today.voiceMinutes)} voice minutes`} accent="violet" />
        <SummaryCard
          label="Net growth · 30d"
          icon={IconSpark}
          value={`${netGrowth >= 0 ? '+' : ''}${formatNumber(netGrowth)}`}
          hint={`${formatNumber(totalJoins)} joins · ${formatNumber(totalLeaves)} leaves`}
          accent="amber"
        />
      </div>

      <section className="card mt-5 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-ink-900">Messages & joins</h2>
            <p className="mt-0.5 text-xs text-ink-500">Daily totals over the last {DAYS} days.</p>
          </div>
          <span className="badge-brand">{formatNumber(totals.messages || 0)} all-time messages</span>
        </div>
        <div className="mt-4">
          <SeriesChart
            data={series}
            lines={[
              { key: 'messages', label: 'Messages', color: '#06B6D4', fill: true },
              { key: 'joins', label: 'Joins', color: '#10B981' },
            ]}
          />
        </div>
      </section>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <section className="card p-5">
          <h2 className="text-base font-bold text-ink-900">Peak activity hours</h2>
          <p className="mt-0.5 text-xs text-ink-500">Messages per hour of day (UTC), all time.</p>
          <div className="mt-4">
            <HoursChart hours={hours} />
          </div>
        </section>

        <section className="card p-5">
          <h2 className="text-base font-bold text-ink-900">Top channels</h2>
          <p className="mt-0.5 text-xs text-ink-500">Most messages tracked.</p>
          <div className="mt-4">
            {topChannels.length ? <ChannelBars rows={topChannels} /> : <p className="text-sm text-ink-500">No messages tracked yet.</p>}
          </div>
        </section>
      </div>

      <section className="card mt-5 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-ink-900">Voice activity</h2>
            <p className="mt-0.5 text-xs text-ink-500">Minutes tracked in voice channels per day.</p>
          </div>
          <span className="badge-muted">{formatNumber(totals.voiceMinutes || 0)} minutes all-time</span>
        </div>
        <div className="mt-4">
          <SeriesChart
            data={series}
            lines={[{ key: 'voiceMinutes', label: 'Voice minutes', color: '#8B5CF6', fill: true }]}
          />
        </div>
      </section>

      <p className="mt-6 text-xs leading-relaxed text-ink-400">
        Statistics are stored inside this server’s record and mirrored to SQLite. You can clear them from the Data & privacy page by removing stored data.
      </p>
    </div>
  );
}
