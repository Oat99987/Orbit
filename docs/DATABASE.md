# Storage, schema and recovery

Orbit keeps all state in a single **data directory** that the bot and dashboard both mount. There is
no external database to run: JSON is the source of truth and SQLite is a continuously updated
mirror used for recovery, querying and privacy operations.

```
data/
├─ guilds/
│  ├─ <guildId>.json          # canonical record, one file per server
│  └─ .<guildId>.lock/        # short-lived per-guild write lock (cross-process)
├─ backups/
│  └─ <guildId>/<backupId>.json
├─ command-catalog.json        # slash command metadata for the dashboard
├─ backup.sqlite               # full mirror + normalized tables
└─ backup.sqlite-wal / -shm    # SQLite WAL files
```

`DATA_DIR` controls the root. The bot defaults to `<repo>/data` when started from `bot/`; the
dashboard does the same when started from `dashboard/`. In Docker the volume is `/app/data`.

---

## 1. Guild record (JSON)

Each server is one self-contained object. Unknown top-level keys are preserved, which makes forward
compatibility safe.

| Field | Type | Description |
| --- | --- | --- |
| `schemaVersion` | number | Current schema version (see `SCHEMA_VERSION`). |
| `id` | string | Discord guild ID, also the filename. |
| `name` | string \| null | Cached guild name, refreshed by the bot. |
| `createdAt` / `updatedAt` | number | Epoch milliseconds. |
| `features` | object | `{ [featureKey]: boolean }` — the master per-server switches. |
| `settings` | object | `{ [featureKey]: { [settingKey]: value } }`, validated against the registry. |
| `permissions` | object | Dashboard admins and command/channel overrides. |
| `counters` | object | Monotonic ID counters for cases, tickets, polls, suggestions, giveaways, reminders, backups. |
| `data` | object | All module state and per-user records (below). |
| `jobs` | array | Persisted scheduled work, rehydrated by the bot on startup. |

### `permissions`

```jsonc
{
  "adminRoleIds": ["123…"],      // extra roles allowed to use the dashboard
  "adminUserIds": ["456…"],      // extra individual users
  "commandOverrides": {
    "ban": {
      "allowedRoles": ["789…"],
      "deniedRoles": [],
      "allowedChannels": ["111…"],
      "cooldownSeconds": 10
    }
  },
  "channelOverrides": {
    "222…": { "disabledCommands": ["poll"], "cooldowns": { "daily": 60 } }
  }
}
```

Permission checks happen in `bot/src/core/permissions.js`. Dashboard access is checked in
`dashboard/src/lib/auth.js`: Manage Server / Administrator from the OAuth guild entry, or one of
`adminRoleIds` / `adminUserIds` (roles are verified live with the bot token).

### `data` domains

| Key | Shape | Used by |
| --- | --- | --- |
| `cases` | `{ [caseId]: Case }` | Moderation, Case History |
| `users` | `{ [userId]: User }` | Levels, economy, birthdays, all per-user state |
| `security` | `{ lockdown, lockedChannels[] }` | Security / lockdown |
| `verify` | object | Verification state |
| `reactionRoles` | array | Reaction role message bindings |
| `info` | object | Information channel message IDs |
| `invites` | `{ counts, joined[] }` | Invite tracking |
| `levels` | `{ roleRewards[] }` | Level role rewards |
| `achievements` | `{ definitions[] }` | Achievement definitions |
| `starboard` | `{ entries{} }` | Starboard posts |
| `economy` | `{ shop[] }` | Economy shop items |
| `polls` | `{ [pollId]: Poll }` | Polls |
| `giveaways` | `{ [giveawayId]: Giveaway }` | Giveaways |
| `birthdays` | `{ lastRunDay, roleMembers[] }` | Birthday scheduler state |
| `suggestions` | `{ [suggestionId]: Suggestion }` | Suggestions |
| `tickets` | `{ [ticketId]: Ticket }` | Ticketing |
| `forms` / `formResponses` | arrays | Forms |
| `tempVoice` | `{ [channelId]: VoiceSession }` | Temporary voice channels |
| `automations` | array | Trigger → action automations |
| `customCommands` | array | User-defined commands |
| `embedTemplates` | array | Saved embed templates |
| `sticky` | object | Sticky message state |
| `tags` | object | Tag names → content |
| `reminders` | array | Pending reminders (also mirrored in `jobs`) |
| `stats` | `{ totals, daily, hours, channels, users }` | Statistics/analytics |
| `backups` | array | Backup metadata (snapshots live on disk) |
| `emojis` | array | Emoji builder entries |

