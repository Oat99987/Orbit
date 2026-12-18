# Orbit

A modular Discord bot and dashboard. Every feature is a self-contained module that can be
switched on or off per server, and every setting is editable from a calm, light-mode web UI.

- **Bot** — discord.js v14, sharding-ready, slash commands with autocomplete, per-command and
  per-channel overrides, cooldowns, scheduled jobs and graceful error replies.
- **Dashboard** — Next.js 15 App Router + Tailwind. Discord OAuth2 sign-in, server switcher,
  feature grid with live toggles, per-feature config forms with previews, command explorer,
  statistics charts and a privacy centre.
- **Storage** — one JSON file per guild (`data/guilds/<id>.json`) as the source of truth, mirrored
  into SQLite (`data/backup.sqlite`). Cache, per-guild write queues, coalesced atomic writes,
  incremental user mirroring, startup recovery and periodic integrity checks keep the two in step.
  See [docs/DATABASE.md](docs/DATABASE.md).

---

## Requirements

- Node.js **20.11+** (22 LTS recommended)
- npm 10+ (workspaces)
- A Discord application with a bot user

## Quick start

```bash
git clone <your-fork> orbit
cd orbit
npm install

cp .env.example .env
# fill in DISCORD_TOKEN, DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET and SESSION_SECRET
```

Register slash commands, then start the bot and dashboard in separate terminals:

```bash
npm run deploy:commands   # per-server sets, filtered by each server's enabled modules
npm run dev:bot
npm run dev:dashboard     # http://localhost:3000
```

The bot and dashboard share `DATA_DIR` (default `./data`) and both read the **root** `.env`.

### Discord application setup

1. **Bot → Privileged Gateway Intents**: enable **Server Members** and **Message Content**.
   Orbit does not need Presence.
2. **OAuth2 → Redirects**: add `<DASHBOARD_URL>/api/auth/callback`
   (e.g. `http://localhost:3000/api/auth/callback`).
3. **OAuth2 scopes**: `identify` and `guilds` (requested automatically).
4. **Bot permissions**: Administrator is simplest. A minimal install needs Manage Server, Manage
   Roles, Manage Channels, Kick/Ban Members, Moderate Members, Manage Messages, Read/Send Messages,
   Embed Links, Attach Files, Add Reactions, Use External Emojis and Manage Expressions.

Invite URL (replace the client ID):

```
https://discord.com/api/oauth2/authorize?client_id=YOUR_ID&permissions=8&scope=bot%20applications.commands
```

## Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `DISCORD_TOKEN` | yes | Bot token. Also used server-side to list channels/roles and verify roles. |
| `DISCORD_CLIENT_ID` | yes | Application ID, used for OAuth and invite links. |
| `DISCORD_CLIENT_SECRET` | yes | OAuth2 client secret. |
| `DASHBOARD_URL` | yes | Public dashboard origin, used to build the OAuth redirect URI. |
| `SESSION_SECRET` | yes | 32+ character random string that encrypts the session cookie. |
| `DATA_DIR` | no | Shared storage path (default `./data`). |
| `PORT` | no | Dashboard port (default `3000`). |
| `SHARD_COUNT` | no | Fixed shard count; empty = auto. |
| `DEV_GUILD_ID` | no | Register commands to one guild instantly while developing. |
| `JOB_TICK_SECONDS` | no | Scheduler tick interval (default `20`). |
| `LOG_LEVEL` | no | `debug`, `info`, `warn` or `error`. |

Generate a session secret with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

## Project layout

```
orbit/
├─ packages/shared/          # schema, feature registry, storage, cards, time/level helpers
│  ├─ src/features.js        # the 53-feature registry that drives bot + dashboard
│  ├─ src/schema.js          # guild record shape, defaults, migrations, per-user helpers
│  ├─ src/storage/           # GuildStore, SQLite mirror, integrity checker
│  └─ test/                  # node:test storage suite
├─ bot/
│  └─ src/
│     ├─ core/               # client, boot, command dispatch, permissions, embeds
│     ├─ modules/            # 53 feature modules (commands/events/jobs/interactions)
│     ├─ jobs/               # scheduler and command catalog writer
│     └─ utils/              # moderation, logging, XP, response helpers
├─ dashboard/
│  └─ src/
│     ├─ app/                # App Router pages + API route handlers
│     ├─ components/         # toggles, forms, previews, charts, shell
│     └─ lib/                # auth, session, Discord REST, shared store
├─ docs/DATABASE.md          # storage + schema reference
├─ Dockerfile                # `bot` and `dashboard` targets
└─ docker-compose.yml        # both services on a shared data volume
```

## Features

All 53 modules are independently toggleable. Settings are validated against the descriptors in
`packages/shared/src/features.js`, so the dashboard forms and commands always agree.

