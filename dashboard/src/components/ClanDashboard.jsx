'use client';

import { useMemo, useState } from 'react';
import { useToast } from '@/components/ToastProvider.jsx';
import { formatDateTime } from '@/lib/format.js';
import {
  IconBolt, IconChart, IconCheck, IconClock, IconInfo, IconPalette, IconRefresh,
  IconShield, IconSpark, IconUsers,
} from '@/components/Icons.jsx';

const AUTO_TYPES = [
  { value: '', label: 'Manual only' },
  { value: 'points', label: 'Clan points' },
  { value: 'xp', label: 'Clan XP' },
  { value: 'messages', label: 'Messages' },
  { value: 'voiceMinutes', label: 'Voice minutes' },
];

const TABS = [
  { key: 'overview', label: 'Overview', icon: IconSpark },
  { key: 'progression', label: 'Ranks & medals', icon: IconShield },
  { key: 'activities', label: 'Wars & quests', icon: IconBolt },
  { key: 'perks', label: 'Treasury & analytics', icon: IconChart },
  { key: 'roster', label: 'Roster', icon: IconUsers },
];

function freshRank(count) {
  return {
    id: '',
    name: `Rank ${count + 1}`,
    order: count,
    roleId: null,
    minXp: 0,
    minPoints: 0,
    color: '#22D3EE',
    description: '',
  };
}

function freshMedal(count) {
  return {
    id: '',
    name: `Medal ${count + 1}`,
    icon: '🎖️',
    description: '',
    roleId: null,
    autoRule: null,
  };
}

function Stat({ label, value, hint }) {
  return (
    <div className="rounded-2xl border border-ink-200 bg-white p-3 shadow-sm">
      <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-ink-400">{label}</p>
      <p className="mt-1 text-xl font-bold text-ink-900">{value}</p>
      {hint ? <p className="text-[11px] text-ink-400">{hint}</p> : null}
    </div>
  );
}

function Progress({ value = 0, max = 1, tone = 'brand' }) {
  const percent = Math.max(0, Math.min(100, Math.round(((Number(value) || 0) / Math.max(1, Number(max) || 1)) * 100)));
  const colors = {
    brand: 'bg-brand-500',
    amber: 'bg-amber-500',
    emerald: 'bg-emerald-500',
    rose: 'bg-rose-500',
  };
  return (
    <div className="h-2 overflow-hidden rounded-full bg-ink-100">
      <div className={`h-full rounded-full ${colors[tone] || colors.brand} transition-all`} style={{ width: `${percent}%` }} />
    </div>
  );
}

function RankRow({ rank, index, roles, onChange, onRemove, canRemove }) {
  const set = (patch) => onChange({ ...rank, ...patch });
  return (
    <div className="rounded-xl border border-ink-200 bg-ink-50/40 p-3">
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_5rem_5rem_4rem]">
        <input className="input" value={rank.name} maxLength={40} placeholder="Rank name" onChange={(event) => set({ name: event.target.value })} />
        <select className="input cursor-pointer" value={rank.roleId || ''} onChange={(event) => set({ roleId: event.target.value || null })}>
          <option value="">No role</option>
          {roles.map((role) => (
            <option key={role.id} value={role.id}>@{role.name}</option>
          ))}
        </select>
        <input className="input" type="number" min="0" value={rank.minXp} title="Minimum clan XP" onChange={(event) => set({ minXp: Number(event.target.value) })} />
        <input className="input" type="number" min="0" value={rank.minPoints} title="Minimum clan points" onChange={(event) => set({ minPoints: Number(event.target.value) })} />
        <input className="input h-10 w-full cursor-pointer p-1" type="color" value={/^#[0-9a-f]{6}$/i.test(rank.color) ? rank.color : '#22D3EE'} onChange={(event) => set({ color: event.target.value })} />
      </div>
      <div className="mt-2 grid gap-2 sm:grid-cols-[6rem_minmax(0,1fr)_auto]">
        <input className="input" type="number" min="0" value={rank.order} title="Order" onChange={(event) => set({ order: Number(event.target.value) })} />
        <input className="input" value={rank.description} maxLength={200} placeholder="Short description shown on the rank card" onChange={(event) => set({ description: event.target.value })} />
        <button type="button" className="btn-ghost px-2 py-1 text-xs text-rose-600 hover:text-rose-700" disabled={!canRemove} onClick={onRemove}>Remove</button>
      </div>
      <p className="mt-1 text-[11px] text-ink-400">Rank {index + 1} · order {rank.order} · requires {Number(rank.minXp).toLocaleString()} XP and {Number(rank.minPoints).toLocaleString()} points.</p>
    </div>
  );
}