### Per-user record

All personal data is under `data.users[<userId>]` so it can be exported or erased by ID. Created
lazily with `ensureUser(guild, userId)`:

```jsonc
{
  "id": "987654321098765432",
  "xp": 4820,
  "level": 12,
  "messages": 921,
  "voiceMinutes": 310,
  "balance": 1250,
  "lastDaily": 0,
  "dailyStreak": 3,
  "lastWork": 0,
  "lastMessageXp": 0,
  "lastActiveDay": "2026-12-08",
  "birthday": { "month": 4, "day": 19 },
  "inventory": { "lootbox": 2 },
  "achievements": ["first_message"],
  "createdAt": 1790000000000
}
```

`purgeUser(guild, userId)` removes the record **and** scrubs that user from cases, invites,
reminders, suggestions and other per-user collections. It is used by the dashboard’s delete-member
action.

### Jobs

```jsonc
{
  "id": "job_ab12cd34",
  "type": "reminder_deliver",
  "payload": { "reminderId": "rem_…" },
  "runAt": 1790000000000,
  "cron": null,               // optional cron expression for recurring jobs
  "status": "pending",        // pending | done | failed | cancelled
  "attempts": 0,
  "lastError": null,
  "lastRun": null,
  "createdAt": 1790000000000
}
```

Known job types: `reminder_deliver`, `poll_end`, `giveaway_end`, `info_update`, `backup_create`,
`restore_backup`, `send_embed`, `send_embed_studio`, `joingate_kick`, `quarantine_release`,
`arrest_release`, `hardmute_release`. Dashboard-created jobs are restricted by the jobs route at
`dashboard/src/app/api/guilds/[guildId]/jobs/route.js`. The scheduler in
`bot/src/jobs/scheduler.js` dispatches `type` to a module handler, retries with backoff, and marks
the job done or failed.

### Backups

Backup metadata lives in `data.backups`; the snapshot itself is a JSON file under
`data/backups/<guildId>/`. Each entry includes `id`, `file`, `kind` (`manual` / `scheduled`),
`size`, `createdAt` and `createdBy`. Restoring recreates missing roles/channels and re-applies saved
settings and feature flags without deleting existing items.

---

## 2. SQLite mirror

`data/backup.sqlite` is opened with:

```sql
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA busy_timeout = 5000;
```

### Tables

| Table | Key | Purpose |
| --- | --- | --- |
| `guilds` | `id` | **Canonical mirror**: full JSON in `data`, plus `hash`, `name`, timestamps. Used for recovery. |
| `cases` | `(guild_id, id)` | Normalized moderation cases. |
| `users` | `(guild_id, user_id)` | XP, level, balance, birthday, full user JSON. |
| `reminders` | `(guild_id, id)` | Pending reminders with `run_at`, `status`. |
| `jobs` | `(guild_id, id)` | Scheduled jobs with `run_at`, `cron`, payload. |
| `tickets` | `(guild_id, id)` | Ticket metadata and transcripts references. |
| `backups` | `(guild_id, id)` | Backup metadata. |
| `stats_daily` | `(guild_id, day)` | Daily message/join/leave/voice/active-user counts. |
| `audit` | autoincrement | Write, recovery, integrity and dashboard events (last 5,000 kept). |
| `integrity` | `guild_id` | Latest integrity status and issue detail. |
| `meta` | `key` | Small key/value state, e.g. `last_integrity`. |

Indexes: `cases (guild_id, user_id)`, `reminders (run_at, status)`, `jobs (run_at, status)`,
`audit (guild_id, created_at)`.

### How the mirror is written

1. `mutate`/`patch` apply changes to the in-memory record immediately and mark the guild dirty.
   Serialization is per guild through an in-memory promise queue.
2. A **coalesced flush** runs after ~1 s of quiet (hard cap 5 s), so a burst of messages costs one
   write instead of one per message. Settings, feature toggles, jobs and privacy deletes request an
   immediate flush.