| Category | Modules |
| --- | --- |
| **Moderation** | Moderation, Case History, Appeals, Moderation DMs, Auto Moderation, Security, Verification, Honeypot Channel, Quarantine, Arrest, Hardmute, Raid Protection, Join Gates |
| **Welcome & Community** | Better Welcoming, Better Goodbye, Greet Messages, Reaction Roles, Auto Roles, Information Channel, Invite Tracking, AFK Status, Border Entry |
| **Engagement** | Levels & XP, Clan & Ranks, Achievements, Starboard, Economy, Polls, Giveaways, Birthdays, Suggestions, Boost Messages & Roles |
| **Support** | Ticketing, Forms, Temporary Voice |
| **Automation & Tools** | Auto Responder, Temporary Roles, Member Counter, Automations, Prefix Commands, Custom Commands, Embed Builder, Embed Studio, Bot Profile, Sticky Messages, Tags, Reminders, Emoji Builder, Backups |
| **Insights** | Statistics, Server Analytics, Advanced Logging, Command Info |

Highlights:

- **Appeals**: members appeal warnings, timeouts, kicks and bans from a private page at
  `/appeal/<guildId>`. Staff review them from the dashboard or `/appeal`, and approved ban appeals can
  unban automatically. Moderation DMs include the appeal link on every action.
- **Clan & Ranks**: a full clan loop with role-backed ranks, automatic promotions, medals, daily
  streaks, rotating weekly quests, timed wars with per-member scoring, a treasury, timed perks,
  inactivity demotions and weekly analytics. Everything is managed from its own **Clans** page in
  the dashboard (module settings live on the Clan feature page) and from `/clan`.
- **Bot Profile**: server admins can upload a per-server avatar, banner, nickname and bio for the bot
  right from the dashboard. Images are resized in the browser and applied with Discord's per-guild
  member profile API.
- **Honeypot, Quarantine, Arrest and Hardmute**: trap channel with staff alerts, plus layered member
  detention tools (quarantine hides channels, arrest restricts members to a jail channel, hardmute
  strips roles and blocks messaging) with automatic expiry and role restoration.
- **Raid Protection and Join Gates**: rolling join-rate raid detection with lockdown/auto-lift and
  young-account screening, plus button, rules or quiz join gates with pending/member role swaps.
- **Border Entry**: members apply from a border panel, answer questions in configured question
  channels, and staff approve or deny in a separate review channel with Components V2 cards.
- **Better Welcoming / Better Goodbye / Information Channel**: plain text, embed or Components V2
  containers with generated SVG→PNG welcome, goodbye and info banners.
- Embed builders with colour fields, image/thumbnail URLs, Components V2 output and live
  Discord-style previews.
- Welcome, goodbye, border and rank cards generated as SVG → PNG with `sharp` (no native canvas dependency).
- Scheduled reminders, poll/giveaway endings, birthday rolls, backups and dashboard actions are
  persisted as jobs and survive restarts.
- Every command has a help entry and autocomplete where it makes sense.
- Slash command registration is **per server**: disabling a module removes its commands from that
  server's picker, and enabling it adds them back automatically.
- Classic prefix commands work alongside slash commands. The prefix is editable per server on the
  **Prefix Commands** card in the dashboard (default `!`).

## Dashboard

- Sign in with Discord. Only members with **Manage Server** or **Administrator** — or a role/user
  granted on the **Dashboard access** page — can change a server.
- The **Overview** page lists every module, grouped by category, with inline on/off toggles and a
  search box (press `/` anywhere to focus it). Toggles save immediately.
- **Configure** opens a generated form: channel/role pickers, colour pickers, number/text fields and
  multi-selects. Welcome, rank and embed modules show a live preview, and leaving with unsaved
  changes triggers a warning.
- **Commands** reads the bot-generated catalog (`data/command-catalog.json`) and falls back to the
  registry before the bot has run once.
- **Statistics** visualises 30 days of messages, joins, voice minutes, peak hours and top channels.
- **Dashboard access** stores admin role/user IDs in the guild record; roles are verified live with
  the bot token.
- **Data & privacy** exports the whole guild record as JSON, deletes individual members' data by ID,
  and can erase the entire server. See below.

Dashboard writes go through the same `GuildStore` as the bot. Dashboard-triggered bot work (sending
an embed, creating/restoring a backup) is queued as a job and picked up by the scheduler within
seconds. Cross-process changes are detected via file mtimes and a watcher, with per-guild lock
directories preventing concurrent writes.

## Data & privacy

- Everything about a server is in `data/guilds/<guildId>.json`; per-user records live under
  `data.users[userId]` (keyed by Discord user ID).
- **Export** returns the full guild snapshot, including settings, flags, cases, tickets and jobs.
- **Delete member data** removes that user's record plus their cases, invites, reminders and
  suggestions from the JSON file **and** the SQLite mirror.
- **Delete server** removes the JSON file, all mirrored rows, audit entries, integrity state and
  backups for that guild.

No message content, passwords or OAuth tokens are stored. The dashboard keeps only a small encrypted
session cookie (`iron-session`) with your user ID, name, avatar and manageable guild list.

## Commands and overrides