function MedalRow({ medal, roles, onChange, onRemove }) {
  const set = (patch) => onChange({ ...medal, ...patch });
  const rule = medal.autoRule || { type: '', threshold: 0 };
  return (
    <div className="rounded-xl border border-ink-200 bg-ink-50/40 p-3">
      <div className="grid gap-2 sm:grid-cols-[3.5rem_minmax(0,1fr)_minmax(0,1fr)_auto]">
        <input className="input text-center" value={medal.icon} maxLength={8} title="Icon" onChange={(event) => set({ icon: event.target.value })} />
        <input className="input" value={medal.name} maxLength={40} placeholder="Medal name" onChange={(event) => set({ name: event.target.value })} />
        <select className="input cursor-pointer" value={medal.roleId || ''} onChange={(event) => set({ roleId: event.target.value || null })}>
          <option value="">No role reward</option>
          {roles.map((role) => (
            <option key={role.id} value={role.id}>@{role.name}</option>
          ))}
        </select>
        <button type="button" className="btn-ghost px-2 py-1 text-xs text-rose-600 hover:text-rose-700" onClick={onRemove}>Remove</button>
      </div>
      <div className="mt-2 grid gap-2 sm:grid-cols-[minmax(0,1fr)_7rem_8rem]">
        <input className="input" value={medal.description} maxLength={200} placeholder="How is it earned?" onChange={(event) => set({ description: event.target.value })} />
        <select
          className="input cursor-pointer"
          value={rule.type || ''}
          onChange={(event) => set({ autoRule: event.target.value ? { type: event.target.value, threshold: rule.threshold || 0 } : null })}
        >
          {AUTO_TYPES.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
        </select>
        <input
          className="input"
          type="number"
          min="0"
          disabled={!rule.type}
          value={rule.threshold}
          placeholder="Auto threshold"
          onChange={(event) => set({ autoRule: rule.type ? { type: rule.type, threshold: Number(event.target.value) } : null })}
        />
      </div>
    </div>
  );
}

function MemberRow({ member, ranks, medals, busy, onRank, onPoints, onAward, onNote, onKick }) {
  const [amount, setAmount] = useState('25');
  const [medalId, setMedalId] = useState('');
  const [note, setNote] = useState(member.notes || '');
  const rank = ranks.find((entry) => entry.id === member.rankId);
  const medalIcons = member.medals
    .map((id) => medals.find((medal) => medal.id === id))
    .filter(Boolean)
    .map((medal) => medal.icon || '🎖️')
    .join(' ');

  return (
    <tr className="bg-white align-top transition hover:bg-brand-50/20">
      <td className="px-3 py-3">
        <p className="font-mono text-xs text-ink-800">{member.id}</p>
        <p className="mt-0.5 text-[11px] text-ink-400">{member.lastActive ? formatDateTime(member.lastActive) : 'No activity'}</p>
        {medalIcons ? <p className="mt-1 text-sm">{medalIcons}</p> : null}
        {member.streakDays ? <p className="mt-1 text-[11px] font-medium text-amber-600">🔥 {member.streakDays}-day streak</p> : null}
      </td>
      <td className="px-3 py-3">
        <span className="badge-muted">{rank?.name || 'Unranked'}</span>
        <p className="mt-1 text-[11px] text-ink-400">{member.points.toLocaleString()} pts · {member.weeklyPoints.toLocaleString()} this week</p>
        <p className="text-[11px] text-ink-400">{member.xp.toLocaleString()} XP · {member.messages.toLocaleString()} messages</p>
      </td>
      <td className="px-3 py-3">
        <select
          className="input cursor-pointer py-1.5 text-xs"
          value={member.rankId || ''}
          disabled={busy}
          onChange={(event) => onRank(member.id, event.target.value)}
        >
          {ranks.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
        </select>
        <button type="button" className="mt-1.5 w-full text-left text-[11px] font-medium text-brand-600 hover:text-brand-700" disabled={busy} onClick={() => onPoints(member.id, -25)}>
          −25 points
        </button>
      </td>
      <td className="px-3 py-3">
        <div className="flex gap-1">
          <input className="input w-20 py-1.5 text-xs" type="number" value={amount} onChange={(event) => setAmount(event.target.value)} />
          <button type="button" className="btn-secondary px-2 py-1 text-xs" disabled={busy} onClick={() => onPoints(member.id, Number(amount))}>Add</button>
        </div>
        <div className="mt-1.5 flex gap-1">
          <select className="input cursor-pointer py-1.5 text-xs" value={medalId} onChange={(event) => setMedalId(event.target.value)}>
            <option value="">Medal…</option>
            {medals.map((medal) => <option key={medal.id} value={medal.id}>{medal.icon} {medal.name}</option>)}
          </select>
          <button type="button" className="btn-secondary px-2 py-1 text-xs" disabled={busy || !medalId} onClick={() => { onAward(member.id, medalId); setMedalId(''); }}>Award</button>
        </div>
      </td>
      <td className="px-3 py-3">
        <input className="input py-1.5 text-xs" value={note} maxLength={500} placeholder="Private note" onChange={(event) => setNote(event.target.value)} />
        <button type="button" className="mt-1.5 text-[11px] font-medium text-brand-600 hover:text-brand-700" disabled={busy} onClick={() => onNote(member.id, note)}>Save note</button>
        <button type="button" className="mt-1.5 block text-[11px] font-medium text-rose-600 hover:text-rose-700" disabled={busy} onClick={() => onKick(member.id)}>Remove from clan</button>
      </td>
    </tr>
  );
}

function QuestRow({ quest }) {
  const done = Boolean(quest.completedAt);
  return (
    <div className="rounded-xl border border-ink-200 bg-white p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-ink-900">
          {quest.icon || '🎯'} {quest.title} {done ? <span className="text-emerald-600">· complete</span> : null}
        </p>
        <span className={`badge ${done ? 'badge-success' : 'badge-muted'}`}>+{Number(quest.reward || 0).toLocaleString()} pts</span>
      </div>
      <div className="mt-2"><Progress value={quest.progress} max={quest.target} tone={done ? 'emerald' : 'brand'} /></div>
      <p className="mt-1 text-[11px] text-ink-500">
        {Number(quest.progress || 0).toLocaleString()} / {Number(quest.target || 0).toLocaleString()} {quest.metric}
      </p>
    </div>
  );
}

function WarCard({ war, busy, onEnd }) {
  if (!war) {
    return (
      <div className="rounded-2xl border border-dashed border-ink-200 bg-ink-50/40 p-4 text-sm text-ink-500">
        No war is running. Start one from the controls below and every message or voice minute pushes the score.
      </div>
    );
  }
  return (
    <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-bold text-amber-900">⚔️ {war.name}</p>
        <span className={`badge ${war.won ? 'badge-success' : 'badge-warn'}`}>
          {war.won ? 'Target reached' : `${war.percent}% complete`}
        </span>
      </div>
      <div className="mt-2"><Progress value={war.score} max={war.target} tone={war.won ? 'emerald' : 'amber'} /></div>
      <div className="mt-1 flex flex-wrap justify-between gap-2 text-[11px] text-amber-800">
        <span>{Number(war.score).toLocaleString()} / {Number(war.target).toLocaleString()} score</span>
        <span>{war.expired ? 'Timer expired — end to pay out' : `Ends ${formatDateTime(war.endsAt)}`}</span>
      </div>
      {war.leaders?.length ? (
        <div className="mt-3 space-y-1 text-xs text-amber-900">
          {war.leaders.slice(0, 5).map((entry, index) => (
            <p key={entry.userId}>{index + 1}. <span className="font-mono">{entry.userId}</span> — {entry.score.toLocaleString()} score</p>
          ))}
        </div>
      ) : null}
      <button type="button" className="btn-secondary mt-3" disabled={busy} onClick={onEnd}>End war &amp; pay out</button>
    </div>
  );
}

function PerkCard({ perk, treasury, busy, onBuy }) {
  const affordable = treasury >= perk.nextCost;
  return (
    <div className="rounded-2xl border border-ink-200 bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-sm font-bold text-ink-900">{perk.icon} {perk.name}</p>
          <p className="mt-0.5 text-[11px] leading-relaxed text-ink-500">{perk.description}</p>
        </div>
        <span className={`badge ${perk.active ? 'badge-success' : 'badge-muted'}`}>
          {perk.maxed ? 'Max' : `Tier ${perk.level}/${perk.maxLevel}`}
        </span>
      </div>
      <p className="mt-2 text-[11px] text-ink-400">
        +{Math.round(perk.bonusPerLevel * 100)}% per tier · {perk.durationHours}h duration
        {perk.expiresAt ? ` · active until ${formatDateTime(perk.expiresAt)}` : ''}
      </p>
      <button
        type="button"
        className={`mt-3 w-full ${affordable ? 'btn-primary' : 'btn-secondary'}`}
        disabled={busy || perk.maxed || !affordable}
        onClick={() => onBuy(perk.key)}
      >
        {perk.maxed ? 'Maximum tier' : `Buy tier ${perk.level + 1} · ${perk.nextCost.toLocaleString()} pts`}
      </button>
      {!perk.maxed && !affordable ? <p className="mt-1 text-[11px] text-rose-500">Not enough treasury points yet.</p> : null}
    </div>
  );
}

function Sparkbars({ history = [] }) {
  const rows = history.slice(-24);
  const max = Math.max(1, ...rows.map((row) => Number(row.active) || 0), ...rows.map((row) => Number(row.members) || 0));
  return (
    <div className="flex h-28 items-end gap-1 rounded-xl border border-ink-200 bg-ink-50/40 p-2">
      {rows.length ? rows.map((row) => (
        <div key={row.day} className="group flex flex-1 flex-col items-center justify-end gap-0.5" title={`${row.day}: ${row.active}/${row.members} active`}>
          <div className="w-full rounded-t bg-ink-200 group-hover:bg-brand-300" style={{ height: `${Math.max(4, (Number(row.members) || 0) / max * 100)}%` }} />
        </div>
      )) : <p className="w-full text-center text-xs text-ink-400">Analytics appear after the first daily snapshot.</p>}
    </div>
  );
}

export default function ClanDashboard({ guildId, clan, roles = [], enabled = true, settings = {} }) {
  const { toast } = useToast();
  const [tab, setTab] = useState('overview');
  const [name, setName] = useState(clan.name || '');
  const [motto, setMotto] = useState(clan.motto || '');
  const [ranks, setRanks] = useState(clan.ranks || []);
  const [medals, setMedals] = useState(clan.medals || []);
  const [summary, setSummary] = useState(clan || {});
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  const [warForm, setWarForm] = useState({
    name: 'Clan war',
    target: 3000,
    hours: 72,
    pointsPerUnit: 1,
    treasuryReward: 150,
  });

  function applyClan(next) {
    if (!next) return;
    setName(next.name || '');
    setMotto(next.motto || '');
    setRanks(next.ranks || []);
    setMedals(next.medals || []);
    setSummary((current) => ({ ...current, ...next }));
  }

  async function refreshClan(silent = true) {
    try {
      const response = await fetch(`/api/guilds/${guildId}/clan`, { cache: 'no-store' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not reload the clan');
      applyClan(data.clan);
      if (!silent) toast('Clan data reloaded.');
    } catch (error) {
      if (!silent) toast(error.message || 'Could not reload the clan.', 'error');
    }
  }

  const sortedRanks = useMemo(
    () => [...ranks].sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0)),
    [ranks],
  );
  const roster = summary.roster || [];
  const filteredRoster = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return roster;
    return roster.filter((member) => member.id.includes(needle) || (member.notes || '').toLowerCase().includes(needle));
  }, [roster, query]);
  const level = summary.levelProgress || { level: summary.level || 1, current: 0, needed: 1, percent: 0 };
  const weeklyGoal = Math.max(0, Number(settings.weeklyGoal) || 0);
  const quests = summary.quests || [];
  const perks = summary.perks || [];
  const streakLeader = [...roster].sort((a, b) => (b.streakDays || 0) - (a.streakDays || 0))[0] || null;

  function updateRank(index, next) {
    setRanks((current) => current.map((rank, i) => (i === index ? next : rank)));
  }
  function removeRank(index) {
    setRanks((current) => (current.length <= 1 ? current : current.filter((_, i) => i !== index)));
  }
  function addRank() {
    if (ranks.length >= 50) return;
    setRanks((current) => [...current, freshRank(current.length)]);
  }
  function updateMedal(index, next) {
    setMedals((current) => current.map((medal, i) => (i === index ? next : medal)));
  }
  function removeMedal(index) {
    setMedals((current) => current.filter((_, i) => i !== index));
  }
  function addMedal() {
    if (medals.length >= 50) return;
    setMedals((current) => [...current, freshMedal(current.length)]);
  }

  async function saveConfig() {
    setSaving(true);
    try {
      const response = await fetch(`/api/guilds/${guildId}/clan`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, motto, ranks, medals }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not save the clan configuration');
      applyClan(data.clan);
      toast('Clan configuration saved.');
    } catch (error) {
      toast(error.message || 'Could not save the clan configuration.', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function action(payload, message = 'Queued — the bot will apply it within a few seconds.') {
    setBusy(true);
    try {
      const response = await fetch(`/api/guilds/${guildId}/clan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not queue that clan action');
      toast(message);
      window.setTimeout(() => refreshClan(), 3000);
    } catch (error) {
      toast(error.message || 'Could not queue that clan action.', 'error');
    } finally {
      setBusy(false);
    }
  }

  const onRank = (userId, rankId) => action({ action: rankId ? 'set_rank' : 'demote', userId, rankId });
  const onPoints = (userId, amount) => action({ action: 'points', userId, amount });
  const onAward = (userId, medalId) => action({ action: 'award_medal', userId, medalId });
  const onNote = (userId, note) => action({ action: 'note', userId, note });
  const onKick = (userId) => {
    if (!window.confirm('Remove this member from the clan roster and clear their rank roles?')) return;
    action({ action: 'kick', userId }, 'Member removal queued.');
  };
  const onBuyPerk = (perk) => action({ action: 'buy_perk', perk }, 'Perk purchase queued.');
  const startWar = () => action({ action: 'start_war', ...warForm }, 'War start queued.');
  const endWar = () => action({ action: 'end_war' }, 'War end queued — rewards will be paid out.');
  const rotateQuests = () => action({ action: 'rotate_quests' }, 'New quests queued.');

  return (
    <div className="space-y-4">
      {!enabled ? (
        <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-relaxed text-amber-800">
          <IconInfo className="mt-0.5 h-4 w-4 shrink-0" />
          <span>The Clan feature is disabled. Enable it above before promotions, wars, quests or roster actions will run.</span>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-ink-200 bg-white p-1.5 shadow-sm">
        {TABS.map((entry) => {
          const Icon = entry.icon;
          return (
            <button
              key={entry.key}
              type="button"
              className={`flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition ${
                tab === entry.key ? 'bg-brand-50 text-brand-700 ring-1 ring-brand-100' : 'text-ink-500 hover:bg-ink-50'
              }`}
              onClick={() => setTab(entry.key)}
            >
              <Icon className="h-3.5 w-3.5" /> {entry.label}
            </button>
          );
        })}
        <button type="button" className="btn-ghost ml-auto px-2 py-1 text-xs" disabled={saving} onClick={() => refreshClan(false)}>
          <IconRefresh className="h-3.5 w-3.5" /> Reload
        </button>
      </div>

      {tab === 'overview' ? (
        <div className="space-y-4">
          <section className="card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-200/70 px-5 py-4">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-brand-50 text-brand-600 ring-1 ring-brand-100">
                  <IconSpark className="h-4 w-4" />
                </span>
                <div>
                  <h2 className="text-sm font-bold text-ink-900">{summary.name || 'Clan overview'}</h2>
                  <p className="text-xs text-ink-500">{summary.motto || 'Levels, prestige, treasury and roster health.'}</p>
                </div>
              </div>
              <span className="badge-brand"><IconBolt className="h-3 w-3" /> Prestige {Number(summary.prestige || 0).toLocaleString()}</span>
            </div>
            <div className="grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Clan level" value={level.level} hint={`${Number(summary.xp || 0).toLocaleString()} XP`} />
              <Stat label="Prestige" value={Number(summary.prestige || 0).toLocaleString()} hint="Points, wars and quests" />
              <Stat label="Treasury" value={Number(summary.treasury || 0).toLocaleString()} hint="Spend on clan perks" />
              <Stat label="This week" value={Number(summary.weeklyPoints || 0).toLocaleString()} hint={weeklyGoal ? `Goal ${weeklyGoal.toLocaleString()}` : 'Resets Monday'} />
            </div>
            <div className="mx-5 mb-4 rounded-2xl border border-brand-200 bg-brand-50/60 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-brand-800">
                <span>Level {level.level} progress</span>
                <span>{Number(level.current || 0).toLocaleString()} / {Number(level.needed || 0).toLocaleString()} XP · {level.percent || 0}%</span>
              </div>
              <div className="mt-2"><Progress value={level.current} max={level.needed} /></div>
              {weeklyGoal ? (
                <div className="mt-3">
                  <div className="flex items-center justify-between text-xs font-medium text-brand-800">
                    <span>Weekly goal</span>
                    <span>{Number(summary.weeklyPoints || 0).toLocaleString()} / {weeklyGoal.toLocaleString()}</span>
                  </div>
                  <div className="mt-2"><Progress value={summary.weeklyPoints} max={weeklyGoal} tone="amber" /></div>
                </div>
              ) : null}
            </div>
            <div className="grid gap-3 px-5 pb-5 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Members" value={Number(summary.memberCount || roster.length).toLocaleString()} hint={`${summary.activeWeek || 0} active this week`} />
              <Stat label="Active today" value={Number(summary.activeToday || 0).toLocaleString()} hint="Unique members" />
              <Stat label="Open quests" value={quests.filter((quest) => !quest.completedAt).length} hint={`${quests.length} this week`} />
              <Stat label="Longest streak" value={streakLeader?.streakDays ? `${streakLeader.streakDays}d` : '—'} hint={streakLeader ? `#${streakLeader.id}` : 'No activity yet'} />
            </div>
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            <section className="card p-5">
              <h3 className="text-sm font-bold text-ink-900">⚔️ War status</h3>
              <div className="mt-3"><WarCard war={summary.war} busy={busy} onEnd={endWar} /></div>
            </section>
            <section className="card p-5">
              <h3 className="text-sm font-bold text-ink-900">🎯 Weekly quests</h3>
              <div className="mt-3 space-y-2">
                {quests.length ? quests.map((quest) => <QuestRow key={quest.id} quest={quest} />) : <p className="text-sm text-ink-400">No quests configured.</p>}
              </div>
            </section>
          </div>

          <section className="card overflow-hidden">
            <div className="border-b border-ink-200/70 px-5 py-4">
              <h2 className="text-sm font-bold text-ink-900">Top contributors</h2>
              <p className="text-xs text-ink-500">Ranked by all-time clan points.</p>
            </div>
            <div className="divide-y divide-ink-200/70">
              {roster.slice(0, 5).map((member, index) => {
                const rank = ranks.find((entry) => entry.id === member.rankId);
                return (
                  <div key={member.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 text-sm">
                    <p className="font-medium text-ink-800">
                      <span className="mr-2 text-ink-400">#{index + 1}</span>
                      <span className="font-mono text-xs">{member.id}</span>
                      <span className="ml-2 badge-muted">{rank?.name || 'Unranked'}</span>
                    </p>
                    <p className="text-xs text-ink-500">
                      {member.points.toLocaleString()} pts · {member.xp.toLocaleString()} XP
                      {member.streakDays ? ` · 🔥 ${member.streakDays}d` : ''}
                    </p>
                  </div>
                );
              })}
              {!roster.length ? <p className="p-6 text-center text-sm text-ink-500">No clan members yet. Activity in the server adds members automatically.</p> : null}
            </div>
          </section>
        </div>
      ) : null}

      {tab === 'progression' ? (
        <div className="space-y-4">
          <section className="card overflow-hidden">
            <div className="border-b border-ink-200/70 px-5 py-4">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-brand-50 text-brand-600 ring-1 ring-brand-100">
                  <IconPalette className="h-4 w-4" />
                </span>
                <div>
                  <h2 className="text-sm font-bold text-ink-900">Identity</h2>
                  <p className="text-xs text-ink-500">Shown on clan cards and announcements.</p>
                </div>
              </div>
            </div>
            <div className="grid gap-3 p-5 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="clan-name">Clan name</label>
                <input id="clan-name" className="input mt-1.5" value={name} maxLength={80} placeholder="Clan name" onChange={(event) => setName(event.target.value)} />
              </div>
              <div>
                <label className="label" htmlFor="clan-motto">Motto</label>
                <input id="clan-motto" className="input mt-1.5" value={motto} maxLength={200} placeholder="Strength in unity" onChange={(event) => setMotto(event.target.value)} />
              </div>
            </div>
          </section>

          <section className="card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-200/70 px-5 py-4">
              <div>
                <h2 className="text-sm font-bold text-ink-900">Ranks &amp; promotions</h2>
                <p className="text-xs text-ink-500">Promotions happen automatically when both thresholds are met, or manually from the roster.</p>
              </div>
              <button type="button" className="btn-secondary" onClick={addRank}>+ Add rank</button>
            </div>
            <div className="space-y-2 p-5">
              {ranks.map((rank, index) => (
                <RankRow
                  key={rank.id || `new-${index}`}
                  rank={rank}
                  index={index}
                  roles={roles}
                  canRemove={ranks.length > 1}
                  onChange={(next) => updateRank(index, next)}
                  onRemove={() => removeRank(index)}
                />
              ))}
              <p className="text-[11px] text-ink-400">XP and points thresholds are checked on every eligible message, voice minute and manual point grant. Rank roles are swapped automatically.</p>
            </div>
          </section>

          <section className="card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-200/70 px-5 py-4">
              <div>
                <h2 className="text-sm font-bold text-ink-900">Medals</h2>
                <p className="text-xs text-ink-500">Award manually, or automatically when a member crosses a milestone.</p>
              </div>
              <button type="button" className="btn-secondary" onClick={addMedal}>+ Add medal</button>
            </div>
            <div className="space-y-2 p-5">
              {medals.map((medal, index) => (
                <MedalRow
                  key={medal.id || `new-${index}`}
                  medal={medal}
                  roles={roles}
                  onChange={(next) => updateMedal(index, next)}
                  onRemove={() => removeMedal(index)}
                />
              ))}
              {!medals.length ? <p className="text-sm text-ink-400">No medals yet.</p> : null}
            </div>
          </section>

          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn-primary" disabled={saving} onClick={saveConfig}>
              <IconCheck className="h-4 w-4" />
              {saving ? 'Saving…' : 'Save clan configuration'}
            </button>
            <button type="button" className="btn-secondary" disabled={saving} onClick={() => refreshClan(false)}>
              <IconRefresh className="h-4 w-4" /> Reload
            </button>
          </div>
        </div>
      ) : null}

      {tab === 'activities' ? (
        <div className="space-y-4">
          <section className="card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-200/70 px-5 py-4">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-50 text-amber-600 ring-1 ring-amber-100">
                  <IconBolt className="h-4 w-4" />
                </span>
                <div>
                  <h2 className="text-sm font-bold text-ink-900">Clan war</h2>
                  <p className="text-xs text-ink-500">Every message adds 1 score, every voice minute adds 2. Rewards pay out when the war ends.</p>
                </div>
              </div>
              <span className={`badge ${summary.war ? 'badge-warn' : 'badge-muted'}`}>{summary.war ? 'Running' : 'Idle'}</span>
            </div>
            <div className="space-y-4 p-5">
              <WarCard war={summary.war} busy={busy} onEnd={endWar} />
              {!summary.war ? (
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
                  <div className="sm:col-span-2 lg:col-span-2">
                    <label className="label" htmlFor="war-name">War name</label>
                    <input id="war-name" className="input mt-1.5" value={warForm.name} maxLength={80} onChange={(event) => setWarForm((form) => ({ ...form, name: event.target.value }))} />
                  </div>
                  <div>
                    <label className="label" htmlFor="war-target">Target score</label>
                    <input id="war-target" className="input mt-1.5" type="number" min="100" value={warForm.target} onChange={(event) => setWarForm((form) => ({ ...form, target: Number(event.target.value) }))} />
                  </div>
                  <div>
                    <label className="label" htmlFor="war-hours">Hours</label>
                    <input id="war-hours" className="input mt-1.5" type="number" min="1" max="720" value={warForm.hours} onChange={(event) => setWarForm((form) => ({ ...form, hours: Number(event.target.value) }))} />
                  </div>
                  <div>
                    <label className="label" htmlFor="war-reward">Treasury reward</label>
                    <input id="war-reward" className="input mt-1.5" type="number" min="0" value={warForm.treasuryReward} onChange={(event) => setWarForm((form) => ({ ...form, treasuryReward: Number(event.target.value) }))} />
                  </div>
                  <div className="sm:col-span-2 lg:col-span-5">
                    <button type="button" className="btn-primary" disabled={busy} onClick={startWar}>Start war</button>
                  </div>
                </div>
              ) : null}
            </div>
          </section>

          <section className="card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-200/70 px-5 py-4">
              <div>
                <h2 className="text-sm font-bold text-ink-900">Weekly quests</h2>
                <p className="text-xs text-ink-500">Team goals rotate automatically each week and pay clan points when completed.</p>
              </div>
              <button type="button" className="btn-secondary" disabled={busy} onClick={rotateQuests}>Rotate quests</button>
            </div>
            <div className="grid gap-2 p-5 sm:grid-cols-2">
              {quests.length ? quests.map((quest) => <QuestRow key={quest.id} quest={quest} />) : <p className="text-sm text-ink-400">No quests configured.</p>}
            </div>
          </section>

          <section className="card overflow-hidden">
            <div className="border-b border-ink-200/70 px-5 py-4">
              <h2 className="text-sm font-bold text-ink-900">War history</h2>
              <p className="text-xs text-ink-500">The last ten wars, newest first.</p>
            </div>
            {(summary.wars || []).length ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[38rem] text-left text-sm">
                  <thead className="bg-ink-50/80 text-[10px] uppercase tracking-[0.12em] text-ink-400">
                    <tr>
                      <th className="px-3 py-2.5 font-semibold">War</th>
                      <th className="px-3 py-2.5 font-semibold">Result</th>
                      <th className="px-3 py-2.5 font-semibold">Score</th>
                      <th className="px-3 py-2.5 font-semibold">Points</th>
                      <th className="px-3 py-2.5 font-semibold">MVP</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ink-200/70">
                    {summary.wars.map((war) => (
                      <tr key={`${war.id}-${war.endedAt}`} className="bg-white">
                        <td className="px-3 py-2.5">
                          <p className="font-medium text-ink-800">{war.name}</p>
                          <p className="text-[11px] text-ink-400">{war.endedAt ? formatDateTime(war.endedAt) : '—'}</p>
                        </td>
                        <td className="px-3 py-2.5"><span className={`badge ${war.won ? 'badge-success' : 'badge-muted'}`}>{war.won ? 'Victory' : 'Missed'}</span></td>
                        <td className="px-3 py-2.5 text-xs text-ink-600">{Number(war.score || 0).toLocaleString()} / {Number(war.target || 0).toLocaleString()}</td>
                        <td className="px-3 py-2.5 text-xs text-ink-600">{Number(war.totalAwarded || 0).toLocaleString()}</td>
                        <td className="px-3 py-2.5 font-mono text-xs text-ink-500">{war.mvpUserId || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="p-6 text-center text-sm text-ink-500">No wars finished yet.</p>}
          </section>
        </div>
      ) : null}

      {tab === 'perks' ? (
        <div className="space-y-4">
          <section className="card p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-ink-900">Treasury</h2>
                <p className="text-xs text-ink-500">
                  A share of every point earned plus war and quest rewards feeds the treasury. Spend it on timed clan-wide perks.
                </p>
              </div>
              <span className="badge-brand"><IconBolt className="h-3 w-3" /> {Number(summary.treasury || 0).toLocaleString()} pts</span>
            </div>
          </section>

          <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {perks.map((perk) => (
              <PerkCard key={perk.key} perk={perk} treasury={Number(summary.treasury || 0)} busy={busy} onBuy={onBuyPerk} />
            ))}
            {!perks.length ? <p className="text-sm text-ink-400">No perks available.</p> : null}
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            <section className="card p-5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-ink-900">Daily activity</h3>
                  <p className="text-xs text-ink-500">Active members per day, last 24 snapshots.</p>
                </div>
                <IconChart className="h-4 w-4 text-ink-400" />
              </div>
              <div className="mt-3"><Sparkbars history={summary.history || []} /></div>
            </section>
            <section className="card p-5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-ink-900">Week by week</h3>
                  <p className="text-xs text-ink-500">Points, participation and the top contributor.</p>
                </div>
                <IconClock className="h-4 w-4 text-ink-400" />
              </div>
              <div className="mt-3 space-y-1.5">
                {(summary.weeks || []).length ? summary.weeks.map((week) => (
                  <div key={week.week} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-ink-200 bg-ink-50/40 px-3 py-2 text-xs">
                    <span className="font-semibold text-ink-700">{week.week}</span>
                    <span className="text-ink-500">{Number(week.points || 0).toLocaleString()} pts · {week.active || 0} active</span>
                    <span className="font-mono text-[11px] text-ink-400">{week.topUserId || '—'}</span>
                  </div>
                )) : <p className="text-sm text-ink-400">Weekly recaps appear after the first reset.</p>}
              </div>
            </section>
          </div>
        </div>
      ) : null}

      {tab === 'roster' ? (
        <section className="card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-200/70 px-5 py-4">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-brand-50 text-brand-600 ring-1 ring-brand-100">
                <IconUsers className="h-4 w-4" />
              </span>
              <div>
                <h2 className="text-sm font-bold text-ink-900">Roster</h2>
                <p className="text-xs text-ink-500">Top 75 members by clan points. Actions are queued for the bot.</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input className="input w-48 py-1.5 text-xs" value={query} placeholder="Filter by ID or note" onChange={(event) => setQuery(event.target.value)} />
              <span className="badge-muted">{filteredRoster.length} shown</span>
            </div>
          </div>
          {filteredRoster.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[58rem] text-left text-sm">
                <thead className="bg-ink-50/80 text-[10px] uppercase tracking-[0.12em] text-ink-400">
                  <tr>
                    <th className="px-3 py-2.5 font-semibold">Member</th>
                    <th className="px-3 py-2.5 font-semibold">Progress</th>
                    <th className="px-3 py-2.5 font-semibold">Rank</th>
                    <th className="px-3 py-2.5 font-semibold">Points &amp; medals</th>
                    <th className="px-3 py-2.5 font-semibold">Note</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-200/70">
                  {filteredRoster.map((member) => (
                    <MemberRow
                      key={member.id}
                      member={member}
                      ranks={sortedRanks}
                      medals={medals}
                      busy={busy}
                      onRank={onRank}
                      onPoints={onPoints}
                      onAward={onAward}
                      onNote={onNote}
                      onKick={onKick}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="p-6 text-center text-sm text-ink-500">No clan members match that filter.</p>
          )}
        </section>
      ) : null}
    </div>
  );
}
