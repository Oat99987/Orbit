'use client';

import { useMemo, useState } from 'react';
import { useToast } from '@/components/ToastProvider.jsx';
import { formatDateTime } from '@/lib/format.js';
import {
  IconBolt, IconCheck, IconInfo, IconPalette, IconRefresh, IconSpark, IconUsers,
} from '@/components/Icons.jsx';

const AUTO_TYPES = [
  { value: '', label: 'Manual only' },
  { value: 'points', label: 'Clan points' },
  { value: 'xp', label: 'Clan XP' },
  { value: 'messages', label: 'Messages' },
  { value: 'voiceMinutes', label: 'Voice minutes' },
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
      <p className="mt-1 text-[11px] text-ink-400">Rank {index + 1} · order {rank.order} · requires {rank.minXp.toLocaleString()} XP and {rank.minPoints.toLocaleString()} points.</p>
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

function MemberRow({ member, ranks, medals, busy, onRank, onPoints, onAward, onNote }) {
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
      </td>
      <td className="px-3 py-3">
        <span className="badge-muted">{rank?.name || 'Unranked'}</span>
        <p className="mt-1 text-[11px] text-ink-400">{(member.points || 0).toLocaleString()} pts · {(member.weeklyPoints || 0).toLocaleString()} this week</p>
        <p className="text-[11px] text-ink-400">{(member.xp || 0).toLocaleString()} XP · {(member.messages || 0).toLocaleString()} messages</p>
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
      </td>
    </tr>
  );
}

export default function ClanDashboard({ guildId, clan, roles = [], enabled = true }) {
  const { toast } = useToast();
  const [name, setName] = useState(clan.name || '');
  const [motto, setMotto] = useState(clan.motto || '');
  const [ranks, setRanks] = useState(clan.ranks || []);
  const [medals, setMedals] = useState(clan.medals || []);
  const [roster, setRoster] = useState(clan.roster || []);
  const [summary, setSummary] = useState({
    xp: clan.xp || 0,
    points: clan.points || 0,
    weeklyPoints: clan.weeklyPoints || 0,
    memberCount: clan.memberCount || 0,
    event: clan.event || null,
  });
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);

  function applyClan(next) {
    if (!next) return;
    setName(next.name || '');
    setMotto(next.motto || '');
    setRanks(next.ranks || []);
    setMedals(next.medals || []);
    setRoster(next.roster || []);
    setSummary({
      xp: next.xp || 0,
      points: next.points || 0,
      weeklyPoints: next.weeklyPoints || 0,
      memberCount: next.memberCount || 0,
      event: next.event || null,
    });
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
  const levelHint = useMemo(() => {
    const level = Math.max(1, Math.floor((Math.sqrt(2500 + 20 * (summary.xp || 0)) - 50) / 10));
    return `Clan level ${level}`;
  }, [summary.xp]);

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

  async function action(payload) {
    setBusy(true);
    try {
      const response = await fetch(`/api/guilds/${guildId}/clan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not queue that clan action');
      toast('Queued — the bot will apply it within a few seconds.');
      setTimeout(() => refreshClan(), 3000);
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

  return (
    <div className="space-y-4">
      {!enabled ? (
        <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-relaxed text-amber-800">
          <IconInfo className="mt-0.5 h-4 w-4 shrink-0" />
          <span>The Clan feature is disabled. Enable it above before promotions, medals or roster actions will run.</span>
        </div>
      ) : null}

      <section className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-200/70 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-brand-50 text-brand-600 ring-1 ring-brand-100">
              <IconSpark className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-ink-900">Clan overview</h2>
              <p className="text-xs text-ink-500">Levels, points, weekly goal and roster health.</p>
            </div>
          </div>
          <span className="badge-brand"><IconBolt className="h-3 w-3" /> {levelHint}</span>
        </div>
        <div className="grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Clan level" value={levelHint.replace('Clan level ', '')} hint={`${(summary.xp || 0).toLocaleString()} XP`} />
          <Stat label="Total points" value={(summary.points || 0).toLocaleString()} hint="All time" />
          <Stat label="This week" value={(summary.weeklyPoints || 0).toLocaleString()} hint="Resets Monday" />
          <Stat label="Members" value={(summary.memberCount || roster.length).toLocaleString()} hint={`${roster.filter((member) => (member.weeklyPoints || 0) > 0).length} active this week`} />
        </div>
        {summary.event ? (
          <div className="mx-5 mb-5 rounded-2xl border border-brand-200 bg-brand-50/70 p-3 text-sm text-brand-800">
            ⚔️ Active event: <span className="font-semibold">{summary.event.name}</span> · {summary.event.points} pts per contribution
          </div>
        ) : null}
      </section>

      <section className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-200/70 px-5 py-4">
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
          <p className="text-[11px] text-ink-400">XP and points thresholds are checked on every eligible message and voice minute. Rank roles are swapped automatically.</p>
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

      <section className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-200/70 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-brand-50 text-brand-600 ring-1 ring-brand-100">
              <IconUsers className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-ink-900">Roster</h2>
              <p className="text-xs text-ink-500">Top 50 members by clan points. Actions are queued for the bot.</p>
            </div>
          </div>
          <span className="badge-muted">{roster.length} shown</span>
        </div>
        {roster.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[52rem] text-left text-sm">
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
                {roster.map((member) => (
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
                  />
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="p-6 text-center text-sm text-ink-500">No clan members yet. Activity in the server adds members automatically.</p>
        )}
      </section>
    </div>
  );
}
