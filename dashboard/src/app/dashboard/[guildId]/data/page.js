import { requireGuildAccess } from '@/lib/auth.js';
import { getStore } from '@/lib/store.js';
import { DataClient } from '@/components/DataClient.jsx';

export const metadata = { title: 'Data & privacy' };

export default async function DataPage({ params }) {
  const { guildId } = await params;
  await requireGuildAccess(guildId);

  const store = await getStore();
  const record = store.ensure(guildId);

  const storedUsers = Object.entries(record.data.users || {})
    .map(([id, value]) => ({
      id,
      level: value?.level ?? null,
      balance: value?.balance ?? null,
      updatedAt: value?.updatedAt ?? null,
    }))
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

  const stats = {
    userCount: Object.keys(record.data.users || {}).length,
    caseCount: Object.keys(record.data.cases || {}).length,
    jobCount: (record.jobs || []).filter((job) => job.status === 'pending').length,
  };

  const backups = record.data.backups || [];
  const lastBackupAt = backups.reduce((latest, backup) => Math.max(latest, Number(backup.createdAt) || 0), 0) || null;

  let integrity = null;
  let audit = [];
  try {
    integrity = store.getIntegrity(guildId);
  } catch {
    integrity = null;
  }
  try {
    audit = store.getAudit(guildId, 20);
  } catch {
    audit = [];
  }

  return (
    <DataClient
      guildId={guildId}
      users={storedUsers}
      stats={stats}
      integrity={integrity}
      audit={audit}
      lastBackupAt={lastBackupAt}
    />
  );
}
