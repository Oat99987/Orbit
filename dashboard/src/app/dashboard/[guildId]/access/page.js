import { requireGuildAccess } from '@/lib/auth.js';
import { getStore } from '@/lib/store.js';
import { fetchGuildRoles } from '@/lib/discord.js';
import { AccessClient } from '@/components/AccessClient.jsx';

export const metadata = { title: 'Dashboard access' };

export default async function AccessPage({ params }) {
  const { guildId } = await params;
  await requireGuildAccess(guildId);

  const store = await getStore();
  const record = store.ensure(guildId);
  const roles = await fetchGuildRoles(guildId);

  return (
    <AccessClient
      guildId={guildId}
      roles={roles}
      initialRoleIds={record.permissions?.adminRoleIds || []}
      initialUserIds={record.permissions?.adminUserIds || []}
    />
  );
}