- Slash commands are registered **per server** and filtered by that server's feature flags. Toggle a
  module off and its commands disappear from Discord; toggle it on and they return, usually within a
  second or two. Global commands are cleared so they cannot leak disabled modules into every server.
- Prefix commands use the configurable prefix from **Automation & Tools �+' Prefix Commands** (default
  `!`). They reuse the same handlers, permissions, cooldowns and feature gates as slash commands.
  Arguments follow the slash option order; quote multi-word values. A trailing free-text option
  (such as `reason`) can be written without quotes.
- Context menus and buttons use custom IDs routed by module namespace (`ticket:open`, `poll:vote`, …).
- Permission levels: `user`, `staff`, `mod`, `admin`. Overrides are stored in
  `permissions.commandOverrides` (allowed/denied roles, channels, cooldowns) and
  `permissions.channelOverrides` (disabled commands per channel).
- Rate limits are per user per command, with friendly replies instead of silent failures.

## Docker

```bash
cp .env.example .env   # fill it in
docker compose up --build
```

Compose builds two targets from one Dockerfile and shares the `orbit-data` volume at `/app/data`.
The dashboard listens on port `3000`; the bot runs headless. Both restart automatically.

## Deploying on a subdomain

Orbit works on any host that gives you a subdomain and keeps a writable disk, e.g.
`https://orbit.wispbyte.org`.

1. **DNS / TLS** — point the subdomain at your server or PaaS app and enable HTTPS. If you run your
   own VPS, terminate TLS with Caddy or Nginx in front of the dashboard container.
2. **Environment** — on the dashboard service set:
   ```ini
   # Public HTTPS origin (the provider may terminate TLS before the app port).
   DASHBOARD_URL=https://orbit.wispbyte.org
   NODE_ENV=production
   SESSION_SECRET=<the same long random string>
   PORT=<the port your provider assigns>   # defaults to 3000
   ```
   Discord requires HTTPS for public callback URLs. Use the externally reachable HTTPS origin for
   `DASHBOARD_URL`; include a port only if HTTPS is actually served on that port. `PORT` is the
   app's listen port and may differ. Orbit marks the session cookie `Secure` automatically for
   public deployments. Set `COOKIE_SECURE=true|false` only to override that behavior.
3. **Discord redirect** — in the developer portal, add exactly:
   ```
   https://orbit.wispbyte.org/api/auth/callback
   ```
   `DASHBOARD_URL` and this URI must match character-for-character, including the port. Keep
   `http://localhost:3000/api/auth/callback` too if you also develop locally.
4. **Start** — `npm run build`, then `npm run start -w dashboard` (or the Docker image). Next reads
   `PORT` from the environment; do not hard-code the container port in the provider UI.
5. **Shared storage** — the bot and dashboard must both mount the same persistent `DATA_DIR`. On a
   VPS that is the `orbit-data` volume; on Railway/Render/Fly attach one volume to both services.
   Serverless platforms with ephemeral or read-only filesystems (e.g. Vercel functions) are **not**
   suitable for this storage model without replacing JSON/SQLite with a remote database.

There is no cookie-domain configuration to worry about: the session cookie is host-only, so it works
on any subdomain out of the box. Only `DASHBOARD_URL` and the Discord redirect URI need to match.

If sign-in hangs or times out on a host, open `/api/health` on the public URL. It reports whether the
container can reach Discord, whether `DASHBOARD_URL` looks right, and whether the shared data folder
is writable, without exposing secrets. See [`docs/WISPBYTE.md`](docs/WISPBYTE.md) for a step-by-step
single-container setup (bot + dashboard together via `node scripts/start-host.mjs`) and an OAuth log decoder.


## Tests and checks

```bash
npm test                 # node:test storage suite (JSON, SQLite mirror, recovery, privacy)
npm run build            # production build of the dashboard
node --check bot/src/modules/embeds.js   # or any file
```

The storage suite covers: default record creation, feature/settings persistence, unknown-setting
rejection, SQLite mirror rows, job lifecycle, integrity checks, recovery from a corrupt JSON file,
per-user erasure, export isolation and full guild deletion.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| Bot stays offline | Check `DISCORD_TOKEN`; privileged **Server Members** and **Message Content** intents must be enabled. |
| Slash commands missing | Run `npm run deploy:commands`. Commands are per-server and filtered by enabled modules; make sure the bot has the `applications.commands` scope. |
| “OAuth is not configured” | Set `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` and `DISCORD_TOKEN`. |
| OAuth redirect error | The redirect URI in the Discord portal must exactly match `<DASHBOARD_URL>/api/auth/callback`. |
| Channel/role pickers are empty | The dashboard needs `DISCORD_TOKEN` to read channels via the Discord API; IDs still work as fallbacks. |
| Dashboard login loop | `SESSION_SECRET` must be at least 32 characters; keep `DASHBOARD_URL` consistent between requests and the portal. |
| Data seems stale | Both processes must point at the same `DATA_DIR`. The dashboard refreshes on file changes within a couple of seconds. |