3. On flush, a per-guild lock directory is acquired so the bot and dashboard never write
   simultaneously. If the file changed underneath us (a dashboard save), its newer contents are
   loaded and the pending mutations are replayed on top before writing.
4. The JSON is written to a temp file, `fsync`ed, then atomically renamed.
5. `guilds` is upserted with the new JSON and a SHA-256 `hash`.
6. Normalized domains are re-synced. `users` is diffed per row (hash per user), so only changed
   members are written; the other domains are hashed as a whole and replaced only when they change.
7. A `changed` event is emitted and the write is recorded.

`store.flush(guildId)` / `flushAll()` force pending writes, and the bot flushes on `SIGINT`/
`SIGTERM`. A hard kill can lose at most the current flush window of XP/stat updates; settings and
jobs are written immediately.

### Cross-process freshness

The dashboard and bot are separate processes on the same volume. Before returning a cached record,
`GuildStore` compares the file mtime against its cached mtime and reloads if another process wrote
it. A filesystem watcher also debounces external changes (~150 ms) and refreshes the cache. Writes
are protected with the lock directory, which is cleaned up automatically after 15 seconds if a
process crashes mid-write.

---

## 3. Startup recovery

On `init()` the store:

1. Creates `guilds/` and `backups/` if missing.
2. Opens SQLite and ensures the schema/WAL settings.
3. Scans for guild IDs from both SQLite and the JSON folder.
4. For each guild:
   - If JSON exists and parses → load it, migrate, and re-mirror if SQLite is missing/stale.
   - If JSON is missing or corrupt → **restore from the `guilds` row** (the full JSON snapshot),
     rewrite the file atomically, re-mirror normalized tables, and record an audit event.
   - If neither is readable → quarantine the bad file aside and log an error, leaving the guild
     uninitialised rather than overwriting evidence.
5. Starts the watcher.

A corrupt file is never deleted silently; the store records a `corrupt`/`recovery` audit entry.

---

## 4. Integrity checks

`runIntegrityCheck(store, { repair: true })` compares, for every guild:

- The JSON file exists and parses.
- A `guilds` row exists and its SHA-256 hash matches the in-memory record.
- Normalized table row counts match the JSON (cases, users, reminders, jobs, tickets, backups,
  stats_daily).

When drift is found:

- Missing/unreadable JSON → rebuild from SQLite (`restoreFromBackup`).
- Otherwise JSON wins → reload it and re-mirror SQLite.
- The result is written to `integrity` and the `audit` table, and returned in a report:
  `{ status: 'ok' | 'drift' | 'repaired', guilds, repaired, issues[] }`.

The bot runs this periodically (and after backups) via a scheduled job; the dashboard shows the
latest status on the **Data & privacy** page.

---

## 5. Privacy operations

| Action | Implementation |
| --- | --- |
| Export server | `store.exportGuild(guildId)` → `{ exportedAt, schemaVersion, guild }`; download as JSON. Deep-copied, so the live record is untouched. |
| Delete member | `store.deleteUser(guildId, userId)` → `purgeUser` inside a `mutate`, then the SQLite `users` row is removed on the next mirror. |
| Delete server | `store.deleteGuild(guildId)` → flush queue, take the lock, remove JSON, delete every matching row from `guilds`, `cases`, `users`, `reminders`, `jobs`, `tickets`, `backups`, `stats_daily`, `audit`, `integrity`, remove backup files, clear caches. |

Both delete paths require **Manage Server** (or an allowed admin role) and are audit-logged with the
acting Discord user ID.

---

## 6. Schema migrations

`SCHEMA_VERSION` is currently `1`. `migrateGuild(raw, guildId)`:

- Starts from `defaultGuild()`.
- Overlays stored values (so user choices are never overwritten).
- Adds any new feature flags and fill missing settings with their registry defaults.
- Fills missing `permissions`, `counters` and `data` domains.
- Coerces non-boolean feature flags back to the default.
- Ensures `jobs` is an array.

Because defaults come from `packages/shared/src/features.js`, adding a feature or setting is usually
a one-file change: the bot, dashboard forms and migrations all pick it up automatically. Bump
`SCHEMA_VERSION` only when a migration cannot be expressed as “fill in missing defaults”.
