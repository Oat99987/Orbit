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
| Start | `node scripts/start-host.mjs` |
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
# Public HTTPS address users open (TLS terminates here).
DASHBOARD_URL=https://orbitbot.wispbyte.org
PORT=17433                    # Wispbyte server port shown in the panel
DATA_DIR=./data
NODE_ENV=production

# Optional
COOKIE_SECURE=true            # only needed when auto-detection is wrong
DISCORD_REQUEST_TIMEOUT_MS=12000
DISCORD_DEBUG=0
```

Dashboard sessions persist for 30 days. Keep `SESSION_SECRET` unchanged and
`DATA_DIR` on persistent storage across restarts so existing sessions remain valid.

Rules for `DASHBOARD_URL`:

- Set `DASHBOARD_URL=https://orbitbot.wispbyte.org` (not `http://...`).
  Discord requires HTTPS for public OAuth callback URLs. Orbit also upgrades
  the no-port public HTTP URL to HTTPS when building the OAuth URL.
- `PORT=17433` is the port Wispbyte expects the app to listen on. It is not part
  of the public URL or Discord callback URI; TLS is handled by Wispbyte's
  subdomain proxy.
- No trailing slash.
- It must not be `http://localhost:3000` on the host. Orbit falls back to
  the request's public origin when it detects that mistake, but set it
  correctly anyway.
- If an HTTP `DASHBOARD_URL` includes the app's `PORT`, Orbit removes that
  backend port and uses the public HTTPS origin for OAuth. Other custom ports
  are preserved because they may be public TLS ports. Localhost remains HTTP
  for local development. `COOKIE_SECURE` can override cookie security when
  required.

Set `PORT` to the server port in the Wispbyte panel. The launcher binds Next.js
to `0.0.0.0` so the Wispbyte proxy can reach it. Check the startup log:
`[host] starting dashboard on port 17433 and the bot`.

In **Discord Developer Portal → OAuth2 → Redirects**, add exactly:

```text
<DASHBOARD_URL>/api/auth/callback
```

For example:

```text
https://orbitbot.wispbyte.org/api/auth/callback
```

The URI must exactly match the `redirect_uri` printed by the login route. Use
the port only if the browser-facing HTTPS endpoint itself requires it; do not
copy an HTTP backend port into the OAuth URI.

## First deploy

1. Push the repository to GitHub.
2. In Wispbyte, create a Node.js server and connect or upload the repository.
3. Add the environment variables above.
4. The repository already contains the production build in `dashboard/.next`,
   so the host does **not** need to run `npm run build` to start. Only rebuild
   after you change dashboard source (do it locally if the host is short on
   memory). A host that runs `npm install` on deploy is enough.
5. Set the startup command/file to `node scripts/start-host.mjs`.
6. Start the server. You should see:

   ```text
   [host] starting dashboard on port 17433 and the bot
   [bot] Loaded 53 modules, ...
   [bot] Logged in as Orbit#...
   [dashboard] Ready in ...
   ```

7. Open `/api/health` on the public URL.

## Updating an existing server

The panel runs `git pull` on start. If it aborts with `Your local changes to the
following files would be overwritten by merge: package.json`, the checkout is
stuck on an old commit and the dashboard keeps serving that old build. Orbit
deliberately keeps the root `package.json` identical to the version used for the
first deploy, so pulling new commits never rewrites it. If the conflict appears
anyway, discard the local `package.json` change once (panel file manager or a
one-time `git reset --hard origin/main`), then restart.

After a successful pull the committed `dashboard/.next` is replaced with the new
production build, so the host does not need to rebuild. `/api/health` now
reports `build.id`, `build.features` and `build.clanModule` so you can confirm
which build is live.

## Diagnosing OAuth

Open:

```text
https://<your-subdomain>/api/health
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
