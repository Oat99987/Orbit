# Hosting Orbit on Wispbyte

Orbit is two processes that share one folder:

- `bot/` — the Discord gateway connection and all module logic.
- `dashboard/` — the Next.js control panel and Discord OAuth.

The dashboard and bot **must run on the same server** (same container and the
same `DATA_DIR`). The guild JSON files and the SQLite mirror are local files;
running the dashboard on a second Wispbyte server means it sees a different,
empty data folder and edits never reach the bot.

Wispbyte's free plan allows one Discord bot per server. Running one bot plus the
dashboard process in the same container is fine. Do not start a second bot.

## What the server needs

| Setting | Value |
| --- | --- |
| Runtime | Node.js image |
| Build | `npm ci && npm run build` (production build, not `next dev`) |
| Start | `npm run start:host` or `node scripts/start-host.mjs` |
| Working directory | repository root |
| Port | the port Wispbyte shows in **Console → Server info → Address** |

`scripts/start-host.mjs` starts `next start` and `node bot/src/index.js`
together, prefixes their logs, and restarts either one if it crashes. It
refuses to start the dashboard when `.next/BUILD_ID` is missing, so build once
before the first start.

> On a 512 MB free server the production build can run out of memory. Build
> locally and upload `.next`, or use a 2 GB plan. Running `next dev` on the free
> tier is not recommended: it compiles routes while OAuth is in flight, which is
> a common cause of callback timeouts.

## Environment variables

Set these in **Startup → Server Configuration** (not in a committed file):

```dotenv
DISCORD_TOKEN=...
DISCORD_CLIENT_ID=...
DISCORD_CLIENT_SECRET=...
SESSION_SECRET=...            # 32+ random characters
# Exact public address, INCLUDING the port when the panel shows one.
DASHBOARD_URL=https://orbit.wispbyte.org:15190
PORT=15190                    # port the app listens on (see note below)
DATA_DIR=./data
NODE_ENV=production

# Optional
COOKIE_SECURE=true            # only needed when auto-detection is wrong
DISCORD_REQUEST_TIMEOUT_MS=12000
DISCORD_DEBUG=0
```

Rules for `DASHBOARD_URL`:

- Use the exact public URL users open, **including scheme and port**.
- If the panel's address is `orbit.wispbyte.org:15190`, the value is
  `https://orbit.wispbyte.org:15190`. Discord requires HTTPS for public OAuth
  callback URLs. Leaving the `:15190` off sends Discord to the wrong port.
- No trailing slash.
- It must not be `http://localhost:3000` on the host. Orbit now falls back to
  the request's public origin when it detects that mistake, but set it
  correctly anyway.
- Public HTTP origins are upgraded to HTTPS for Discord OAuth. Ensure the
  public dashboard address supports HTTPS; localhost remains HTTP for local
  development. `COOKIE_SECURE` can explicitly override cookie security when
  required.

The public port and the port the Node process listens on are not always the
same. Use the panel's **public** address (with port) in `DASHBOARD_URL`, and
set `PORT` to whatever the host injects for the process to listen on — often
the same number, but check the startup log: `[host] starting dashboard on port
<PORT>` must match the port the proxy forwards to.

In **Discord Developer Portal → OAuth2 → Redirects**, add exactly:

```text
<DASHBOARD_URL>/api/auth/callback
```

For example:

```text
https://orbit.wispbyte.org:15190/api/auth/callback
```

One character off (trailing slash, `http` instead of `https`, missing or wrong
port) and Discord will not return to the dashboard.

## First deploy

1. Push the repository to GitHub.
2. In Wispbyte, create a Node.js server and connect or upload the repository.
3. Add the environment variables above.
4. The repository already contains the production build in `dashboard/.next`,
   so the host does **not** need to run `npm run build` to start. Only rebuild
   after you change dashboard source (do it locally if the host is short on
   memory). A host that runs `npm install` on deploy is enough.
5. Set the startup command/file to `scripts/start-host.mjs` (or
   `npm run start:host`).
6. Start the server. You should see:

   ```text
   [host] starting dashboard on port 12345 and the bot
   [bot] Loaded 36 modules, 57 commands, ...
   [bot] Logged in as Orbit#...
   [dashboard] Ready in ...
   ```

7. Open `/api/health` on the public URL.

## Diagnosing OAuth

Open:

```text
https://<your-subdomain>:<port>/api/health
```

The JSON reports, without leaking secrets:

- `checks.oauthConfigured` — client ID and secret are present.
- `checks.botTokenSet` — bot token is present.
- `checks.sessionSecretOk` — `SESSION_SECRET` is at least 32 characters.
- `checks.dataWritable` — the shared `data/` folder is readable and writable.
- `checks.discordReachable` — outbound HTTPS to `discord.com` works.
- `checks.dashboardUrlSet` / `checks.dashboardUrlIsLocalhost`.
- `checks.cookieSecure`.
- `discord.dns` and `discord.api` with timings.

If `discordReachable` is false, the host cannot reach Discord's API. The bot's
gateway connection can still work while HTTPS is blocked, which explains a
callback that loads forever. Try:

```dotenv
NODE_OPTIONS=--dns-result-order=ipv4first
```

If the health check is healthy but sign-in still fails, watch the server
console while signing in. Orbit logs:

```text
[orbit] oauth login: redirect_uri=https://.../api/auth/callback
[orbit] oauth callback: start (+0ms)
[orbit] oauth callback: exchanging code (+12ms)
[orbit] oauth callback: code exchanged (+430ms)
[orbit] oauth callback: profile loaded (37 guilds) (+610ms)
[orbit] oauth callback: local store opened (+640ms)
[orbit] oauth callback: session saved (4 manageable guilds) (+655ms)
```

Where it stops tells you what to fix:

| Symptom | Meaning |
| --- | --- |
| No callback log at all | Discord never reached the server. Check the redirect URI and `DASHBOARD_URL`. |
| Stops at `exchanging code` | Outbound POST to Discord is blocked or very slow. Check `/api/health`. |
| Redirects to `/login?error=state` | The session cookie was not stored. Usually `DASHBOARD_URL`/scheme mismatch, a Secure cookie over HTTP, or cookies blocked. |
| Redirects to `/login?error=timeout` | Discord did not answer within `DISCORD_REQUEST_TIMEOUT_MS`. Network or CPU starvation. |
| Login succeeds, then `/servers` bounces back to `/login` | Session cookie too large or rejected. Check the console warning about the session payload size. |
| Dashboard is generally slow | You are likely running `next dev`. Build and use `next start`. |

## Keeping it online

Wispbyte's free tier stays online as long as you log in to the client panel at
least once every 14 days. Free servers are also stopped when average CPU stays
high for a long time; a single bot and an idle dashboard are light, but a dev
server compiling routes is not.

After changing `.env` values, restart the server so both processes see them.
